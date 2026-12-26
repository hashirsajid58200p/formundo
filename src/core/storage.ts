import {
  PBKDF2_ITERATIONS,
  VaultCryptoError,
  createPassphraseVerifier,
  deriveKeyFromPassphrase,
  exportKeyToJwk,
  generateSaltBase64,
  generateVaultKey,
  importKeyFromJwk,
  verifyPassphraseKey,
} from './crypto';
import {
  DEFAULT_MAX_DRAFT_STORAGE_BYTES,
  DEFAULT_MAX_SNAPSHOT_CHARS,
  DEFAULT_RETENTION_DAYS,
  clampRetentionDays,
} from './retention';
import type { VaultDatabase } from './db';
import type { EncryptedPayload, VaultConfig, VaultKeyMetadata, VaultLockState } from './types';

const CONFIG_KEY = 'formundo_config';
const KEY_META_KEY = 'formundo_key_meta';
const SESSION_KEY_JWK = 'formundo_session_key';
const SESSION_UNLOCKED_AT = 'formundo_session_unlocked_at';

const UI_DEFAULTS_VERSION = 3;
export const CURRENT_DATA_CONSENT_VERSION = '2026-12-26';

export const DEFAULT_VAULT_CONFIG: VaultConfig = {
  enabled: true,
  showIndicator: false,
  showInlineTrigger: true,
  uiDefaultsVersion: UI_DEFAULTS_VERSION,
  autoLearnProfile: true,
  enableProfileAutofill: true,
  debounceMs: 1200,
  retentionDays: DEFAULT_RETENTION_DAYS,
  siteRetentionDays: {},
  maxSnapshotsPerField: 40,
  maxTotalSnapshots: 5000,
  maxSnapshotChars: DEFAULT_MAX_SNAPSHOT_CHARS,
  maxDraftStorageBytes: DEFAULT_MAX_DRAFT_STORAGE_BYTES,
  wipeGuardMinChars: 80,
  wipeGuardDropRatio: 0.35,
  exclusions: {
    blockedDomains: [],
    pausedDomains: [],
    allowedDomains: [],
    customFieldPatterns: [],
    excludeSearchInputs: true,
  },
  passphraseLockEnabled: false,
  autoLockMinutes: 15,
  onboardingCompleted: false,
  dataConsentAccepted: false,
};

export function hasDataConsent(config: Pick<VaultConfig, 'dataConsentAccepted'> | null | undefined): boolean {
  return config?.dataConsentAccepted === true;
}

interface StorageAreaLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

function createMemoryStorage(): StorageAreaLike {
  const store = new Map<string, unknown>();
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
  };
}

const fallbackLocal = createMemoryStorage();
const fallbackSession = createMemoryStorage();

interface ExtensionRuntimeGlobal {
  browser?: { storage?: { local?: StorageAreaLike; session?: StorageAreaLike } };
  chrome?: { storage?: { local?: StorageAreaLike; session?: StorageAreaLike } };
}

function getExtensionStorage(area: 'local' | 'session'): StorageAreaLike {
  const g = globalThis as unknown as ExtensionRuntimeGlobal;
  const ext = g.browser ?? g.chrome;
  const nativeArea = ext?.storage?.[area];
  if (nativeArea) {
    return {
      get: (keys) => nativeArea.get(keys),
      set: (items) => nativeArea.set(items),
      remove: (keys) => nativeArea.remove(keys),
    };
  }
  return area === 'local' ? fallbackLocal : fallbackSession;
}

export function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//, '').split('/')[0] ?? '';
  }
}

function sanitizeSiteRetentionMap(raw?: Record<string, number>): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [domain, days] of Object.entries(raw)) {
    const clean = normalizeDomain(domain);
    if (!clean || typeof days !== 'number' || !Number.isFinite(days)) continue;
    out[clean] = clampRetentionDays(days);
  }
  return out;
}

export async function getVaultConfig(): Promise<VaultConfig> {
  const local = getExtensionStorage('local');
  const result = await local.get(CONFIG_KEY);
  const stored = result[CONFIG_KEY] as Partial<VaultConfig> | undefined;
  if (!stored) return structuredClone(DEFAULT_VAULT_CONFIG);

  const merged: VaultConfig = {
    ...DEFAULT_VAULT_CONFIG,
    ...stored,
    retentionDays: clampRetentionDays(stored.retentionDays ?? DEFAULT_VAULT_CONFIG.retentionDays),
    siteRetentionDays: sanitizeSiteRetentionMap(stored.siteRetentionDays),
    exclusions: {
      ...DEFAULT_VAULT_CONFIG.exclusions,
      ...(stored.exclusions ?? {}),
    },
  };

  // One-time migration to Phase 3 quiet interface defaults (no floating pill; focused-field icon only when useful)
  if ((stored.uiDefaultsVersion ?? 1) < UI_DEFAULTS_VERSION) {
    merged.showIndicator = false;
    merged.showInlineTrigger = true;
    merged.uiDefaultsVersion = UI_DEFAULTS_VERSION;
    await local.set({ [CONFIG_KEY]: merged });
  }

  return merged;
}

export async function updateVaultConfig(patch: Partial<VaultConfig>): Promise<VaultConfig> {
  const current = await getVaultConfig();
  const next: VaultConfig = {
    ...current,
    ...patch,
    retentionDays: clampRetentionDays(patch.retentionDays ?? current.retentionDays),
    siteRetentionDays:
      patch.siteRetentionDays !== undefined
        ? sanitizeSiteRetentionMap(patch.siteRetentionDays)
        : current.siteRetentionDays,
    exclusions: {
      ...current.exclusions,
      ...(patch.exclusions ?? {}),
    },
  };
  await getExtensionStorage('local').set({ [CONFIG_KEY]: next });
  return next;
}

export function isHostInList(hostname: string, domains: string[]): boolean {
  const host = normalizeDomain(hostname);
  if (!host) return false;
  return domains.some((entry) => {
    const normalized = normalizeDomain(entry);
    if (!normalized) return false;
    return host === normalized || host.endsWith(`.${normalized}`);
  });
}

export function isHostAllowedAlways(hostname: string, config: VaultConfig): boolean {
  return isHostInList(hostname, config.exclusions.allowedDomains ?? []);
}

export function shouldCaptureHost(hostname: string, config: VaultConfig): boolean {
  if (!config.enabled) return false;
  if (!hasDataConsent(config)) return false;
  if (isHostInList(hostname, config.exclusions.blockedDomains)) return false;
  if (isHostInList(hostname, config.exclusions.pausedDomains)) return false;
  return true;
}

export async function toggleSitePaused(hostname: string): Promise<{ paused: boolean; config: VaultConfig }> {
  const host = normalizeDomain(hostname);
  const config = await getVaultConfig();
  const exists = isHostInList(host, config.exclusions.pausedDomains);

  const pausedDomains = exists
    ? config.exclusions.pausedDomains.filter((d) => normalizeDomain(d) !== host)
    : [...config.exclusions.pausedDomains, host];

  const updated = await updateVaultConfig({
    exclusions: { ...config.exclusions, pausedDomains },
  });

  return { paused: !exists, config: updated };
}

export async function addBlockedDomain(domain: string): Promise<VaultConfig> {
  const host = normalizeDomain(domain);
  const config = await getVaultConfig();
  if (!host) return config;
  const blockedDomains = config.exclusions.blockedDomains.includes(host)
    ? config.exclusions.blockedDomains
    : [...config.exclusions.blockedDomains, host];
  const allowedDomains = (config.exclusions.allowedDomains ?? []).filter(
    (d) => normalizeDomain(d) !== host
  );
  return updateVaultConfig({
    exclusions: {
      ...config.exclusions,
      blockedDomains,
      allowedDomains,
    },
  });
}

export async function removeBlockedDomain(domain: string): Promise<VaultConfig> {
  const host = normalizeDomain(domain);
  const config = await getVaultConfig();
  return updateVaultConfig({
    exclusions: {
      ...config.exclusions,
      blockedDomains: config.exclusions.blockedDomains.filter((d) => normalizeDomain(d) !== host),
    },
  });
}

export async function addAllowedDomain(domain: string): Promise<VaultConfig> {
  const host = normalizeDomain(domain);
  const config = await getVaultConfig();
  if (!host) return config;
  const existing = config.exclusions.allowedDomains ?? [];
  const allowedDomains = existing.some((d) => normalizeDomain(d) === host)
    ? existing
    : [...existing, host];
  return updateVaultConfig({
    exclusions: {
      ...config.exclusions,
      allowedDomains,
      blockedDomains: config.exclusions.blockedDomains.filter((d) => normalizeDomain(d) !== host),
      pausedDomains: config.exclusions.pausedDomains.filter((d) => normalizeDomain(d) !== host),
    },
  });
}

export async function removeAllowedDomain(domain: string): Promise<VaultConfig> {
  const host = normalizeDomain(domain);
  const config = await getVaultConfig();
  return updateVaultConfig({
    exclusions: {
      ...config.exclusions,
      allowedDomains: (config.exclusions.allowedDomains ?? []).filter(
        (d) => normalizeDomain(d) !== host
      ),
    },
  });
}

export async function getKeyMetadata(): Promise<VaultKeyMetadata | null> {
  const result = await getExtensionStorage('local').get(KEY_META_KEY);
  return (result[KEY_META_KEY] as VaultKeyMetadata | undefined) ?? null;
}

async function setKeyMetadata(meta: VaultKeyMetadata): Promise<void> {
  await getExtensionStorage('local').set({ [KEY_META_KEY]: meta });
}

/**
 * Apply key metadata from an imported backup.
 * - passphrase: restore salt/iterations/verifier and lock the session
 * - auto: keep (or create) the device auto key — ciphertext only decrypts on the same device
 */
export async function applyImportedKeyMetadata(input: {
  encryptionMode: 'auto' | 'passphrase';
  salt?: string;
  iterations?: number;
  verifier?: EncryptedPayload;
}): Promise<VaultLockState> {
  if (input.encryptionMode === 'passphrase') {
    if (!input.salt || !input.iterations || !input.verifier) {
      throw new VaultCryptoError('Passphrase backup is missing key metadata');
    }
    await setKeyMetadata({
      mode: 'passphrase',
      salt: input.salt,
      iterations: input.iterations,
      verifier: input.verifier,
    });
    await lockVault();
    await updateVaultConfig({ passphraseLockEnabled: true });
    return { mode: 'passphrase', locked: true };
  }

  // Auto-mode backups never ship the device key. Keep existing auto key or mint one.
  await ensureAutoKey();
  await updateVaultConfig({ passphraseLockEnabled: false });
  return { mode: 'auto', locked: false };
}

async function ensureAutoKey(): Promise<CryptoKey> {
  const meta = await getKeyMetadata();
  if (meta?.mode === 'auto' && meta.autoKeyJwk) {
    return importKeyFromJwk(meta.autoKeyJwk);
  }
  const key = await generateVaultKey();
  const autoKeyJwk = await exportKeyToJwk(key);
  await setKeyMetadata({ mode: 'auto', autoKeyJwk });
  return key;
}

export async function getVaultLockState(now: number = Date.now()): Promise<VaultLockState> {
  const meta = await getKeyMetadata();
  if (!meta || meta.mode === 'auto') {
    return { mode: 'auto', locked: false };
  }

  const session = getExtensionStorage('session');
  const data = await session.get([SESSION_KEY_JWK, SESSION_UNLOCKED_AT]);
  const jwk = data[SESSION_KEY_JWK] as JsonWebKey | undefined;
  const unlockedAt = data[SESSION_UNLOCKED_AT] as number | undefined;

  if (!jwk || !unlockedAt) {
    return { mode: 'passphrase', locked: true };
  }

  const config = await getVaultConfig();
  if (config.autoLockMinutes > 0 && now - unlockedAt > config.autoLockMinutes * 60_000) {
    await lockVault();
    return { mode: 'passphrase', locked: true };
  }

  return { mode: 'passphrase', locked: false, unlockedAt };
}

export async function getActiveVaultKey(now: number = Date.now()): Promise<CryptoKey | null> {
  const meta = await getKeyMetadata();
  if (!meta || meta.mode === 'auto') {
    return ensureAutoKey();
  }

  const lockState = await getVaultLockState(now);
  if (lockState.locked) return null;

  const session = getExtensionStorage('session');
  const data = await session.get(SESSION_KEY_JWK);
  const jwk = data[SESSION_KEY_JWK] as JsonWebKey | undefined;
  if (!jwk) return null;

  return importKeyFromJwk(jwk);
}

export async function enablePassphraseLock(
  passphrase: string,
  db: VaultDatabase,
  iterations: number = PBKDF2_ITERATIONS
): Promise<void> {
  if (passphrase.trim().length < 6) {
    throw new VaultCryptoError('Passphrase must be at least 6 characters');
  }

  const oldKey = await getActiveVaultKey();
  if (!oldKey) {
    throw new VaultCryptoError('Unlock the vault before changing the passphrase');
  }

  const salt = generateSaltBase64();
  const newKey = await deriveKeyFromPassphrase(passphrase, salt, iterations);
  const verifier = await createPassphraseVerifier(newKey);

  await db.reencryptAll(oldKey, newKey);

  const sessionJwk = await exportKeyToJwk(newKey);
  await setKeyMetadata({
    mode: 'passphrase',
    salt,
    iterations,
    verifier,
  });

  await getExtensionStorage('session').set({
    [SESSION_KEY_JWK]: sessionJwk,
    [SESSION_UNLOCKED_AT]: Date.now(),
  });

  await updateVaultConfig({ passphraseLockEnabled: true });
}

export async function unlockVault(passphrase: string): Promise<boolean> {
  const meta = await getKeyMetadata();
  if (!meta || meta.mode !== 'passphrase' || !meta.salt || !meta.verifier) {
    return true;
  }

  const candidateKey = await deriveKeyFromPassphrase(
    passphrase,
    meta.salt,
    meta.iterations ?? PBKDF2_ITERATIONS
  );
  const valid = await verifyPassphraseKey(meta.verifier, candidateKey);
  if (!valid) return false;

  const sessionJwk = await exportKeyToJwk(candidateKey);
  await getExtensionStorage('session').set({
    [SESSION_KEY_JWK]: sessionJwk,
    [SESSION_UNLOCKED_AT]: Date.now(),
  });
  return true;
}

export async function lockVault(): Promise<void> {
  await getExtensionStorage('session').remove([SESSION_KEY_JWK, SESSION_UNLOCKED_AT]);
}

export async function disablePassphraseLock(
  currentPassphrase: string,
  db: VaultDatabase
): Promise<boolean> {
  const unlocked = await unlockVault(currentPassphrase);
  if (!unlocked) return false;

  const currentKey = await getActiveVaultKey();
  if (!currentKey) return false;

  const freshAutoKey = await generateVaultKey();
  await db.reencryptAll(currentKey, freshAutoKey);

  const autoKeyJwk = await exportKeyToJwk(freshAutoKey);
  await setKeyMetadata({ mode: 'auto', autoKeyJwk });
  await lockVault();
  await updateVaultConfig({ passphraseLockEnabled: false });
  return true;
}

export async function resetFallbackStorageForTests(): Promise<void> {
  await fallbackLocal.remove([CONFIG_KEY, KEY_META_KEY]);
  await fallbackSession.remove([SESSION_KEY_JWK, SESSION_UNLOCKED_AT]);
}
