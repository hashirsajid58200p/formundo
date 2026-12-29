import type {
  CloudPlaintextProfileEntry,
  CloudPlaintextSnapshot,
  CloudTombstones,
  CloudVaultEnvelopeV1,
  CloudVaultPlaintextV1,
  RecoveryWrappedKey,
} from './cloudSyncTypes';
import {
  PBKDF2_ITERATIONS,
  VaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  generateRandomBytes,
} from './crypto';
import type { ProfileRecord, ProfileValueEntry } from './types';
import { isJunkOrSecretProfileEntry, isPollutedDraftRecord } from './vaultCleanup';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const GCM_IV_BYTES = 12;
const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function emptyTombstones(): CloudTombstones {
  return {
    profiles: {},
    profileEntries: {},
    snapshots: {},
    urls: {},
    blockedDomains: {},
    pausedDomains: {},
    allowedDomains: {},
  };
}

function mergeTimestampMap(
  a?: Record<string, number>,
  b?: Record<string, number>,
  cutoff = 0
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const map of [a, b]) {
    if (!map) continue;
    for (const [k, ts] of Object.entries(map)) {
      if (typeof ts !== 'number' || !Number.isFinite(ts) || ts < cutoff) continue;
      if (!out[k] || ts > out[k]!) {
        out[k] = ts;
      }
    }
  }
  return out;
}

export function mergeTombstones(
  a?: CloudTombstones,
  b?: CloudTombstones,
  now: number = Date.now()
): CloudTombstones {
  const cutoff = Math.max(0, now - TOMBSTONE_MAX_AGE_MS);
  const clearedSnapshotsAt = Math.max(a?.clearedSnapshotsAt ?? 0, b?.clearedSnapshotsAt ?? 0) || undefined;
  const clearedAllAt = Math.max(a?.clearedAllAt ?? 0, b?.clearedAllAt ?? 0) || undefined;
  return {
    profiles: mergeTimestampMap(a?.profiles, b?.profiles, cutoff),
    profileEntries: mergeTimestampMap(a?.profileEntries, b?.profileEntries, cutoff),
    snapshots: mergeTimestampMap(a?.snapshots, b?.snapshots, cutoff),
    urls: mergeTimestampMap(a?.urls, b?.urls, cutoff),
    blockedDomains: mergeTimestampMap(a?.blockedDomains, b?.blockedDomains, cutoff),
    pausedDomains: mergeTimestampMap(a?.pausedDomains, b?.pausedDomains, cutoff),
    allowedDomains: mergeTimestampMap(a?.allowedDomains, b?.allowedDomains, cutoff),
    ...(clearedSnapshotsAt ? { clearedSnapshotsAt } : {}),
    ...(clearedAllAt ? { clearedAllAt } : {}),
  };
}

// ---------------------------------------------------------------------------
// Recovery Key (128-bit random key formatted as FU-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX)
// ---------------------------------------------------------------------------

const RECOVERY_KEY_REGEX = /^FU(?:-[0-9A-F]{4}){8}$/i;

export function generateRecoveryKey(): string {
  const bytes = generateRandomBytes(16);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  const groups = hex.match(/.{1,4}/g) ?? [];
  return `FU-${groups.join('-')}`;
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

export function isRecoveryKeyFormat(input: string): boolean {
  return RECOVERY_KEY_REGEX.test(normalizeRecoveryKey(input));
}

async function deriveWrappingKeyFromRecoveryKey(recoveryKey: string): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }
  const normalized = normalizeRecoveryKey(recoveryKey);
  if (!RECOVERY_KEY_REGEX.test(normalized)) {
    throw new VaultCryptoError('Invalid recovery key format');
  }
  const digest = await subtle.digest(
    'SHA-256',
    textEncoder.encode(`formundo-recovery-v1:${normalized}`)
  );
  return subtle.importKey('raw', digest, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function wrapSyncKeyWithRecoveryKey(
  syncKey: CryptoKey,
  recoveryKey: string
): Promise<RecoveryWrappedKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }
  const rawSyncKey = await subtle.exportKey('raw', syncKey);
  const wrappingKey = await deriveWrappingKeyFromRecoveryKey(recoveryKey);
  const iv = generateRandomBytes(GCM_IV_BYTES);
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, rawSyncKey);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function unwrapSyncKeyWithRecoveryKey(
  wrapped: RecoveryWrappedKey,
  recoveryKey: string
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }
  const wrappingKey = await deriveWrappingKeyFromRecoveryKey(recoveryKey);
  const iv = base64ToBytes(wrapped.iv);
  const ciphertext = base64ToBytes(wrapped.ciphertext);
  let rawSyncKey: ArrayBuffer;
  try {
    rawSyncKey = await subtle.decrypt({ name: 'AES-GCM', iv }, wrappingKey, ciphertext);
  } catch (err) {
    throw new VaultCryptoError('Incorrect recovery key or corrupted cloud backup', { cause: err });
  }
  return subtle.importKey('raw', rawSyncKey, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

// ---------------------------------------------------------------------------
// Envelope encryption / decryption
// ---------------------------------------------------------------------------

async function compressGzip(input: Uint8Array<ArrayBuffer>): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  compressed: boolean;
}> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes: input, compressed: false };
  }
  try {
    const stream = new CompressionStream('gzip');
    const resultPromise = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    await Promise.all([writer.write(input).then(() => writer.close()), resultPromise]);
    const buffer = await resultPromise;
    return { bytes: new Uint8Array(buffer), compressed: true };
  } catch {
    return { bytes: input, compressed: false };
  }
}

async function decompressGzip(input: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream === 'undefined') {
    throw new VaultCryptoError('Browser does not support gzip decompression for cloud vault');
  }
  const stream = new DecompressionStream('gzip');
  const resultPromise = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  await Promise.all([writer.write(input).then(() => writer.close()), resultPromise]);
  const buffer = await resultPromise;
  return new Uint8Array(buffer);
}

export async function exportRawAesKeyBase64(key: CryptoKey): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }
  const raw = await subtle.exportKey('raw', key);
  return bytesToBase64(new Uint8Array(raw));
}

export async function importRawAesKeyBase64(b64: string): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }
  const raw = base64ToBytes(b64);
  return subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptCloudVault(
  plaintext: CloudVaultPlaintextV1,
  key: CryptoKey,
  salt: string,
  deviceId: string,
  iterations: number = PBKDF2_ITERATIONS,
  recoveryWrappedKey?: RecoveryWrappedKey,
  accountKeyMeta?: { keyMode: 'account'; accountKeyB64: string }
): Promise<CloudVaultEnvelopeV1> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }

  const rawJson = textEncoder.encode(JSON.stringify(plaintext));
  const rawBuffer = new Uint8Array(new ArrayBuffer(rawJson.byteLength));
  rawBuffer.set(rawJson);

  const { bytes: payloadBytes, compressed } = await compressGzip(rawBuffer);
  const iv = generateRandomBytes(GCM_IV_BYTES);
  const encryptedBuffer = await subtle.encrypt({ name: 'AES-GCM', iv }, key, payloadBytes);

  return {
    app: 'FormUndo',
    formatVersion: 1,
    updatedAt: plaintext.exportedAt || Date.now(),
    deviceId,
    salt,
    iterations,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    compressed,
    ...(accountKeyMeta
      ? { keyMode: accountKeyMeta.keyMode, accountKeyB64: accountKeyMeta.accountKeyB64 }
      : { keyMode: 'passphrase' as const }),
    ...(recoveryWrappedKey ? { recoveryWrappedKey } : {}),
  };
}

export function parseCloudEnvelopeJson(raw: string): CloudVaultEnvelopeV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new VaultCryptoError('Cloud backup file is not valid JSON');
  }

  if (
    !isObject(parsed) ||
    parsed.app !== 'FormUndo' ||
    parsed.formatVersion !== 1 ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.ciphertext !== 'string' ||
    typeof parsed.iterations !== 'number' ||
    typeof parsed.updatedAt !== 'number'
  ) {
    throw new VaultCryptoError('Cloud backup file has an unsupported or corrupted envelope');
  }

  const rawWrapped = parsed.recoveryWrappedKey;
  const recoveryWrappedKey: RecoveryWrappedKey | undefined =
    isObject(rawWrapped) &&
    typeof rawWrapped.iv === 'string' &&
    typeof rawWrapped.ciphertext === 'string'
      ? { iv: rawWrapped.iv, ciphertext: rawWrapped.ciphertext }
      : undefined;

  const keyMode =
    parsed.keyMode === 'account' || parsed.keyMode === 'passphrase' ? parsed.keyMode : undefined;
  const accountKeyB64 =
    typeof parsed.accountKeyB64 === 'string' && parsed.accountKeyB64.trim()
      ? parsed.accountKeyB64.trim()
      : undefined;

  return {
    app: 'FormUndo',
    formatVersion: 1,
    updatedAt: parsed.updatedAt,
    deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : 'unknown',
    salt: parsed.salt,
    iterations: parsed.iterations,
    iv: parsed.iv,
    ciphertext: parsed.ciphertext,
    compressed: Boolean(parsed.compressed),
    ...(keyMode ? { keyMode } : {}),
    ...(accountKeyB64 ? { accountKeyB64 } : {}),
    ...(recoveryWrappedKey ? { recoveryWrappedKey } : {}),
  };
}

export async function decryptCloudVault(
  envelope: CloudVaultEnvelopeV1,
  key: CryptoKey
): Promise<CloudVaultPlaintextV1> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable');
  }

  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  let plainBytes: Uint8Array<ArrayBuffer>;
  try {
    const decryptedBuffer = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const decrypted = new Uint8Array(decryptedBuffer);
    plainBytes = envelope.compressed ? await decompressGzip(decrypted) : decrypted;
  } catch (err) {
    throw new VaultCryptoError('Incorrect sync passphrase or corrupted cloud backup', {
      cause: err,
    });
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(textDecoder.decode(plainBytes));
  } catch (err) {
    throw new VaultCryptoError('Decrypted cloud vault is not valid JSON', { cause: err });
  }

  if (
    !isObject(decoded) ||
    !Array.isArray(decoded.profiles) ||
    !Array.isArray(decoded.profileEntries) ||
    !Array.isArray(decoded.snapshots)
  ) {
    throw new VaultCryptoError('Decrypted cloud vault payload is missing required collections');
  }

  return decoded as unknown as CloudVaultPlaintextV1;
}

function mergeUniqueStrings(
  a: string[],
  b: string[],
  deletedMap?: Record<string, number>
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...a, ...b]) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (deletedMap && deletedMap[key]) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function mergeProfileValueEntries(
  a: ProfileValueEntry[],
  b: ProfileValueEntry[]
): ProfileValueEntry[] {
  const byValue = new Map<string, ProfileValueEntry>();
  for (const entry of [...a, ...b]) {
    const val = entry.value.trim();
    if (!val) continue;
    const prev = byValue.get(val);
    if (!prev) {
      byValue.set(val, { ...entry, value: val });
    } else {
      byValue.set(val, {
        value: val,
        updatedAt: Math.max(prev.updatedAt, entry.updatedAt),
        useCount: Math.max(prev.useCount, entry.useCount),
        sourceOrigin: entry.updatedAt >= prev.updatedAt ? entry.sourceOrigin : prev.sourceOrigin,
      });
    }
  }
  return Array.from(byValue.values())
    .sort((x, y) => y.updatedAt - x.updatedAt)
    .slice(0, 8);
}

/**
 * Conflict-free, deletion-safe merge between local vault state and remote cloud vault state.
 * Unifies the default ("Personal") profile across fresh browser installs and honors
 * timestamped deletion tombstones so deleted items never resurrect across devices.
 */
export function mergeCloudVaults(
  local: CloudVaultPlaintextV1,
  remote: CloudVaultPlaintextV1,
  maxTotalSnapshots = 5000
): CloudVaultPlaintextV1 {
  const localDefault = local.profiles.find((p) => p.isDefault);
  const remoteDefault = remote.profiles.find((p) => p.isDefault);

  const idRemap = new Map<string, string>();
  if (localDefault && remoteDefault && localDefault.id !== remoteDefault.id) {
    idRemap.set(localDefault.id, remoteDefault.id);
  }

  const remapProfileId = (id: string): string => idRemap.get(id) ?? id;

  // Remap local profileEntry & profile tombstone keys before merging tombstones
  const remapTombstones = (t?: CloudTombstones): CloudTombstones | undefined => {
    if (!t) return undefined;
    const profiles: Record<string, number> = {};
    for (const [pid, ts] of Object.entries(t.profiles ?? {})) {
      const mapped = remapProfileId(pid);
      profiles[mapped] = Math.max(profiles[mapped] ?? 0, ts);
    }
    const profileEntries: Record<string, number> = {};
    for (const [key, ts] of Object.entries(t.profileEntries ?? {})) {
      const idx = key.indexOf('::');
      if (idx > 0) {
        const mapped = `${remapProfileId(key.slice(0, idx))}::${key.slice(idx + 2)}`;
        profileEntries[mapped] = Math.max(profileEntries[mapped] ?? 0, ts);
      } else {
        profileEntries[key] = Math.max(profileEntries[key] ?? 0, ts);
      }
    }
    return {
      ...t,
      profiles,
      profileEntries,
    };
  };

  const mergedNow = Math.max(local.exportedAt, remote.exportedAt);
  // Apply all tombstones without dropping older ones first so offline devices never resurrect deletions.
  const activeDeletions = mergeTombstones(
    remapTombstones(local.deletions),
    remote.deletions,
    0
  );
  const deletions = mergeTombstones(
    remapTombstones(local.deletions),
    remote.deletions,
    mergedNow
  );
  const clearedAllAt = activeDeletions.clearedAllAt ?? 0;
  const clearedSnapshotsAt = Math.max(activeDeletions.clearedSnapshotsAt ?? 0, clearedAllAt);

  // 1. Merge profiles (respecting tombstones for non-default profiles)
  const profilesById = new Map<string, ProfileRecord>();
  const considerProfile = (p: ProfileRecord, fromLocal: boolean) => {
    const targetId = fromLocal ? remapProfileId(p.id) : p.id;
    const deletedAt = activeDeletions.profiles[targetId] ?? 0;
    const isDefaultCandidate = p.isDefault;
    if (!isDefaultCandidate && (deletedAt >= p.updatedAt || clearedAllAt >= p.updatedAt)) {
      return;
    }
    const existing = profilesById.get(targetId);
    if (!existing) {
      profilesById.set(targetId, {
        ...p,
        id: targetId,
        isDefault: fromLocal ? p.isDefault && !remoteDefault : p.isDefault,
      });
    } else {
      profilesById.set(targetId, {
        ...existing,
        name: p.updatedAt > existing.updatedAt ? p.name : existing.name,
        isDefault: existing.isDefault || p.isDefault,
        createdAt: Math.min(existing.createdAt, p.createdAt),
        updatedAt: Math.max(existing.updatedAt, p.updatedAt),
        anchorEmail:
          p.updatedAt > existing.updatedAt
            ? (p.anchorEmail ?? existing.anchorEmail)
            : (existing.anchorEmail ?? p.anchorEmail),
        anchorName:
          p.updatedAt > existing.updatedAt
            ? (p.anchorName ?? existing.anchorName)
            : (existing.anchorName ?? p.anchorName),
      });
    }
  };

  for (const p of remote.profiles) considerProfile(p, false);
  for (const p of local.profiles) considerProfile(p, true);

  const mergedProfiles = Array.from(profilesById.values()).sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.createdAt - b.createdAt;
  });
  let seenDefault = false;
  for (const p of mergedProfiles) {
    if (p.isDefault) {
      if (seenDefault) p.isDefault = false;
      seenDefault = true;
    }
  }
  if (!seenDefault && mergedProfiles[0]) {
    mergedProfiles[0].isDefault = true;
  }

  // 2. Merge profile entries by (remappedProfileId, fieldKey), honoring tombstones
  const entryMap = new Map<string, CloudPlaintextProfileEntry>();
  const addEntry = (entry: CloudPlaintextProfileEntry) => {
    const profileId = remapProfileId(entry.profileId);
    if (!profilesById.has(profileId)) return;

    const composite = `${profileId}::${entry.fieldKey}`;
    if (
      isJunkOrSecretProfileEntry({
        fieldKey: entry.fieldKey,
        label: entry.payload.label,
        isCustom: entry.isCustom,
        values: entry.payload.values,
      })
    ) {
      deletions.profileEntries[composite] = Math.max(
        deletions.profileEntries[composite] ?? 0,
        mergedNow
      );
      return;
    }
    const deletedAt = Math.max(
      activeDeletions.profileEntries[composite] ?? 0,
      activeDeletions.profiles[profileId] ?? 0,
      clearedAllAt
    );
    if (deletedAt >= entry.updatedAt) {
      return;
    }

    const existing = entryMap.get(composite);
    if (!existing) {
      entryMap.set(composite, {
        ...entry,
        profileId,
        payload: {
          ...entry.payload,
          values: [...entry.payload.values],
          tokens: [...entry.payload.tokens],
        },
      });
      return;
    }
    const newer = entry.updatedAt >= existing.updatedAt ? entry : existing;
    entryMap.set(composite, {
      profileId,
      fieldKey: entry.fieldKey,
      category: newer.category,
      isCustom: newer.isCustom,
      updatedAt: Math.max(existing.updatedAt, entry.updatedAt),
      payload: {
        label: newer.payload.label || existing.payload.label,
        tokens: mergeUniqueStrings(existing.payload.tokens, entry.payload.tokens),
        values: mergeProfileValueEntries(existing.payload.values, entry.payload.values),
      },
    });
  };

  for (const e of remote.profileEntries) addEntry(e);
  for (const e of local.profileEntries) addEntry(e);

  // 3. Merge snapshots deduplicated by (canonicalUrl, fieldKey, contentHash), honoring tombstones
  const snapMap = new Map<string, CloudPlaintextSnapshot>();
  for (const snap of [...remote.snapshots, ...local.snapshots]) {
    const dedupeKey = `${snap.canonicalUrl}::${snap.fieldKey}::${snap.contentHash}`;
    if (
      isPollutedDraftRecord({
        canonicalUrl: snap.canonicalUrl,
        fullUrl: snap.payload.fullUrl,
        kind: snap.kind,
        value: snap.payload.value,
        label: snap.payload.label,
        name: snap.payload.name,
        placeholder: snap.payload.placeholder,
        autocomplete: snap.fingerprintMeta.autocomplete,
      })
    ) {
      deletions.snapshots[dedupeKey] = Math.max(deletions.snapshots[dedupeKey] ?? 0, mergedNow);
      continue;
    }
    const deletedAt = Math.max(
      activeDeletions.snapshots[dedupeKey] ?? 0,
      activeDeletions.urls[snap.canonicalUrl] ?? 0,
      clearedSnapshotsAt
    );
    if (deletedAt >= snap.createdAt) {
      continue;
    }
    const existing = snapMap.get(dedupeKey);
    if (!existing || snap.createdAt > existing.createdAt) {
      snapMap.set(dedupeKey, { ...snap });
    }
  }
  const mergedSnapshots = Array.from(snapMap.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, maxTotalSnapshots);

  // 4. Merge config & exclusions (newest scalar settings win, site overrides merged, domain tombstones respected)
  const newerConfig = remote.exportedAt > local.exportedAt ? remote.config : local.config;
  const olderConfig = remote.exportedAt > local.exportedAt ? local.config : remote.config;
  const mergedSiteRetention: Record<string, number> = {
    ...(olderConfig.siteRetentionDays ?? {}),
    ...(newerConfig.siteRetentionDays ?? {}),
  };

  const mergedActive =
    profilesById.has(remapProfileId(local.activeProfileId)) &&
    local.snapshots.length + local.profileEntries.length > 0
      ? remapProfileId(local.activeProfileId)
      : profilesById.has(remote.activeProfileId)
        ? remote.activeProfileId
        : mergedProfiles[0]?.id ?? 'default';

  return {
    exportedAt: Math.max(mergedNow, Date.now()),
    activeProfileId: mergedActive,
    profiles: mergedProfiles,
    profileEntries: Array.from(entryMap.values()),
    snapshots: mergedSnapshots,
    config: {
      retentionDays: newerConfig.retentionDays,
      ...(Object.keys(mergedSiteRetention).length > 0
        ? { siteRetentionDays: mergedSiteRetention }
        : {}),
      maxSnapshotsPerField: newerConfig.maxSnapshotsPerField,
      exclusions: {
        blockedDomains: mergeUniqueStrings(
          local.config.exclusions.blockedDomains,
          remote.config.exclusions.blockedDomains,
          activeDeletions.blockedDomains
        ),
        pausedDomains: mergeUniqueStrings(
          local.config.exclusions.pausedDomains,
          remote.config.exclusions.pausedDomains,
          activeDeletions.pausedDomains
        ),
        allowedDomains: mergeUniqueStrings(
          local.config.exclusions.allowedDomains ?? [],
          remote.config.exclusions.allowedDomains ?? [],
          activeDeletions.allowedDomains
        ),
        customFieldPatterns: mergeUniqueStrings(
          local.config.exclusions.customFieldPatterns,
          remote.config.exclusions.customFieldPatterns
        ),
        excludeSearchInputs: newerConfig.exclusions.excludeSearchInputs,
      },
    },
    deletions,
  };
}
