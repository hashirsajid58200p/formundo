import {
  decryptCloudVault,
  emptyTombstones,
  encryptCloudVault,
  exportRawAesKeyBase64,
  generateRecoveryKey,
  importRawAesKeyBase64,
  isRecoveryKeyFormat,
  mergeCloudVaults,
  mergeTombstones,
  unwrapSyncKeyWithRecoveryKey,
  wrapSyncKeyWithRecoveryKey,
} from './cloudCrypto';
import { trySilentRefreshGoogleToken } from './cloudOAuth';
import { CloudAuthError, createCloudAdapter } from './cloudProviders';
import type {
  CloudConnection,
  CloudSyncPublicStatus,
  CloudSyncResult,
  CloudTombstones,
  CloudVaultPlaintextV1,
  StoredCloudSyncState,
} from './cloudSyncTypes';
import {
  PBKDF2_ITERATIONS,
  deriveKeyFromPassphrase,
  exportKeyToJwk,
  generateSaltBase64,
  generateVaultKey,
  importKeyFromJwk,
} from './crypto';
import type { VaultDatabase } from './db';
import { getActiveVaultKey, getVaultConfig, normalizeDomain, updateVaultConfig } from './storage';

const CLOUD_STATE_KEY = 'formundo_cloud_sync_state';

let syncInFlight: Promise<CloudSyncResult> | null = null;

function getLocalStorage(): {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
} {
  const g = globalThis as unknown as {
    browser?: { storage?: { local?: ReturnType<typeof getLocalStorage> } };
    chrome?: { storage?: { local?: ReturnType<typeof getLocalStorage> } };
  };
  const area = g.browser?.storage?.local ?? g.chrome?.storage?.local;
  if (!area) {
    throw new Error('Extension local storage API is unavailable');
  }
  return area;
}

function generateDeviceId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function readStoredState(): Promise<StoredCloudSyncState | null> {
  const res = await getLocalStorage().get(CLOUD_STATE_KEY);
  const raw = res[CLOUD_STATE_KEY] as StoredCloudSyncState | undefined;
  return raw ?? null;
}

async function writeStoredState(state: StoredCloudSyncState): Promise<void> {
  await getLocalStorage().set({ [CLOUD_STATE_KEY]: state });
}

export async function clearStoredCloudState(): Promise<void> {
  await getLocalStorage().remove(CLOUD_STATE_KEY);
}

export function toPublicCloudStatus(
  state: StoredCloudSyncState | null,
  syncing: boolean
): CloudSyncPublicStatus {
  if (!state) {
    return {
      connected: false,
      ready: false,
      provider: null,
      accountLabel: '',
      autoSync: true,
      syncing: false,
      hasRecoveryKey: false,
      lastSyncedAt: null,
      lastError: null,
      needsReconnect: false,
      pendingRemote: null,
    };
  }
  return {
    connected: true,
    ready: Boolean(state.syncKeyJwk && state.salt && !state.pendingRemote),
    provider: state.connection.provider,
    accountLabel: state.connection.accountLabel,
    autoSync: state.autoSync,
    syncing,
    keyMode: state.keyMode ?? 'passphrase',
    hasRecoveryKey: Boolean(state.recoveryWrappedKey),
    lastSyncedAt: state.lastSyncedAt ?? null,
    lastError: state.lastError ?? null,
    needsReconnect: Boolean(state.needsReconnect),
    pendingRemote: state.pendingRemote
      ? {
          updatedAt: state.pendingRemote.updatedAt,
          hasRecoveryKey: state.pendingRemote.hasRecoveryKey,
        }
      : null,
  };
}

export async function getCloudSyncStatus(): Promise<CloudSyncPublicStatus> {
  const state = await readStoredState();
  return toPublicCloudStatus(state, Boolean(syncInFlight));
}

/**
 * Record timestamped tombstones whenever the user deletes local drafts, profile entries,
 * people profiles, or exclusion rules so two-device sync never resurrects deleted items.
 */
export async function recordCloudTombstone(
  updater: (t: CloudTombstones, now: number) => void
): Promise<void> {
  try {
    const state = await readStoredState();
    if (!state) return;
    const now = Date.now();
    const next = mergeTombstones(state.tombstones ?? emptyTombstones(), undefined, now);
    updater(next, now);
    await writeStoredState({ ...state, tombstones: next });
  } catch {
    // Never block local edits on tombstone storage
  }
}

export async function clearCloudDomainTombstone(
  kind: 'blockedDomains' | 'pausedDomains' | 'allowedDomains',
  domain: string
): Promise<void> {
  const clean = normalizeDomain(domain);
  if (!clean) return;
  await recordCloudTombstone((t) => {
    const map = t[kind];
    if (map) {
      delete map[clean];
    }
  });
}

async function buildLocalPlaintext(
  db: VaultDatabase,
  localKey: CryptoKey,
  tombstones?: CloudTombstones
): Promise<CloudVaultPlaintextV1> {
  const [vaultPart, config] = await Promise.all([
    db.exportPlaintextForSync(localKey),
    getVaultConfig(),
  ]);
  return {
    exportedAt: Date.now(),
    ...vaultPart,
    config: {
      retentionDays: config.retentionDays,
      siteRetentionDays: config.siteRetentionDays,
      maxSnapshotsPerField: config.maxSnapshotsPerField,
      exclusions: config.exclusions,
    },
    deletions: mergeTombstones(tombstones, undefined, Date.now()),
  };
}

/**
 * Step 1 of connecting a user's personal cloud account:
 * verifies credentials and checks whether an encrypted FormUndo backup already exists.
 * If reconnecting an already-configured account (e.g. token refresh), preserves syncKeyJwk seamlessly!
 */
export async function connectCloudAccount(
  connection: CloudConnection,
  db?: VaultDatabase
): Promise<{ status: CloudSyncPublicStatus; remoteFound: boolean; syncResult?: CloudSyncResult }> {
  const existing = await readStoredState();
  const adapter = createCloudAdapter(connection, undefined, trySilentRefreshGoogleToken);

  // Verify access by probing for an existing encrypted vault file
  const remoteEnvelope = await adapter.download();
  const effectiveConnection = adapter.getUpdatedConnection?.() ?? connection;

  const canReuseExistingKey = Boolean(
    existing &&
      existing.connection.provider === effectiveConnection.provider &&
      existing.syncKeyJwk &&
      existing.salt &&
      (!remoteEnvelope || remoteEnvelope.salt === existing.salt)
  );

  // True 1-Click Plugin Connect for Google Drive (no forced passphrase for everyday users!)
  if (effectiveConnection.provider === 'google-drive' && db && !canReuseExistingKey) {
    const localKey = await getActiveVaultKey();
    if (localKey) {
      const deviceId = existing?.deviceId ?? generateDeviceId();
      const localPlain = await buildLocalPlaintext(db, localKey, existing?.tombstones);

      // Case A: Existing 1-click Google Drive backup -> restore & merge automatically in 1 click!
      if (remoteEnvelope && remoteEnvelope.keyMode === 'account' && remoteEnvelope.accountKeyB64) {
        const syncKey = await importRawAesKeyBase64(remoteEnvelope.accountKeyB64);
        const remotePlain = await decryptCloudVault(remoteEnvelope, syncKey);
        const merged = mergeCloudVaults(localPlain, remotePlain);

        const applied = await db.applyMergedSyncState(merged, localKey);
        await updateVaultConfig({
          retentionDays: merged.config.retentionDays,
          ...(merged.config.siteRetentionDays
            ? { siteRetentionDays: merged.config.siteRetentionDays }
            : {}),
          maxSnapshotsPerField: merged.config.maxSnapshotsPerField,
          exclusions: merged.config.exclusions,
        });

        const freshEnvelope = await encryptCloudVault(
          merged,
          syncKey,
          remoteEnvelope.salt,
          deviceId,
          remoteEnvelope.iterations,
          undefined,
          { keyMode: 'account', accountKeyB64: remoteEnvelope.accountKeyB64 }
        );
        await adapter.upload(freshEnvelope);

        const syncKeyJwk = await exportKeyToJwk(syncKey);
        const now = Date.now();
        const readyState: StoredCloudSyncState = {
          connection: adapter.getUpdatedConnection?.() ?? effectiveConnection,
          deviceId,
          autoSync: existing?.autoSync ?? true,
          syncKeyJwk,
          keyMode: 'account',
          accountKeyB64: remoteEnvelope.accountKeyB64,
          salt: remoteEnvelope.salt,
          iterations: remoteEnvelope.iterations,
          tombstones: merged.deletions,
          lastSyncedAt: now,
          lastError: undefined,
          needsReconnect: false,
          dirty: false,
        };
        await writeStoredState(readyState);
        const hadLocalData =
          localPlain.snapshots.length > 0 || localPlain.profileEntries.length > 0;
        return {
          status: toPublicCloudStatus(readyState, false),
          remoteFound: true,
          syncResult: {
            syncedAt: now,
            restoredSnapshots: applied.snapshots,
            restoredProfiles: applied.profiles,
            restoredProfileEntries: applied.profileEntries,
            direction: hadLocalData ? 'merged' : 'restored',
          },
        };
      }

      // Case B: Brand-new Google Drive connection -> auto-upload immediately in 1 click!
      if (!remoteEnvelope) {
        const syncKey = await generateVaultKey();
        const accountKeyB64 = await exportRawAesKeyBase64(syncKey);
        const salt = generateSaltBase64();
        const envelope = await encryptCloudVault(
          localPlain,
          syncKey,
          salt,
          deviceId,
          PBKDF2_ITERATIONS,
          undefined,
          { keyMode: 'account', accountKeyB64 }
        );
        await adapter.upload(envelope);

        const syncKeyJwk = await exportKeyToJwk(syncKey);
        const now = Date.now();
        const readyState: StoredCloudSyncState = {
          connection: adapter.getUpdatedConnection?.() ?? effectiveConnection,
          deviceId,
          autoSync: existing?.autoSync ?? true,
          syncKeyJwk,
          keyMode: 'account',
          accountKeyB64,
          salt,
          iterations: PBKDF2_ITERATIONS,
          tombstones: localPlain.deletions,
          lastSyncedAt: now,
          lastError: undefined,
          needsReconnect: false,
          dirty: false,
        };
        await writeStoredState(readyState);
        return {
          status: toPublicCloudStatus(readyState, false),
          remoteFound: false,
          syncResult: {
            syncedAt: now,
            restoredSnapshots: localPlain.snapshots.length,
            restoredProfiles: localPlain.profiles.length,
            restoredProfileEntries: localPlain.profileEntries.length,
            direction: 'uploaded',
          },
        };
      }
    }
  }

  const nextState: StoredCloudSyncState = {
    connection: effectiveConnection,
    deviceId: existing?.deviceId ?? generateDeviceId(),
    autoSync: existing?.autoSync ?? true,
    syncKeyJwk: canReuseExistingKey ? existing?.syncKeyJwk : undefined,
    keyMode: canReuseExistingKey ? existing?.keyMode : undefined,
    accountKeyB64: canReuseExistingKey ? existing?.accountKeyB64 : undefined,
    salt: canReuseExistingKey ? existing?.salt : undefined,
    iterations: canReuseExistingKey ? existing?.iterations : undefined,
    recoveryWrappedKey: canReuseExistingKey
      ? (existing?.recoveryWrappedKey ?? remoteEnvelope?.recoveryWrappedKey)
      : remoteEnvelope?.recoveryWrappedKey,
    pendingRemote:
      !canReuseExistingKey && remoteEnvelope
        ? {
            updatedAt: remoteEnvelope.updatedAt,
            salt: remoteEnvelope.salt,
            iterations: remoteEnvelope.iterations,
            hasRecoveryKey: Boolean(remoteEnvelope.recoveryWrappedKey),
          }
        : undefined,
    tombstones: existing?.tombstones,
    lastSyncedAt: canReuseExistingKey ? existing?.lastSyncedAt : undefined,
    lastError: undefined,
    needsReconnect: false,
    dirty: canReuseExistingKey ? true : false,
  };

  await writeStoredState(nextState);
  return {
    status: toPublicCloudStatus(nextState, false),
    remoteFound: Boolean(remoteEnvelope),
  };
}

/**
 * Completes a half-finished 1-click Google Drive connection (e.g. left over from an earlier
 * build before 1-click mode) without asking the user for any Sync Passphrase.
 */
export async function completeCloudOneClickSetup(
  db: VaultDatabase
): Promise<{ status: CloudSyncPublicStatus; result: CloudSyncResult }> {
  const state = await readStoredState();
  if (!state || state.connection.provider !== 'google-drive') {
    throw new Error('Connect Google Drive first');
  }
  const { status, syncResult } = await connectCloudAccount(state.connection, db);
  if (!syncResult) {
    const result = await syncCloudNow(db);
    return { status: await getCloudSyncStatus(), result };
  }
  return { status, result: syncResult };
}

/**
 * Step 2 of connecting: unlocks/restores an existing remote backup with either the user's
 * Sync Passphrase OR their one-time Recovery Key, OR encrypts and uploads the user's first
 * backup (generating a fresh Recovery Key returned once).
 */
export async function completeCloudPassphraseSetup(
  db: VaultDatabase,
  passphraseOrRecoveryKey: string
): Promise<{ status: CloudSyncPublicStatus; result: CloudSyncResult }> {
  const secret = passphraseOrRecoveryKey.trim();
  const isRecovery = isRecoveryKeyFormat(secret);
  if (!isRecovery && (!secret || secret.length < 8)) {
    throw new Error('Sync passphrase must be at least 8 characters');
  }

  const state = await readStoredState();
  if (!state) {
    throw new Error('Connect a cloud account first');
  }

  const localKey = await getActiveVaultKey();
  if (!localKey) {
    throw new Error('Unlock your local vault first before enabling cloud sync');
  }

  const adapter = createCloudAdapter(state.connection, undefined, trySilentRefreshGoogleToken);
  const remoteEnvelope = await adapter.download();
  const localPlain = await buildLocalPlaintext(db, localKey, state.tombstones);

  if (remoteEnvelope) {
    let syncKey: CryptoKey;
    if (isRecovery) {
      if (!remoteEnvelope.recoveryWrappedKey) {
        throw new Error('This cloud backup was created before Recovery Keys were enabled.');
      }
      syncKey = await unwrapSyncKeyWithRecoveryKey(remoteEnvelope.recoveryWrappedKey, secret);
    } else {
      syncKey = await deriveKeyFromPassphrase(
        secret,
        remoteEnvelope.salt,
        remoteEnvelope.iterations
      );
    }

    const remotePlain = await decryptCloudVault(remoteEnvelope, syncKey);
    const merged = mergeCloudVaults(localPlain, remotePlain);

    const applied = await db.applyMergedSyncState(merged, localKey);
    await updateVaultConfig({
      retentionDays: merged.config.retentionDays,
      ...(merged.config.siteRetentionDays
        ? { siteRetentionDays: merged.config.siteRetentionDays }
        : {}),
      maxSnapshotsPerField: merged.config.maxSnapshotsPerField,
      exclusions: merged.config.exclusions,
    });

    // Ensure older backups without a recovery key get one now if desired; preserve existing wrapper otherwise.
    let recoveryWrappedKey = remoteEnvelope.recoveryWrappedKey;
    let newlyGeneratedRecoveryKey: string | undefined;
    if (!recoveryWrappedKey) {
      newlyGeneratedRecoveryKey = generateRecoveryKey();
      recoveryWrappedKey = await wrapSyncKeyWithRecoveryKey(syncKey, newlyGeneratedRecoveryKey);
    }

    const newEnvelope = await encryptCloudVault(
      merged,
      syncKey,
      remoteEnvelope.salt,
      state.deviceId,
      remoteEnvelope.iterations,
      recoveryWrappedKey
    );
    await adapter.upload(newEnvelope);

    const syncKeyJwk = await exportKeyToJwk(syncKey);
    const now = Date.now();
    const updatedState: StoredCloudSyncState = {
      ...state,
      connection: adapter.getUpdatedConnection?.() ?? state.connection,
      syncKeyJwk,
      salt: remoteEnvelope.salt,
      iterations: remoteEnvelope.iterations,
      recoveryWrappedKey,
      pendingRemote: undefined,
      tombstones: merged.deletions,
      lastSyncedAt: now,
      lastError: undefined,
      needsReconnect: false,
      dirty: false,
    };
    await writeStoredState(updatedState);

    const hadLocalData = localPlain.snapshots.length > 0 || localPlain.profileEntries.length > 0;
    return {
      status: toPublicCloudStatus(updatedState, false),
      result: {
        syncedAt: now,
        restoredSnapshots: applied.snapshots,
        restoredProfiles: applied.profiles,
        restoredProfileEntries: applied.profileEntries,
        direction: hadLocalData ? 'merged' : 'restored',
        ...(newlyGeneratedRecoveryKey ? { recoveryKey: newlyGeneratedRecoveryKey } : {}),
      },
    };
  }

  if (isRecovery) {
    throw new Error('Create a Sync Passphrase first — a Recovery Key is generated automatically.');
  }

  // No remote backup yet -> create fresh PBKDF2 salt, generate Recovery Key, & upload first encrypted vault!
  const salt = generateSaltBase64();
  const syncKey = await deriveKeyFromPassphrase(secret, salt, PBKDF2_ITERATIONS);
  const recoveryKey = generateRecoveryKey();
  const recoveryWrappedKey = await wrapSyncKeyWithRecoveryKey(syncKey, recoveryKey);

  const envelope = await encryptCloudVault(
    localPlain,
    syncKey,
    salt,
    state.deviceId,
    PBKDF2_ITERATIONS,
    recoveryWrappedKey
  );
  await adapter.upload(envelope);

  const syncKeyJwk = await exportKeyToJwk(syncKey);
  const now = Date.now();
  const updatedState: StoredCloudSyncState = {
    ...state,
    connection: adapter.getUpdatedConnection?.() ?? state.connection,
    syncKeyJwk,
    salt,
    iterations: PBKDF2_ITERATIONS,
    recoveryWrappedKey,
    pendingRemote: undefined,
    tombstones: localPlain.deletions,
    lastSyncedAt: now,
    lastError: undefined,
    needsReconnect: false,
    dirty: false,
  };
  await writeStoredState(updatedState);

  return {
    status: toPublicCloudStatus(updatedState, false),
    result: {
      syncedAt: now,
      restoredSnapshots: localPlain.snapshots.length,
      restoredProfiles: localPlain.profiles.length,
      restoredProfileEntries: localPlain.profileEntries.length,
      direction: 'uploaded',
      recoveryKey,
    },
  };
}

/**
 * Generates a fresh Recovery Key, re-wraps the current sync key, and uploads the updated envelope.
 */
export async function regenerateCloudRecoveryKey(
  db: VaultDatabase
): Promise<{ status: CloudSyncPublicStatus; recoveryKey: string }> {
  const state = await readStoredState();
  if (!state || !state.syncKeyJwk || !state.salt) {
    throw new Error('Cloud sync is not set up yet');
  }
  const localKey = await getActiveVaultKey();
  if (!localKey) {
    throw new Error('Vault is locked');
  }

  const syncKey = await importKeyFromJwk(state.syncKeyJwk);
  const recoveryKey = generateRecoveryKey();
  const recoveryWrappedKey = await wrapSyncKeyWithRecoveryKey(syncKey, recoveryKey);

  const adapter = createCloudAdapter(state.connection, undefined, trySilentRefreshGoogleToken);
  const localPlain = await buildLocalPlaintext(db, localKey, state.tombstones);
  const remoteEnvelope = await adapter.download();
  const merged = remoteEnvelope
    ? mergeCloudVaults(localPlain, await decryptCloudVault(remoteEnvelope, syncKey))
    : localPlain;

  const accountKeyMeta =
    state.keyMode === 'account' && state.accountKeyB64
      ? { keyMode: 'account' as const, accountKeyB64: state.accountKeyB64 }
      : undefined;

  const freshEnvelope = await encryptCloudVault(
    merged,
    syncKey,
    state.salt,
    state.deviceId,
    state.iterations ?? PBKDF2_ITERATIONS,
    recoveryWrappedKey,
    accountKeyMeta
  );
  await adapter.upload(freshEnvelope);

  const now = Date.now();
  const updatedState: StoredCloudSyncState = {
    ...state,
    connection: adapter.getUpdatedConnection?.() ?? state.connection,
    recoveryWrappedKey,
    tombstones: merged.deletions,
    lastSyncedAt: now,
    lastError: undefined,
    needsReconnect: false,
    dirty: false,
  };
  await writeStoredState(updatedState);

  return {
    status: toPublicCloudStatus(updatedState, false),
    recoveryKey,
  };
}

export async function syncCloudNow(db: VaultDatabase): Promise<CloudSyncResult> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async (): Promise<CloudSyncResult> => {
    const state = await readStoredState();
    if (!state || !state.syncKeyJwk || !state.salt) {
      throw new Error('Cloud sync is not set up yet');
    }

    const localKey = await getActiveVaultKey();
    if (!localKey) {
      throw new Error('Vault is locked');
    }

    const syncKey = await importKeyFromJwk(state.syncKeyJwk);
    const adapter = createCloudAdapter(state.connection, undefined, trySilentRefreshGoogleToken);

    try {
      const [localPlain, remoteEnvelope] = await Promise.all([
        buildLocalPlaintext(db, localKey, state.tombstones),
        adapter.download(),
      ]);

      let merged = localPlain;
      let direction: CloudSyncResult['direction'] = 'uploaded';
      const recoveryWrappedKey = state.recoveryWrappedKey ?? remoteEnvelope?.recoveryWrappedKey;

      if (remoteEnvelope) {
        const remotePlain = await decryptCloudVault(remoteEnvelope, syncKey);
        merged = mergeCloudVaults(localPlain, remotePlain);
        direction = 'merged';

        await db.applyMergedSyncState(merged, localKey);
        await updateVaultConfig({
          retentionDays: merged.config.retentionDays,
          ...(merged.config.siteRetentionDays
            ? { siteRetentionDays: merged.config.siteRetentionDays }
            : {}),
          maxSnapshotsPerField: merged.config.maxSnapshotsPerField,
          exclusions: merged.config.exclusions,
        });
      }

      const accountKeyMeta =
        state.keyMode === 'account' && state.accountKeyB64
          ? { keyMode: 'account' as const, accountKeyB64: state.accountKeyB64 }
          : undefined;

      const freshEnvelope = await encryptCloudVault(
        merged,
        syncKey,
        state.salt,
        state.deviceId,
        state.iterations ?? PBKDF2_ITERATIONS,
        accountKeyMeta ? undefined : recoveryWrappedKey,
        accountKeyMeta
      );
      await adapter.upload(freshEnvelope);

      const now = Date.now();
      await writeStoredState({
        ...state,
        connection: adapter.getUpdatedConnection?.() ?? state.connection,
        recoveryWrappedKey,
        tombstones: merged.deletions,
        lastSyncedAt: now,
        lastError: undefined,
        needsReconnect: false,
        dirty: false,
      });

      return {
        syncedAt: now,
        restoredSnapshots: merged.snapshots.length,
        restoredProfiles: merged.profiles.length,
        restoredProfileEntries: merged.profileEntries.length,
        direction,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloud sync failed';
      await writeStoredState({
        ...state,
        connection: adapter.getUpdatedConnection?.() ?? state.connection,
        lastError: message,
        needsReconnect: err instanceof CloudAuthError ? true : state.needsReconnect,
      });
      throw err;
    }
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}

export async function markCloudDirty(): Promise<boolean> {
  const state = await readStoredState();
  if (!state || !state.syncKeyJwk || !state.autoSync || state.needsReconnect) {
    return false;
  }
  if (!state.dirty) {
    await writeStoredState({ ...state, dirty: true });
  }
  return true;
}

export async function syncIfDirty(db: VaultDatabase): Promise<void> {
  const state = await readStoredState();
  if (!state || !state.syncKeyJwk || !state.autoSync || state.needsReconnect) return;
  try {
    await syncCloudNow(db);
  } catch {
    // Error is recorded cleanly in StoredCloudSyncState.lastError for UI display
  }
}

export async function setCloudAutoSync(enabled: boolean): Promise<CloudSyncPublicStatus> {
  const state = await readStoredState();
  if (!state) return toPublicCloudStatus(null, false);
  const next: StoredCloudSyncState = { ...state, autoSync: enabled };
  await writeStoredState(next);
  return toPublicCloudStatus(next, Boolean(syncInFlight));
}

export async function disconnectCloudSync(): Promise<CloudSyncPublicStatus> {
  await clearStoredCloudState();
  return toPublicCloudStatus(null, false);
}
