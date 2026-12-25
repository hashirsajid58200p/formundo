import type {
  CloudPlaintextProfileEntry,
  CloudPlaintextSnapshot,
  CloudVaultEnvelopeV1,
  CloudVaultPlaintextV1,
} from './cloudSyncTypes';
import {
  PBKDF2_ITERATIONS,
  VaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  generateRandomBytes,
} from './crypto';
import type { ProfileRecord, ProfileValueEntry } from './types';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const GCM_IV_BYTES = 12;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

export async function encryptCloudVault(
  plaintext: CloudVaultPlaintextV1,
  key: CryptoKey,
  salt: string,
  deviceId: string,
  iterations: number = PBKDF2_ITERATIONS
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

function mergeUniqueStrings(a: string[], b: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...a, ...b]) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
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
 * Conflict-free merge between local vault state and remote cloud vault state.
 * Unifies the default ("Personal") profile across fresh browser installs so
 * reinstalling never creates duplicate empty default profiles.
 */
export function mergeCloudVaults(
  local: CloudVaultPlaintextV1,
  remote: CloudVaultPlaintextV1,
  maxTotalSnapshots = 5000
): CloudVaultPlaintextV1 {
  const localDefault = local.profiles.find((p) => p.isDefault);
  const remoteDefault = remote.profiles.find((p) => p.isDefault);

  // Remap local default profile ID -> remote default profile ID when both exist
  // so fresh browser reinstalls seamlessly adopt the cloud default profile without duplicates.
  const idRemap = new Map<string, string>();
  if (localDefault && remoteDefault && localDefault.id !== remoteDefault.id) {
    idRemap.set(localDefault.id, remoteDefault.id);
  }

  const remapProfileId = (id: string): string => idRemap.get(id) ?? id;

  // 1. Merge profiles
  const profilesById = new Map<string, ProfileRecord>();
  for (const p of remote.profiles) {
    profilesById.set(p.id, { ...p });
  }
  for (const p of local.profiles) {
    const targetId = remapProfileId(p.id);
    const existing = profilesById.get(targetId);
    if (!existing) {
      profilesById.set(targetId, {
        ...p,
        id: targetId,
        isDefault: p.isDefault && !remoteDefault,
      });
    } else {
      profilesById.set(targetId, {
        ...existing,
        name: p.updatedAt > existing.updatedAt ? p.name : existing.name,
        isDefault: existing.isDefault || p.isDefault,
        createdAt: Math.min(existing.createdAt, p.createdAt),
        updatedAt: Math.max(existing.updatedAt, p.updatedAt),
        anchorEmail: p.updatedAt > existing.updatedAt ? (p.anchorEmail ?? existing.anchorEmail) : (existing.anchorEmail ?? p.anchorEmail),
        anchorName: p.updatedAt > existing.updatedAt ? (p.anchorName ?? existing.anchorName) : (existing.anchorName ?? p.anchorName),
      });
    }
  }

  // Ensure exactly one default profile exists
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

  // 2. Merge profile entries by (remappedProfileId, fieldKey)
  const entryMap = new Map<string, CloudPlaintextProfileEntry>();
  const addEntry = (entry: CloudPlaintextProfileEntry) => {
    const profileId = remapProfileId(entry.profileId);
    const composite = `${profileId}::${entry.fieldKey}`;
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

  // 3. Merge snapshots deduplicated by (canonicalUrl, fieldKey, contentHash)
  const snapMap = new Map<string, CloudPlaintextSnapshot>();
  for (const snap of [...remote.snapshots, ...local.snapshots]) {
    const dedupeKey = `${snap.canonicalUrl}::${snap.fieldKey}::${snap.contentHash}`;
    const existing = snapMap.get(dedupeKey);
    if (!existing || snap.createdAt > existing.createdAt) {
      snapMap.set(dedupeKey, { ...snap });
    }
  }
  const mergedSnapshots = Array.from(snapMap.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, maxTotalSnapshots);

  // 4. Merge config & exclusions (newest scalar settings win, domain exclusion lists union)
  const newerConfig = remote.exportedAt > local.exportedAt ? remote.config : local.config;
  const mergedActive =
    profilesById.has(remapProfileId(local.activeProfileId)) && local.snapshots.length + local.profileEntries.length > 0
      ? remapProfileId(local.activeProfileId)
      : profilesById.has(remote.activeProfileId)
        ? remote.activeProfileId
        : mergedProfiles[0]?.id ?? 'default';

  return {
    exportedAt: Math.max(local.exportedAt, remote.exportedAt, Date.now()),
    activeProfileId: mergedActive,
    profiles: mergedProfiles,
    profileEntries: Array.from(entryMap.values()),
    snapshots: mergedSnapshots,
    config: {
      retentionDays: newerConfig.retentionDays,
      maxSnapshotsPerField: newerConfig.maxSnapshotsPerField,
      exclusions: {
        blockedDomains: mergeUniqueStrings(
          local.config.exclusions.blockedDomains,
          remote.config.exclusions.blockedDomains
        ),
        pausedDomains: mergeUniqueStrings(
          local.config.exclusions.pausedDomains,
          remote.config.exclusions.pausedDomains
        ),
        customFieldPatterns: mergeUniqueStrings(
          local.config.exclusions.customFieldPatterns,
          remote.config.exclusions.customFieldPatterns
        ),
        excludeSearchInputs: newerConfig.exclusions.excludeSearchInputs,
      },
    },
  };
}
