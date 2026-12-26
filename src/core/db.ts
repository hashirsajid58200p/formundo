import type {
  CloudPlaintextProfileEntry,
  CloudPlaintextSnapshot,
  CloudVaultPlaintextV1,
} from './cloudSyncTypes';
import { decryptJson, encryptJson, sha256Hex } from './crypto';
import { normalizeEmail, normalizePhone, normalizeProfileValue } from './normalizer';
import {
  DEFAULT_MAX_DRAFT_STORAGE_BYTES,
  DEFAULT_MAX_SNAPSHOT_CHARS,
  isDraftExpired,
} from './retention';
import {
  SMART_CAPTURE_CLEANUP_META_KEY,
  type SmartCaptureCleanupReport,
} from './vaultCleanup';
import type {
  DraftSession,
  EncryptedFieldRecord,
  EncryptedPendingReviewRecord,
  EncryptedProfileEntryRecord,
  EncryptedProfileRecord,
  FieldSnapshot,
  FieldSnapshotPayload,
  FormSnapshot,
  LearnProfileItem,
  MetaRecord,
  MigrationSafetyRecord,
  PendingReviewEntry,
  PendingReviewPayload,
  PendingReviewStatus,
  ProfileCategory,
  ProfileFieldEntry,
  ProfileFieldPayload,
  ProfileRecord,
  ProfileValueEntry,
  SaveSnapshotInput,
  SchemaMigrationState,
  VaultBackupImportPayload,
  VaultConfig,
  VaultStats,
} from './types';

export const DEFAULT_DB_NAME = 'formundo-db';
export const DB_VERSION = 3;
export const PENDING_REVIEW_TTL_MS = 24 * 60 * 60 * 1000;

const STORE_SNAPSHOTS = 'snapshots';
const STORE_PROFILE_LEGACY = 'profile';
const STORE_PROFILES = 'profiles';
const STORE_PROFILE_ENTRIES = 'profileEntries';
const STORE_PENDING = 'pendingReviews';
const STORE_META = 'meta';
const STORE_MIGRATION_SAFETY = 'migrationSafety';

const MAX_PROFILE_VALUES_PER_FIELD = 5;
const DEFAULT_PROFILE_NAME = 'Personal';
const META_MIGRATION_KEY = 'schemaMigration';
const META_ACTIVE_PROFILE_KEY = 'activeProfileId';

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function generateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `fu-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

async function decryptRecord(
  record: EncryptedFieldRecord,
  key: CryptoKey
): Promise<FieldSnapshot> {
  const payload = await decryptJson<FieldSnapshotPayload>(record.encrypted, key);
  return {
    id: record.id,
    fieldKey: record.fieldKey,
    canonicalUrl: record.canonicalUrl,
    origin: record.origin,
    kind: record.kind,
    reason: record.reason,
    charCount: record.charCount,
    wordCount: record.wordCount,
    contentHash: record.contentHash,
    createdAt: record.createdAt,
    fingerprintMeta: record.fingerprintMeta,
    payload,
  };
}

async function decryptProfileEntry(
  record: EncryptedProfileEntryRecord,
  key: CryptoKey
): Promise<ProfileFieldEntry> {
  const payload = await decryptJson<ProfileFieldPayload>(record.encrypted, key);
  return {
    id: record.id,
    profileId: record.profileId,
    fieldKey: record.fieldKey,
    category: record.category,
    isCustom: record.isCustom,
    label: payload.label,
    tokens: payload.tokens ?? [],
    values: payload.values ?? [],
    updatedAt: record.updatedAt,
  };
}

async function decryptPendingReview(
  record: EncryptedPendingReviewRecord,
  key: CryptoKey
): Promise<PendingReviewEntry> {
  const payload = await decryptJson<PendingReviewPayload>(record.encrypted, key);
  return {
    id: record.id,
    fieldKey: record.fieldKey,
    category: record.category,
    isCustom: record.isCustom,
    status: record.status,
    label: payload.label,
    tokens: payload.tokens ?? [],
    value: payload.value,
    sourceOrigin: payload.sourceOrigin ?? record.sourceOrigin,
    fullUrl: payload.fullUrl,
    suggestedProfileId: payload.suggestedProfileId,
    savedReason: payload.savedReason,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toLegacyProfileRecord(entry: EncryptedProfileEntryRecord): EncryptedProfileRecord {
  return {
    fieldKey: entry.fieldKey,
    category: entry.category,
    isCustom: entry.isCustom,
    updatedAt: entry.updatedAt,
    encrypted: entry.encrypted,
  };
}

export class VaultDatabase {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private defaultProfilePromise: Promise<string> | null = null;

  constructor(dbName: string = DEFAULT_DB_NAME) {
    this.dbName = dbName;
  }

  private openRaw(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = request.result;
        const tx = request.transaction;
        if (!tx) return;
        const oldVersion = event.oldVersion;

        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
            const store = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
            store.createIndex('by_canonicalUrl', 'canonicalUrl', { unique: false });
            store.createIndex('by_origin', 'origin', { unique: false });
            store.createIndex('by_fieldKey', 'fieldKey', { unique: false });
            store.createIndex('by_createdAt', 'createdAt', { unique: false });
            store.createIndex('by_url_field', ['canonicalUrl', 'fieldKey'], { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_PROFILE_LEGACY)) {
            const profileStore = db.createObjectStore(STORE_PROFILE_LEGACY, { keyPath: 'fieldKey' });
            profileStore.createIndex('by_category', 'category', { unique: false });
            profileStore.createIndex('by_updatedAt', 'updatedAt', { unique: false });
          }
        }

        if (oldVersion < 3) {
          if (!db.objectStoreNames.contains(STORE_PROFILES)) {
            const profiles = db.createObjectStore(STORE_PROFILES, { keyPath: 'id' });
            profiles.createIndex('by_updatedAt', 'updatedAt', { unique: false });
            profiles.createIndex('by_isDefault', 'isDefault', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_PROFILE_ENTRIES)) {
            const entries = db.createObjectStore(STORE_PROFILE_ENTRIES, { keyPath: 'id' });
            entries.createIndex('by_profileId', 'profileId', { unique: false });
            entries.createIndex('by_fieldKey', 'fieldKey', { unique: false });
            entries.createIndex('by_profile_field', ['profileId', 'fieldKey'], { unique: false });
            entries.createIndex('by_category', 'category', { unique: false });
            entries.createIndex('by_updatedAt', 'updatedAt', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_PENDING)) {
            const pending = db.createObjectStore(STORE_PENDING, { keyPath: 'id' });
            pending.createIndex('by_status', 'status', { unique: false });
            pending.createIndex('by_fieldKey', 'fieldKey', { unique: false });
            pending.createIndex('by_createdAt', 'createdAt', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_MIGRATION_SAFETY)) {
            db.createObjectStore(STORE_MIGRATION_SAFETY, { keyPath: 'id' });
          }

          const now = Date.now();
          const metaStore = tx.objectStore(STORE_META);
          const initial: SchemaMigrationState = {
            key: META_MIGRATION_KEY,
            fromVersion: oldVersion,
            toVersion: 3,
            stage: oldVersion < 2 ? 'complete' : 'pending',
            safetyCopyCount: 0,
            migratedEntryCount: 0,
            updatedAt: now,
          };
          metaStore.put(initial);

          // Synchronous safety copy of already-encrypted legacy profile rows.
          if (db.objectStoreNames.contains(STORE_PROFILE_LEGACY)) {
            const legacy = tx.objectStore(STORE_PROFILE_LEGACY);
            const safety = tx.objectStore(STORE_MIGRATION_SAFETY);
            const cursorReq = legacy.openCursor();
            let copied = 0;
            cursorReq.onsuccess = () => {
              const cursor = cursorReq.result;
              if (!cursor) {
                const state: SchemaMigrationState = {
                  ...initial,
                  stage: 'safety_copied',
                  safetyCopyCount: copied,
                  updatedAt: Date.now(),
                };
                metaStore.put(state);
                return;
              }
              const rec = cursor.value as EncryptedProfileRecord;
              const safetyRec: MigrationSafetyRecord = {
                id: rec.fieldKey,
                fieldKey: rec.fieldKey,
                category: rec.category,
                isCustom: rec.isCustom,
                updatedAt: rec.updatedAt,
                encrypted: rec.encrypted,
                copiedAt: Date.now(),
              };
              safety.put(safetyRec);
              copied += 1;
              cursor.continue();
            };
          }
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('Failed to open FormUndo IndexedDB'));
      };
    });
  }

  private async open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        try {
          const db = await this.openRaw();
          await this.ensureSchemaMigrated(db);
          return db;
        } catch (err) {
          this.dbPromise = null;
          throw err;
        }
      })();
    }
    return this.dbPromise;
  }

  private async readMeta<T extends MetaRecord>(db: IDBDatabase, key: string): Promise<T | null> {
    if (!db.objectStoreNames.contains(STORE_META)) return null;
    const tx = db.transaction(STORE_META, 'readonly');
    const value = (await requestToPromise(tx.objectStore(STORE_META).get(key))) as T | undefined;
    return value ?? null;
  }

  private async writeMeta(db: IDBDatabase, record: MetaRecord): Promise<void> {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put(record);
    await transactionDone(tx);
  }

  private async updateMigration(
    db: IDBDatabase,
    patch: Partial<Omit<SchemaMigrationState, 'key'>>
  ): Promise<SchemaMigrationState> {
    const current =
      (await this.readMeta<SchemaMigrationState>(db, META_MIGRATION_KEY)) ??
      ({
        key: META_MIGRATION_KEY,
        fromVersion: 2,
        toVersion: 3,
        stage: 'pending',
        safetyCopyCount: 0,
        migratedEntryCount: 0,
        updatedAt: Date.now(),
      } satisfies SchemaMigrationState);

    const next: SchemaMigrationState = {
      ...current,
      ...patch,
      key: META_MIGRATION_KEY,
      updatedAt: Date.now(),
    };
    await this.writeMeta(db, next);
    return next;
  }

  /**
   * Resumable v2→v3 migration. Safe to call on every open.
   * Uses already-encrypted legacy rows as the safety copy (no plaintext).
   */
  async ensureSchemaMigrated(db?: IDBDatabase): Promise<SchemaMigrationState> {
    const database = db ?? (await this.openRaw());
    let state =
      (await this.readMeta<SchemaMigrationState>(database, META_MIGRATION_KEY)) ??
      ({
        key: META_MIGRATION_KEY,
        fromVersion: 2,
        toVersion: 3,
        stage: 'pending',
        safetyCopyCount: 0,
        migratedEntryCount: 0,
        updatedAt: Date.now(),
      } satisfies SchemaMigrationState);

    try {
      if (state.stage === 'complete') {
        await this.ensureDefaultProfile(database, state.defaultProfileId);
        return state;
      }

      // Stage: safety_copied (or recover if upgrade cursor did not finish)
      if (state.stage === 'pending' || state.stage === 'safety_copied') {
        const safetyCount = await this.copyLegacyToSafetyIfNeeded(database);
        state = await this.updateMigration(database, {
          stage: 'safety_copied',
          safetyCopyCount: safetyCount,
          error: undefined,
        });
      }

      // Stage: default profile
      if (
        state.stage === 'safety_copied' ||
        state.stage === 'default_profile_ready' ||
        state.stage === 'entries_migrated' ||
        state.stage === 'legacy_cleared'
      ) {
        const profileId = await this.ensureDefaultProfile(database, state.defaultProfileId);
        state = await this.updateMigration(database, {
          stage: state.stage === 'safety_copied' ? 'default_profile_ready' : state.stage,
          defaultProfileId: profileId,
        });
      }

      // Stage: migrate entries from safety copy (idempotent by fieldKey)
      if (state.stage === 'default_profile_ready' || state.stage === 'entries_migrated') {
        const profileId = state.defaultProfileId ?? (await this.ensureDefaultProfile(database));
        const migrated = await this.migrateSafetyEntries(database, profileId);
        state = await this.updateMigration(database, {
          stage: 'entries_migrated',
          migratedEntryCount: migrated,
          defaultProfileId: profileId,
        });
      }

      // Stage: clear legacy flat profile store
      if (state.stage === 'entries_migrated' || state.stage === 'legacy_cleared') {
        await this.clearLegacyProfileStore(database);
        state = await this.updateMigration(database, { stage: 'legacy_cleared' });
      }

      state = await this.updateMigration(database, {
        stage: 'complete',
        error: undefined,
      });
      return state;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Migration failed';
      return this.updateMigration(database, { error: message });
    }
  }

  private async copyLegacyToSafetyIfNeeded(db: IDBDatabase): Promise<number> {
    if (!db.objectStoreNames.contains(STORE_MIGRATION_SAFETY)) return 0;

    const existingSafety = await this.getAllFromStore<MigrationSafetyRecord>(
      db,
      STORE_MIGRATION_SAFETY
    );
    if (existingSafety.length > 0) return existingSafety.length;

    if (!db.objectStoreNames.contains(STORE_PROFILE_LEGACY)) return 0;

    const legacy = await this.getAllFromStore<EncryptedProfileRecord>(db, STORE_PROFILE_LEGACY);
    if (legacy.length === 0) return 0;

    const tx = db.transaction(STORE_MIGRATION_SAFETY, 'readwrite');
    const store = tx.objectStore(STORE_MIGRATION_SAFETY);
    const now = Date.now();
    for (const rec of legacy) {
      const safetyRec: MigrationSafetyRecord = {
        id: rec.fieldKey,
        fieldKey: rec.fieldKey,
        category: rec.category,
        isCustom: rec.isCustom,
        updatedAt: rec.updatedAt,
        encrypted: rec.encrypted,
        copiedAt: now,
      };
      store.put(safetyRec);
    }
    await transactionDone(tx);
    return legacy.length;
  }

  private async migrateSafetyEntries(db: IDBDatabase, profileId: string): Promise<number> {
    const safety = await this.getAllFromStore<MigrationSafetyRecord>(db, STORE_MIGRATION_SAFETY);
    if (safety.length === 0) return 0;

    const existing = await this.getRawProfileEntriesForProfile(db, profileId);
    const byField = new Map(existing.map((e) => [e.fieldKey, e]));

    const tx = db.transaction(STORE_PROFILE_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_PROFILE_ENTRIES);
    let migrated = 0;

    for (const rec of safety) {
      const current = byField.get(rec.fieldKey);
      if (current) {
        // Keep existing entry (resume-safe); do not duplicate.
        migrated += 1;
        continue;
      }
      const entry: EncryptedProfileEntryRecord = {
        id: generateId(),
        profileId,
        fieldKey: rec.fieldKey,
        category: rec.category,
        isCustom: rec.isCustom,
        updatedAt: rec.updatedAt,
        encrypted: rec.encrypted,
      };
      store.put(entry);
      migrated += 1;
    }

    await transactionDone(tx);
    return migrated;
  }

  private async clearLegacyProfileStore(db: IDBDatabase): Promise<void> {
    if (!db.objectStoreNames.contains(STORE_PROFILE_LEGACY)) return;
    const tx = db.transaction(STORE_PROFILE_LEGACY, 'readwrite');
    tx.objectStore(STORE_PROFILE_LEGACY).clear();
    await transactionDone(tx);
  }

  private async getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
    if (!db.objectStoreNames.contains(storeName)) return [];
    const tx = db.transaction(storeName, 'readonly');
    return (await requestToPromise(tx.objectStore(storeName).getAll())) as T[];
  }

  private async ensureDefaultProfile(db: IDBDatabase, existingId?: string): Promise<string> {
    if (this.defaultProfilePromise) {
      return this.defaultProfilePromise;
    }
    const run = (async (): Promise<string> => {
      const profiles = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
      const byId = existingId ? profiles.find((p) => p.id === existingId) : undefined;
      if (byId) {
        await this.writeMeta(db, {
          key: META_ACTIVE_PROFILE_KEY,
          value: byId.id,
          updatedAt: Date.now(),
        });
        return byId.id;
      }

      const defaultExisting = profiles.find((p) => p.isDefault) ?? profiles[0];
      if (defaultExisting) {
        if (!defaultExisting.isDefault) {
          const tx = db.transaction(STORE_PROFILES, 'readwrite');
          tx.objectStore(STORE_PROFILES).put({ ...defaultExisting, isDefault: true });
          await transactionDone(tx);
        }
        await this.writeMeta(db, {
          key: META_ACTIVE_PROFILE_KEY,
          value: defaultExisting.id,
          updatedAt: Date.now(),
        });
        return defaultExisting.id;
      }

      const now = Date.now();
      const profile: ProfileRecord = {
        id: generateId(),
        name: DEFAULT_PROFILE_NAME,
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      };
      const tx = db.transaction(STORE_PROFILES, 'readwrite');
      tx.objectStore(STORE_PROFILES).put(profile);
      await transactionDone(tx);
      await this.writeMeta(db, {
        key: META_ACTIVE_PROFILE_KEY,
        value: profile.id,
        updatedAt: now,
      });
      return profile.id;
    })();
    this.defaultProfilePromise = run;
    try {
      return await run;
    } finally {
      if (this.defaultProfilePromise === run) {
        this.defaultProfilePromise = null;
      }
    }
  }

  private async getRawProfileEntriesForProfile(
    db: IDBDatabase,
    profileId: string
  ): Promise<EncryptedProfileEntryRecord[]> {
    if (!db.objectStoreNames.contains(STORE_PROFILE_ENTRIES)) return [];
    const tx = db.transaction(STORE_PROFILE_ENTRIES, 'readonly');
    const index = tx.objectStore(STORE_PROFILE_ENTRIES).index('by_profileId');
    return (await requestToPromise(
      index.getAll(IDBKeyRange.only(profileId))
    )) as EncryptedProfileEntryRecord[];
  }

  async getMigrationState(): Promise<SchemaMigrationState | null> {
    const db = await this.open();
    return this.readMeta<SchemaMigrationState>(db, META_MIGRATION_KEY);
  }

  async close(): Promise<void> {
    if (!this.dbPromise) return;
    const db = await this.dbPromise;
    db.close();
    this.dbPromise = null;
  }

  async saveSnapshot(
    input: SaveSnapshotInput,
    key: CryptoKey,
    limits?: Partial<Pick<VaultConfig, 'maxSnapshotsPerField' | 'maxSnapshotChars'>>
  ): Promise<FieldSnapshot> {
    const db = await this.open();
    const maxChars = Math.max(100, limits?.maxSnapshotChars ?? DEFAULT_MAX_SNAPSHOT_CHARS);
    const boundedValue =
      input.value.length > maxChars ? input.value.slice(0, maxChars) : input.value;
    const boundedHtml =
      typeof input.htmlValue === 'string' && input.htmlValue.length > maxChars * 2
        ? input.htmlValue.slice(0, maxChars * 2)
        : input.htmlValue;

    const contentHash = await sha256Hex(`${boundedValue}\u0000${boundedHtml ?? ''}`);

    const existingRecords = await this.getRawByUrlAndField(
      db,
      input.fingerprint.canonicalUrl,
      input.fingerprint.fieldKey
    );

    const latest = existingRecords[0];
    if (latest && latest.contentHash === contentHash && input.reason !== 'pre-wipe') {
      return decryptRecord(latest, key);
    }

    const payload: FieldSnapshotPayload = {
      value: boundedValue,
      htmlValue: boundedHtml,
      selectionStart: input.selectionStart,
      selectionEnd: input.selectionEnd,
      label: input.fingerprint.label,
      placeholder: input.fingerprint.placeholder,
      name: input.fingerprint.name,
      pageTitle: input.pageTitle,
      fullUrl: input.fullUrl,
      savedReason: input.savedReason,
    };

    const encrypted = await encryptJson(payload, key);
    const createdAt = input.createdAt ?? Date.now();

    const record: EncryptedFieldRecord = {
      id: generateId(),
      fieldKey: input.fingerprint.fieldKey,
      canonicalUrl: input.fingerprint.canonicalUrl,
      origin: input.fingerprint.origin,
      kind: input.fingerprint.kind,
      reason: input.reason,
      charCount: boundedValue.length,
      wordCount: countWords(boundedValue),
      contentHash,
      createdAt,
      fingerprintMeta: {
        tagName: input.fingerprint.tagName,
        inputType: input.fingerprint.inputType,
        inShadowDom: input.fingerprint.inShadowDom,
        shadowHostTags: input.fingerprint.shadowHostTags,
        fieldIndex: input.fingerprint.fieldIndex,
        autocomplete: input.fingerprint.autocomplete,
      },
      encrypted,
    };

    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    store.put(record);

    const maxPerField = limits?.maxSnapshotsPerField ?? 40;
    const allForField = [record, ...existingRecords].sort((a, b) => b.createdAt - a.createdAt);
    if (allForField.length > maxPerField) {
      const toDelete = allForField.slice(maxPerField);
      for (const stale of toDelete) {
        store.delete(stale.id);
      }
    }

    await transactionDone(tx);

    return {
      id: record.id,
      fieldKey: record.fieldKey,
      canonicalUrl: record.canonicalUrl,
      origin: record.origin,
      kind: record.kind,
      reason: record.reason,
      charCount: record.charCount,
      wordCount: record.wordCount,
      contentHash: record.contentHash,
      createdAt: record.createdAt,
      fingerprintMeta: record.fingerprintMeta,
      payload,
    };
  }

  private async getRawByUrlAndField(
    db: IDBDatabase,
    canonicalUrl: string,
    fieldKey: string
  ): Promise<EncryptedFieldRecord[]> {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const index = tx.objectStore(STORE_SNAPSHOTS).index('by_url_field');
    const records = (await requestToPromise(
      index.getAll(IDBKeyRange.only([canonicalUrl, fieldKey]))
    )) as EncryptedFieldRecord[];
    return records.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getRawRecords(): Promise<EncryptedFieldRecord[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const records = (await requestToPromise(
      tx.objectStore(STORE_SNAPSHOTS).getAll()
    )) as EncryptedFieldRecord[];
    return records.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getSnapshotsByUrl(canonicalUrl: string, key: CryptoKey): Promise<FieldSnapshot[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const index = tx.objectStore(STORE_SNAPSHOTS).index('by_canonicalUrl');
    const records = (await requestToPromise(
      index.getAll(IDBKeyRange.only(canonicalUrl))
    )) as EncryptedFieldRecord[];
    records.sort((a, b) => b.createdAt - a.createdAt);
    return Promise.all(records.map((r) => decryptRecord(r, key)));
  }

  async getFieldHistory(
    canonicalUrl: string,
    fieldKey: string,
    key: CryptoKey
  ): Promise<FieldSnapshot[]> {
    const db = await this.open();
    const records = await this.getRawByUrlAndField(db, canonicalUrl, fieldKey);
    return Promise.all(records.map((r) => decryptRecord(r, key)));
  }

  async getFormSnapshot(canonicalUrl: string, key: CryptoKey): Promise<FormSnapshot | null> {
    const snapshots = await this.getSnapshotsByUrl(canonicalUrl, key);
    if (snapshots.length === 0) return null;

    const latestByField = new Map<string, FieldSnapshot>();
    for (const snap of snapshots) {
      if (!latestByField.has(snap.fieldKey)) {
        latestByField.set(snap.fieldKey, snap);
      }
    }

    const fields = Array.from(latestByField.values()).sort(
      (a, b) => a.fingerprintMeta.fieldIndex - b.fingerprintMeta.fieldIndex
    );
    const newest = snapshots[0]!;

    return {
      canonicalUrl,
      origin: newest.origin,
      pageTitle: newest.payload.pageTitle || canonicalUrl,
      updatedAt: newest.createdAt,
      fields,
      totalSnapshots: snapshots.length,
    };
  }

  async listSessions(key: CryptoKey): Promise<DraftSession[]> {
    const records = await this.getRawRecords();
    const grouped = new Map<
      string,
      {
        origin: string;
        newestRecord: EncryptedFieldRecord;
        fieldKeys: Set<string>;
        snapshotCount: number;
        hasPreWipe: boolean;
      }
    >();

    for (const rec of records) {
      const existing = grouped.get(rec.canonicalUrl);
      if (!existing) {
        grouped.set(rec.canonicalUrl, {
          origin: rec.origin,
          newestRecord: rec,
          fieldKeys: new Set([rec.fieldKey]),
          snapshotCount: 1,
          hasPreWipe: rec.reason === 'pre-wipe',
        });
      } else {
        existing.fieldKeys.add(rec.fieldKey);
        existing.snapshotCount += 1;
        if (rec.reason === 'pre-wipe') existing.hasPreWipe = true;
        if (rec.createdAt > existing.newestRecord.createdAt) {
          existing.newestRecord = rec;
        }
      }
    }

    const sessions: DraftSession[] = [];
    for (const [canonicalUrl, meta] of grouped.entries()) {
      const decryptedNewest = await decryptRecord(meta.newestRecord, key);
      sessions.push({
        canonicalUrl,
        origin: meta.origin,
        pageTitle: decryptedNewest.payload.pageTitle || canonicalUrl,
        fieldCount: meta.fieldKeys.size,
        snapshotCount: meta.snapshotCount,
        hasPreWipe: meta.hasPreWipe,
        lastUpdatedAt: meta.newestRecord.createdAt,
      });
    }

    return sessions.sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt);
  }

  async searchSnapshots(query: string, key: CryptoKey): Promise<FieldSnapshot[]> {
    const needle = query.trim().toLowerCase();
    const records = await this.getRawRecords();
    const decrypted = await Promise.all(records.map((r) => decryptRecord(r, key)));
    if (!needle) return decrypted;

    return decrypted.filter((snap) => {
      return (
        snap.payload.value.toLowerCase().includes(needle) ||
        snap.payload.label.toLowerCase().includes(needle) ||
        snap.payload.pageTitle.toLowerCase().includes(needle) ||
        snap.canonicalUrl.toLowerCase().includes(needle)
      );
    });
  }

  async getSnapshotCountForUrl(canonicalUrl: string): Promise<number> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const index = tx.objectStore(STORE_SNAPSHOTS).index('by_canonicalUrl');
    return requestToPromise(index.count(IDBKeyRange.only(canonicalUrl)));
  }

  async deleteSnapshot(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).delete(id);
    await transactionDone(tx);
  }

  async deleteByUrl(canonicalUrl: string): Promise<number> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    const index = store.index('by_canonicalUrl');
    const keys = await requestToPromise(index.getAllKeys(IDBKeyRange.only(canonicalUrl)));
    for (const key of keys) {
      store.delete(key);
    }
    await transactionDone(tx);
    return keys.length;
  }

  async deleteByOrigin(origin: string): Promise<number> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    const index = store.index('by_origin');
    const keys = await requestToPromise(index.getAllKeys(IDBKeyRange.only(origin)));
    for (const key of keys) {
      store.delete(key);
    }
    await transactionDone(tx);
    return keys.length;
  }

  async clearAll(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).clear();
    await transactionDone(tx);
  }

  /**
   * Replace vault IDB contents with a normalized backup payload (Phase 6).
   * Does not touch chrome.storage key metadata — caller applies that separately.
   */
  async importBackupPayload(payload: VaultBackupImportPayload): Promise<{
    records: number;
    profiles: number;
    profileEntries: number;
    pendingReviews: number;
  }> {
    const db = await this.open();
    const storeNames = [
      STORE_SNAPSHOTS,
      STORE_PROFILES,
      STORE_PROFILE_ENTRIES,
      STORE_PENDING,
      STORE_META,
      STORE_MIGRATION_SAFETY,
      STORE_PROFILE_LEGACY,
    ].filter((name) => db.objectStoreNames.contains(name));

    const tx = db.transaction(storeNames, 'readwrite');
    for (const name of storeNames) {
      tx.objectStore(name).clear();
    }

    const snapStore = tx.objectStore(STORE_SNAPSHOTS);
    for (const rec of payload.records) {
      snapStore.put(rec);
    }

    const profileStore = tx.objectStore(STORE_PROFILES);
    for (const profile of payload.profiles) {
      profileStore.put(profile);
    }

    const entryStore = tx.objectStore(STORE_PROFILE_ENTRIES);
    for (const entry of payload.profileEntries) {
      entryStore.put(entry);
    }

    const pendingStore = tx.objectStore(STORE_PENDING);
    for (const pending of payload.pendingReviews) {
      pendingStore.put(pending);
    }

    const metaStore = tx.objectStore(STORE_META);
    const now = Date.now();
    metaStore.put({
      key: META_ACTIVE_PROFILE_KEY,
      value: payload.activeProfileId,
      updatedAt: now,
    });
    metaStore.put({
      key: META_MIGRATION_KEY,
      fromVersion: 2,
      toVersion: DB_VERSION,
      stage: 'complete',
      safetyCopyCount: 0,
      migratedEntryCount: payload.profileEntries.length,
      defaultProfileId: payload.activeProfileId,
      updatedAt: now,
    } satisfies SchemaMigrationState);

    await transactionDone(tx);

    return {
      records: payload.records.length,
      profiles: payload.profiles.length,
      profileEntries: payload.profileEntries.length,
      pendingReviews: payload.pendingReviews.length,
    };
  }

  /**
   * Decrypt local drafts, profiles, and profile entries into an in-memory snapshot
   * for zero-knowledge E2EE cloud sync (encrypted immediately before leaving browser).
   */
  async exportPlaintextForSync(
    key: CryptoKey
  ): Promise<Omit<CloudVaultPlaintextV1, 'exportedAt' | 'config'>> {
    const [rawSnapshots, profiles, activeProfileId, rawEntries] = await Promise.all([
      this.getRawRecords(),
      this.listProfiles(),
      this.getActiveProfileId(),
      this.getRawProfileEntryRecords(),
    ]);

    const snapshots: CloudPlaintextSnapshot[] = [];
    for (const rec of rawSnapshots) {
      try {
        const dec = await decryptRecord(rec, key);
        snapshots.push(dec);
      } catch {
        // Skip undecryptable legacy entries cleanly
      }
    }

    const profileEntries: CloudPlaintextProfileEntry[] = [];
    for (const rec of rawEntries) {
      try {
        const dec = await decryptProfileEntry(rec, key);
        profileEntries.push({
          profileId: dec.profileId ?? rec.profileId,
          fieldKey: dec.fieldKey,
          category: dec.category,
          isCustom: dec.isCustom,
          updatedAt: dec.updatedAt,
          payload: {
            label: dec.label,
            tokens: dec.tokens,
            values: dec.values,
          },
        });
      } catch {
        // Skip undecryptable legacy entries cleanly
      }
    }

    return {
      activeProfileId,
      profiles,
      profileEntries,
      snapshots,
    };
  }

  /**
   * Re-encrypt a merged cloud vault state under the local device vault key
   * and atomically apply it to IndexedDB (preserving any queued pending reviews).
   */
  async applyMergedSyncState(
    merged: CloudVaultPlaintextV1,
    localKey: CryptoKey
  ): Promise<{ snapshots: number; profiles: number; profileEntries: number }> {
    const existingPending = await this.getRawPendingReviews();

    const encryptedRecords: EncryptedFieldRecord[] = [];
    for (const snap of merged.snapshots) {
      const encrypted = await encryptJson(snap.payload, localKey);
      encryptedRecords.push({
        id: snap.id,
        fieldKey: snap.fieldKey,
        canonicalUrl: snap.canonicalUrl,
        origin: snap.origin,
        kind: snap.kind,
        reason: snap.reason,
        charCount: snap.charCount,
        wordCount: snap.wordCount,
        contentHash: snap.contentHash,
        createdAt: snap.createdAt,
        fingerprintMeta: snap.fingerprintMeta,
        encrypted,
      });
    }

    const encryptedEntries: EncryptedProfileEntryRecord[] = [];
    for (const entry of merged.profileEntries) {
      const encrypted = await encryptJson(entry.payload, localKey);
      encryptedEntries.push({
        id: `${entry.profileId}::${entry.fieldKey}`,
        profileId: entry.profileId,
        fieldKey: entry.fieldKey,
        category: entry.category,
        isCustom: entry.isCustom,
        updatedAt: entry.updatedAt,
        encrypted,
      });
    }

    const result = await this.importBackupPayload({
      formatVersion: 3,
      encryptionMode: 'auto',
      records: encryptedRecords,
      profiles: merged.profiles,
      profileEntries: encryptedEntries,
      pendingReviews: existingPending,
      activeProfileId: merged.activeProfileId,
    });

    return {
      snapshots: result.records,
      profiles: result.profiles,
      profileEntries: result.profileEntries,
    };
  }

  async pruneRetention(
    config: Pick<VaultConfig, 'retentionDays' | 'maxTotalSnapshots'> & {
      siteRetentionDays?: Record<string, number>;
      maxDraftStorageBytes?: number;
    },
    now: number = Date.now()
  ): Promise<number> {
    const records = await this.getRawRecords();
    const deleteIds = new Set<string>();

    const surviving: EncryptedFieldRecord[] = [];
    for (const rec of records) {
      if (isDraftExpired(rec.createdAt, rec.origin, config, now)) {
        deleteIds.add(rec.id);
      } else {
        surviving.push(rec);
      }
    }

    // Surviving records are already sorted newest-first by createdAt.
    if (surviving.length > config.maxTotalSnapshots) {
      const overflow = surviving.slice(config.maxTotalSnapshots);
      for (const rec of overflow) {
        deleteIds.add(rec.id);
      }
    }

    // Enforce sensible total encrypted draft byte limit (oldest drafts dropped first; Profile untouched).
    const maxBytes = config.maxDraftStorageBytes ?? DEFAULT_MAX_DRAFT_STORAGE_BYTES;
    if (maxBytes > 0) {
      let runningBytes = 0;
      let keptCount = 0;
      for (const rec of surviving) {
        if (deleteIds.has(rec.id)) continue;
        const recBytes = rec.encrypted.ciphertext.length + 256;
        if (keptCount > 0 && runningBytes + recBytes > maxBytes) {
          deleteIds.add(rec.id);
        } else {
          runningBytes += recBytes;
          keptCount += 1;
        }
      }
    }

    if (deleteIds.size === 0) return 0;

    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    for (const id of deleteIds) {
      store.delete(id);
    }
    await transactionDone(tx);
    return deleteIds.size;
  }

  // ---------------------------------------------------------------------------
  // Profiles (v3)
  // ---------------------------------------------------------------------------

  /** Pull identity signals from a learn/queue batch. */
  extractIdentityHints(items: readonly LearnProfileItem[]): {
    email?: string;
    fullName?: string;
    phone?: string;
  } {
    let email: string | undefined;
    let fullName: string | undefined;
    let phone: string | undefined;
    let firstName: string | undefined;
    let lastName: string | undefined;

    for (const item of items) {
      const value = item.value.trim();
      if (!value) continue;
      if (item.fieldKey === 'email') email = normalizeEmail(value);
      else if (item.fieldKey === 'fullName') fullName = value.replace(/\s+/g, ' ');
      else if (item.fieldKey === 'phone') phone = normalizePhone(value);
      else if (item.fieldKey === 'firstName') firstName = value;
      else if (item.fieldKey === 'lastName') lastName = value;
    }

    if (!fullName && firstName && lastName) {
      fullName = `${firstName} ${lastName}`.replace(/\s+/g, ' ');
    }

    return { email, fullName, phone };
  }

  private identityConflicts(
    profile: ProfileRecord,
    hints: { email?: string; fullName?: string; phone?: string }
  ): boolean {
    if (hints.email && profile.anchorEmail && profile.anchorEmail !== hints.email) return true;
    if (
      hints.fullName &&
      profile.anchorName &&
      profile.anchorName.toLowerCase() !== hints.fullName.toLowerCase()
    ) {
      return true;
    }
    if (hints.phone && profile.anchorEmail && hints.email && profile.anchorEmail !== hints.email) {
      return true;
    }
    return false;
  }

  private identityMatches(
    profile: ProfileRecord,
    hints: { email?: string; fullName?: string; phone?: string }
  ): boolean {
    if (hints.email && profile.anchorEmail && profile.anchorEmail === hints.email) return true;
    if (
      hints.fullName &&
      profile.anchorName &&
      profile.anchorName.toLowerCase() === hints.fullName.toLowerCase()
    ) {
      return true;
    }
    return false;
  }

  /**
   * Match or create a person profile for a learn batch (Phase 4).
   * Uses plaintext email/name anchors so pending-only batches still separate people.
   */
  async resolveProfileForLearnItems(
    items: LearnProfileItem[],
    options?: { setActive?: boolean }
  ): Promise<{ profile: ProfileRecord; created: boolean }> {
    const db = await this.open();
    await this.ensureDefaultProfile(db);
    const hints = this.extractIdentityHints(items);
    const profiles = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
    const activeId = await this.getActiveProfileId();
    const active = profiles.find((p) => p.id === activeId) ?? profiles[0]!;

    // Non-identity batches stay on the active profile (don't spawn empties).
    if (!hints.email && !hints.fullName && !hints.phone) {
      return { profile: active, created: false };
    }

    const matched = profiles.find((p) => this.identityMatches(p, hints));
    if (matched) {
      const patched =
        (!matched.anchorEmail && hints.email) || (!matched.anchorName && hints.fullName)
          ? await this.updateProfileAnchors(matched.id, {
              name: hints.fullName || matched.name,
              anchorEmail: hints.email ?? matched.anchorEmail,
              anchorName: hints.fullName ?? matched.anchorName,
            })
          : matched;
      if (options?.setActive !== false) {
        await this.setActiveProfile(patched.id);
      }
      return { profile: patched, created: false };
    }

    if (active && !this.identityConflicts(active, hints) && !active.anchorEmail && !active.anchorName) {
      // Claim empty/default profile for this person
      const updated = await this.updateProfileAnchors(active.id, {
        name: hints.fullName || active.name,
        anchorEmail: hints.email,
        anchorName: hints.fullName,
      });
      if (options?.setActive !== false) {
        await this.setActiveProfile(updated.id);
      }
      return { profile: updated, created: false };
    }

    const created = await this.createProfile(hints.fullName || hints.email || 'Profile', {
      anchorEmail: hints.email,
      anchorName: hints.fullName,
      setActive: options?.setActive !== false,
    });
    return { profile: created, created: true };
  }

  async updateProfileAnchors(
    profileId: string,
    patch: { name?: string; anchorEmail?: string; anchorName?: string }
  ): Promise<ProfileRecord> {
    const db = await this.open();
    const tx = db.transaction(STORE_PROFILES, 'readwrite');
    const store = tx.objectStore(STORE_PROFILES);
    const existing = (await requestToPromise(store.get(profileId))) as ProfileRecord | undefined;
    if (!existing) throw new Error('Profile not found');
    const updated: ProfileRecord = {
      ...existing,
      name: (patch.name?.trim() || existing.name).trim(),
      anchorEmail: patch.anchorEmail ?? existing.anchorEmail,
      anchorName: patch.anchorName ?? existing.anchorName,
      updatedAt: Date.now(),
    };
    store.put(updated);
    await transactionDone(tx);
    return updated;
  }

  async listProfiles(): Promise<ProfileRecord[]> {
    const db = await this.open();
    const profiles = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
    return profiles.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async getActiveProfileId(): Promise<string> {
    const db = await this.open();
    const meta = await this.readMeta<Extract<MetaRecord, { key: 'activeProfileId' }>>(
      db,
      META_ACTIVE_PROFILE_KEY
    );
    if (meta?.value) {
      const profiles = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
      if (profiles.some((p) => p.id === meta.value)) return meta.value;
    }
    return this.ensureDefaultProfile(db);
  }

  async setActiveProfile(profileId: string): Promise<ProfileRecord> {
    const db = await this.open();
    const profiles = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Profile not found');
    await this.writeMeta(db, {
      key: META_ACTIVE_PROFILE_KEY,
      value: profileId,
      updatedAt: Date.now(),
    });
    return profile;
  }

  async createProfile(
    name: string,
    options?: {
      anchorEmail?: string;
      anchorName?: string;
      setActive?: boolean;
    }
  ): Promise<ProfileRecord> {
    const db = await this.open();
    const clean = name.trim() || 'Profile';
    const existing = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
    const now = Date.now();
    const profile: ProfileRecord = {
      id: generateId(),
      name: clean,
      isDefault: existing.length === 0,
      createdAt: now,
      updatedAt: now,
      anchorEmail: options?.anchorEmail,
      anchorName: options?.anchorName ?? (clean !== 'Profile' && clean !== 'Personal' ? clean : undefined),
    };
    const tx = db.transaction(STORE_PROFILES, 'readwrite');
    tx.objectStore(STORE_PROFILES).put(profile);
    await transactionDone(tx);
    if (profile.isDefault || options?.setActive) {
      await this.writeMeta(db, {
        key: META_ACTIVE_PROFILE_KEY,
        value: profile.id,
        updatedAt: now,
      });
    }
    return profile;
  }

  async renameProfile(profileId: string, name: string): Promise<ProfileRecord> {
    const db = await this.open();
    const tx = db.transaction(STORE_PROFILES, 'readwrite');
    const store = tx.objectStore(STORE_PROFILES);
    const existing = (await requestToPromise(store.get(profileId))) as ProfileRecord | undefined;
    if (!existing) throw new Error('Profile not found');
    const updated: ProfileRecord = {
      ...existing,
      name: name.trim() || existing.name,
      updatedAt: Date.now(),
    };
    store.put(updated);
    await transactionDone(tx);
    return updated;
  }

  async deleteProfile(profileId: string): Promise<void> {
    const db = await this.open();
    const profiles = await this.getAllFromStore<ProfileRecord>(db, STORE_PROFILES);
    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;
    if (profiles.length <= 1) {
      throw new Error('Cannot delete the only profile');
    }

    const nextDefault = profiles.find((p) => p.id !== profileId)!;
    const entries = await this.getRawProfileEntriesForProfile(db, profileId);
    const activeMeta = await this.readMeta<Extract<MetaRecord, { key: 'activeProfileId' }>>(
      db,
      META_ACTIVE_PROFILE_KEY
    );
    const shouldSwitchActive = !activeMeta?.value || activeMeta.value === profileId;

    const tx = db.transaction([STORE_PROFILES, STORE_PROFILE_ENTRIES, STORE_META], 'readwrite');
    const profileStore = tx.objectStore(STORE_PROFILES);
    const entryStore = tx.objectStore(STORE_PROFILE_ENTRIES);
    const metaStore = tx.objectStore(STORE_META);

    for (const entry of entries) {
      entryStore.delete(entry.id);
    }
    profileStore.delete(profileId);

    const promoted: ProfileRecord = {
      ...nextDefault,
      isDefault: true,
      updatedAt: Date.now(),
    };
    profileStore.put(promoted);

    if (shouldSwitchActive) {
      metaStore.put({
        key: META_ACTIVE_PROFILE_KEY,
        value: promoted.id,
        updatedAt: Date.now(),
      });
    }
    await transactionDone(tx);
  }

  /**
   * Merge all encrypted entries from sourceProfileId into targetProfileId, then delete sourceProfileId.
   * Deduplicates values per fieldKey, preserving recency & combined useCount.
   */
  async mergeProfiles(
    sourceProfileId: string,
    targetProfileId: string,
    key: CryptoKey
  ): Promise<{ mergedFields: number }> {
    if (sourceProfileId === targetProfileId) {
      throw new Error('Choose two different profiles to merge');
    }
    const profiles = await this.listProfiles();
    const source = profiles.find((p) => p.id === sourceProfileId);
    const target = profiles.find((p) => p.id === targetProfileId);
    if (!source || !target) {
      throw new Error('Profile not found');
    }

    const [sourceFields, targetFields] = await Promise.all([
      this.getAllProfileFields(key, sourceProfileId),
      this.getAllProfileFields(key, targetProfileId),
    ]);

    const targetByKey = new Map(targetFields.map((f) => [f.fieldKey, f]));
    let mergedFields = 0;

    for (const sf of sourceFields) {
      const existing = targetByKey.get(sf.fieldKey);
      if (!existing) {
        await this.saveProfileField(
          sf.fieldKey,
          sf.category,
          sf.isCustom,
          {
            label: sf.label,
            tokens: [...sf.tokens],
            values: sf.values.map((v) => ({ ...v })),
          },
          key,
          targetProfileId
        );
        mergedFields += 1;
        continue;
      }

      const byNorm = new Map<string, ProfileValueEntry>();
      for (const v of existing.values) {
        byNorm.set(v.value.trim().toLowerCase(), { ...v });
      }
      for (const v of sf.values) {
        const norm = v.value.trim().toLowerCase();
        const prev = byNorm.get(norm);
        if (prev) {
          prev.useCount += v.useCount;
          prev.updatedAt = Math.max(prev.updatedAt, v.updatedAt);
          if (!prev.sourceOrigin && v.sourceOrigin) prev.sourceOrigin = v.sourceOrigin;
        } else {
          byNorm.set(norm, { ...v });
        }
      }
      const combined = Array.from(byNorm.values())
        .sort((a, b) => (b.useCount !== a.useCount ? b.useCount - a.useCount : b.updatedAt - a.updatedAt))
        .slice(0, MAX_PROFILE_VALUES_PER_FIELD);

      await this.saveProfileField(
        existing.fieldKey,
        existing.category,
        existing.isCustom,
        {
          label: existing.label || sf.label,
          tokens: Array.from(new Set([...existing.tokens, ...sf.tokens])),
          values: combined,
        },
        key,
        targetProfileId
      );
      mergedFields += 1;
    }

    // Preserve anchor metadata on target if missing
    if ((!target.anchorEmail && source.anchorEmail) || (!target.anchorName && source.anchorName)) {
      const db = await this.open();
      const tx = db.transaction(STORE_PROFILES, 'readwrite');
      tx.objectStore(STORE_PROFILES).put({
        ...target,
        anchorEmail: target.anchorEmail ?? source.anchorEmail,
        anchorName: target.anchorName ?? source.anchorName,
        updatedAt: Date.now(),
      } satisfies ProfileRecord);
      await transactionDone(tx);
    }

    await this.setActiveProfile(targetProfileId);
    await this.deleteProfile(sourceProfileId);
    return { mergedFields };
  }

  /**
   * Permanently delete all drafts, all people profiles, all profile fields, and all pending reviews,
   * leaving a single fresh empty default Personal profile.
   */
  async deleteEverything(): Promise<void> {
    const db = await this.open();
    const storeNames = [
      STORE_SNAPSHOTS,
      STORE_PROFILES,
      STORE_PROFILE_ENTRIES,
      STORE_PENDING,
      STORE_META,
    ];
    if (db.objectStoreNames.contains(STORE_PROFILE_LEGACY)) {
      storeNames.push(STORE_PROFILE_LEGACY);
    }
    const tx = db.transaction(storeNames, 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).clear();
    tx.objectStore(STORE_PROFILES).clear();
    tx.objectStore(STORE_PROFILE_ENTRIES).clear();
    tx.objectStore(STORE_PENDING).clear();
    if (db.objectStoreNames.contains(STORE_PROFILE_LEGACY)) {
      tx.objectStore(STORE_PROFILE_LEGACY).clear();
    }
    tx.objectStore(STORE_META).delete(META_ACTIVE_PROFILE_KEY);
    await transactionDone(tx);
    await this.ensureDefaultProfile(db);
  }

  async getRawProfileEntryRecords(): Promise<EncryptedProfileEntryRecord[]> {
    const db = await this.open();
    return this.getAllFromStore<EncryptedProfileEntryRecord>(db, STORE_PROFILE_ENTRIES);
  }

  /** v2-compat: flattened encrypted rows for the active profile. */
  async getRawProfileRecords(): Promise<EncryptedProfileRecord[]> {
    const db = await this.open();
    const profileId = await this.getActiveProfileId();
    const entries = await this.getRawProfileEntriesForProfile(db, profileId);
    return entries
      .map(toLegacyProfileRecord)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getAllProfileFields(key: CryptoKey, profileId?: string): Promise<ProfileFieldEntry[]> {
    const db = await this.open();
    const pid = profileId ?? (await this.getActiveProfileId());
    const records = await this.getRawProfileEntriesForProfile(db, pid);
    const fields = await Promise.all(records.map((r) => decryptProfileEntry(r, key)));
    return fields.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async upsertProfileValues(
    items: LearnProfileItem[],
    key: CryptoKey,
    profileId?: string
  ): Promise<number> {
    if (items.length === 0) return 0;

    const db = await this.open();
    const pid = profileId ?? (await this.getActiveProfileId());
    const existingRecords = await this.getRawProfileEntriesForProfile(db, pid);
    const existingByKey = new Map(existingRecords.map((r) => [r.fieldKey, r]));

    const pendingPayloads = new Map<
      string,
      {
        id: string;
        category: ProfileCategory;
        isCustom: boolean;
        payload: ProfileFieldPayload;
        updatedAt: number;
      }
    >();

    const now = Date.now();
    let changedCount = 0;

    for (const item of items) {
      const cleanVal = normalizeProfileValue(item.fieldKey, item.value);
      if (!cleanVal) continue;

      let state = pendingPayloads.get(item.fieldKey);
      if (!state) {
        const existingRec = existingByKey.get(item.fieldKey);
        if (existingRec) {
          const decrypted = await decryptProfileEntry(existingRec, key);
          state = {
            id: existingRec.id,
            category: decrypted.category,
            isCustom: decrypted.isCustom,
            payload: {
              label: decrypted.label || item.label,
              tokens: Array.from(new Set([...decrypted.tokens, ...item.tokens])),
              values: decrypted.values.map((v) => ({ ...v })),
            },
            updatedAt: decrypted.updatedAt,
          };
        } else {
          state = {
            id: generateId(),
            category: item.category,
            isCustom: item.isCustom,
            payload: {
              label: item.label,
              tokens: Array.from(new Set(item.tokens)),
              values: [],
            },
            updatedAt: now,
          };
        }
        pendingPayloads.set(item.fieldKey, state);
      }

      const active = state;
      const norm = cleanVal.toLowerCase();
      const match = active.payload.values.find((v) => v.value.trim().toLowerCase() === norm);
      if (match) {
        match.value = cleanVal;
        match.updatedAt = now;
        match.useCount += 1;
        if (item.sourceOrigin) match.sourceOrigin = item.sourceOrigin;
        if (item.savedReason) match.savedReason = item.savedReason;
      } else {
        const entry: ProfileValueEntry = {
          value: cleanVal,
          updatedAt: now,
          useCount: 1,
          sourceOrigin: item.sourceOrigin,
          savedReason: item.savedReason,
        };
        active.payload.values.unshift(entry);
      }

      active.payload.values.sort((a, b) => {
        if (b.useCount !== a.useCount) return b.useCount - a.useCount;
        return b.updatedAt - a.updatedAt;
      });
      if (active.payload.values.length > MAX_PROFILE_VALUES_PER_FIELD) {
        active.payload.values = active.payload.values.slice(0, MAX_PROFILE_VALUES_PER_FIELD);
      }

      active.updatedAt = now;
      changedCount += 1;
    }

    if (pendingPayloads.size === 0) return 0;

    const encryptedRecords: EncryptedProfileEntryRecord[] = [];
    for (const [fieldKey, state] of pendingPayloads.entries()) {
      const encrypted = await encryptJson(state.payload, key);
      encryptedRecords.push({
        id: state.id,
        profileId: pid,
        fieldKey,
        category: state.category,
        isCustom: state.isCustom,
        updatedAt: state.updatedAt,
        encrypted,
      });
    }

    const tx = db.transaction(STORE_PROFILE_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_PROFILE_ENTRIES);
    for (const rec of encryptedRecords) {
      store.put(rec);
    }
    await transactionDone(tx);
    return changedCount;
  }

  async saveProfileField(
    fieldKey: string,
    category: ProfileCategory,
    isCustom: boolean,
    payload: ProfileFieldPayload,
    key: CryptoKey,
    profileId?: string
  ): Promise<ProfileFieldEntry> {
    const db = await this.open();
    const pid = profileId ?? (await this.getActiveProfileId());
    const existing = await this.getRawProfileEntriesForProfile(db, pid);
    const prior = existing.find((e) => e.fieldKey === fieldKey);

    const cleanValues = payload.values
      .map((v) => ({ ...v, value: normalizeProfileValue(fieldKey, v.value) }))
      .filter((v) => v.value.length > 0)
      .slice(0, MAX_PROFILE_VALUES_PER_FIELD);

    const normalizedPayload: ProfileFieldPayload = {
      label: payload.label.trim() || fieldKey,
      tokens: payload.tokens,
      values: cleanValues,
    };

    const updatedAt = Date.now();
    const encrypted = await encryptJson(normalizedPayload, key);
    const record: EncryptedProfileEntryRecord = {
      id: prior?.id ?? generateId(),
      profileId: pid,
      fieldKey,
      category,
      isCustom,
      updatedAt,
      encrypted,
    };

    const tx = db.transaction(STORE_PROFILE_ENTRIES, 'readwrite');
    tx.objectStore(STORE_PROFILE_ENTRIES).put(record);
    await transactionDone(tx);

    return {
      id: record.id,
      profileId: pid,
      fieldKey,
      category,
      isCustom,
      label: normalizedPayload.label,
      tokens: normalizedPayload.tokens,
      values: normalizedPayload.values,
      updatedAt,
    };
  }

  async deleteProfileField(fieldKey: string, profileId?: string): Promise<void> {
    const db = await this.open();
    const pid = profileId ?? (await this.getActiveProfileId());
    const entries = await this.getRawProfileEntriesForProfile(db, pid);
    const match = entries.find((e) => e.fieldKey === fieldKey);
    if (!match) return;
    const tx = db.transaction(STORE_PROFILE_ENTRIES, 'readwrite');
    tx.objectStore(STORE_PROFILE_ENTRIES).delete(match.id);
    await transactionDone(tx);
  }

  async clearProfile(profileId?: string): Promise<void> {
    const db = await this.open();
    const pid = profileId ?? (await this.getActiveProfileId());
    const entries = await this.getRawProfileEntriesForProfile(db, pid);
    const tx = db.transaction([STORE_PROFILE_ENTRIES, STORE_PROFILES], 'readwrite');
    const store = tx.objectStore(STORE_PROFILE_ENTRIES);
    for (const entry of entries) {
      store.delete(entry.id);
    }
    // Reset identity anchors so the shell can be reclaimed by the next person.
    const profileStore = tx.objectStore(STORE_PROFILES);
    const existing = (await requestToPromise(profileStore.get(pid))) as ProfileRecord | undefined;
    if (existing) {
      profileStore.put({
        ...existing,
        name: existing.isDefault ? 'Personal' : existing.name,
        anchorEmail: undefined,
        anchorName: undefined,
        updatedAt: Date.now(),
      });
    }
    await transactionDone(tx);
  }

  // ---------------------------------------------------------------------------
  // Pending reviews (storage ready for Phase 2/5 UI)
  // ---------------------------------------------------------------------------

  async queuePendingReviews(
    items: LearnProfileItem[],
    key: CryptoKey,
    fullUrl?: string,
    profileId?: string
  ): Promise<number> {
    if (items.length === 0) return 0;
    const db = await this.open();
    const existingPending = await this.getPendingReviews(key, 'pending');
    const seen = new Set(
      existingPending.map(
        (p) =>
          `${p.suggestedProfileId ?? ''}\u0000${p.fieldKey}\u0000${normalizeProfileValue(p.fieldKey, p.value).toLowerCase()}`
      )
    );

    // Skip values that are already saved in the target profile so FormUndo never re-prompts for known details.
    const savedProfileValuesCache = new Map<string, Set<string>>();
    const getSavedSetForProfile = async (pid: string): Promise<Set<string>> => {
      const cached = savedProfileValuesCache.get(pid);
      if (cached) return cached;
      const entries = await this.getAllProfileFields(key, pid);
      const savedSet = new Set<string>();
      for (const entry of entries) {
        for (const v of entry.values) {
          const norm = normalizeProfileValue(entry.fieldKey, v.value).toLowerCase();
          if (norm) savedSet.add(`${entry.fieldKey}\u0000${norm}`);
        }
      }
      savedProfileValuesCache.set(pid, savedSet);
      return savedSet;
    };

    const now = Date.now();
    const records: EncryptedPendingReviewRecord[] = [];
    const fallbackProfileId = profileId ?? (await this.getActiveProfileId());

    for (const item of items) {
      const value = item.value.trim();
      if (!value) continue;
      const suggestedProfileId = item.suggestedProfileId ?? fallbackProfileId;
      const normValue = normalizeProfileValue(item.fieldKey, value).toLowerCase();
      if (!normValue) continue;

      if (suggestedProfileId) {
        const savedSet = await getSavedSetForProfile(suggestedProfileId);
        if (savedSet.has(`${item.fieldKey}\u0000${normValue}`)) {
          continue;
        }
      }

      const dedupeKey = `${suggestedProfileId ?? ''}\u0000${item.fieldKey}\u0000${normValue}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const payload: PendingReviewPayload = {
        label: item.label,
        tokens: item.tokens,
        value,
        sourceOrigin: item.sourceOrigin,
        fullUrl,
        suggestedProfileId,
        savedReason: item.savedReason,
      };
      const encrypted = await encryptJson(payload, key);
      records.push({
        id: generateId(),
        fieldKey: item.fieldKey,
        category: item.category,
        isCustom: item.isCustom,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
        sourceOrigin: item.sourceOrigin,
        encrypted,
      });
    }

    if (records.length === 0) return 0;
    const tx = db.transaction(STORE_PENDING, 'readwrite');
    const store = tx.objectStore(STORE_PENDING);
    for (const rec of records) store.put(rec);
    await transactionDone(tx);
    return records.length;
  }

  async pruneExpiredPendingReviews(now = Date.now()): Promise<number> {
    const db = await this.open();
    const cutoff = now - PENDING_REVIEW_TTL_MS;
    const tx = db.transaction(STORE_PENDING, 'readwrite');
    const store = tx.objectStore(STORE_PENDING);
    const all = (await requestToPromise(store.getAll())) as EncryptedPendingReviewRecord[];
    let pruned = 0;
    for (const rec of all) {
      if (rec.status === 'pending' && rec.createdAt < cutoff) {
        store.delete(rec.id);
        pruned += 1;
      }
    }
    await transactionDone(tx);
    return pruned;
  }

  async getPendingReviews(
    key: CryptoKey,
    status: PendingReviewStatus = 'pending',
    now = Date.now()
  ): Promise<PendingReviewEntry[]> {
    if (status === 'pending') {
      await this.pruneExpiredPendingReviews(now);
    }
    const db = await this.open();
    const tx = db.transaction(STORE_PENDING, 'readonly');
    const index = tx.objectStore(STORE_PENDING).index('by_status');
    const records = (await requestToPromise(
      index.getAll(IDBKeyRange.only(status))
    )) as EncryptedPendingReviewRecord[];
    const decrypted = await Promise.all(records.map((r) => decryptPendingReview(r, key)));
    return decrypted.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getRawPendingReviews(): Promise<EncryptedPendingReviewRecord[]> {
    const db = await this.open();
    return this.getAllFromStore<EncryptedPendingReviewRecord>(db, STORE_PENDING);
  }

  async acceptPendingReviews(
    ids: string[],
    key: CryptoKey,
    profileId?: string
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const db = await this.open();
    const txRead = db.transaction(STORE_PENDING, 'readonly');
    const storeRead = txRead.objectStore(STORE_PENDING);
    const found: EncryptedPendingReviewRecord[] = [];

    for (const id of ids) {
      const rec = (await requestToPromise(storeRead.get(id))) as
        | EncryptedPendingReviewRecord
        | undefined;
      if (!rec || rec.status !== 'pending') continue;
      found.push(rec);
    }

    // Oldest → newest so equal useCount ties prefer the latest accepted value.
    found.sort((a, b) => a.createdAt - b.createdAt);

    const byProfile = new Map<string, LearnProfileItem[]>();
    const fallbackProfileId = profileId ?? (await this.getActiveProfileId());

    for (const rec of found) {
      const payload = await decryptJson<PendingReviewPayload>(rec.encrypted, key);
      const targetId = profileId ?? payload.suggestedProfileId ?? fallbackProfileId;
      const list = byProfile.get(targetId) ?? [];
      list.push({
        fieldKey: rec.fieldKey,
        category: rec.category,
        isCustom: rec.isCustom,
        label: payload.label,
        tokens: payload.tokens,
        value: payload.value,
        sourceOrigin: payload.sourceOrigin ?? rec.sourceOrigin,
        suggestedProfileId: targetId,
        savedReason: payload.savedReason,
      });
      byProfile.set(targetId, list);
    }

    let learned = 0;
    for (const [pid, items] of byProfile.entries()) {
      learned += await this.upsertProfileValues(items, key, pid);
    }

    const now = Date.now();
    const tx = db.transaction(STORE_PENDING, 'readwrite');
    const store = tx.objectStore(STORE_PENDING);
    for (const rec of found) {
      store.put({ ...rec, status: 'accepted', updatedAt: now });
    }
    await transactionDone(tx);
    return learned;
  }

  async dismissPendingReviews(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const db = await this.open();
    const tx = db.transaction(STORE_PENDING, 'readwrite');
    const store = tx.objectStore(STORE_PENDING);
    let count = 0;
    const now = Date.now();
    for (const id of ids) {
      const rec = (await requestToPromise(store.get(id))) as EncryptedPendingReviewRecord | undefined;
      if (!rec || rec.status !== 'pending') continue;
      store.put({ ...rec, status: 'dismissed', updatedAt: now });
      count += 1;
    }
    await transactionDone(tx);
    return count;
  }

  async reencryptAll(oldKey: CryptoKey, newKey: CryptoKey): Promise<number> {
    const [records, profileEntries, pending] = await Promise.all([
      this.getRawRecords(),
      this.getRawProfileEntryRecords(),
      this.getRawPendingReviews(),
    ]);
    if (records.length === 0 && profileEntries.length === 0 && pending.length === 0) return 0;

    const updated: EncryptedFieldRecord[] = [];
    for (const rec of records) {
      const payload = await decryptJson<FieldSnapshotPayload>(rec.encrypted, oldKey);
      const encrypted = await encryptJson(payload, newKey);
      updated.push({ ...rec, encrypted });
    }

    const updatedEntries: EncryptedProfileEntryRecord[] = [];
    for (const rec of profileEntries) {
      const payload = await decryptJson<ProfileFieldPayload>(rec.encrypted, oldKey);
      const encrypted = await encryptJson(payload, newKey);
      updatedEntries.push({ ...rec, encrypted });
    }

    const updatedPending: EncryptedPendingReviewRecord[] = [];
    for (const rec of pending) {
      const payload = await decryptJson<PendingReviewPayload>(rec.encrypted, oldKey);
      const encrypted = await encryptJson(payload, newKey);
      updatedPending.push({ ...rec, encrypted });
    }

    // Also rotate migration safety copy ciphertext if present.
    const db = await this.open();
    const safety = await this.getAllFromStore<MigrationSafetyRecord>(db, STORE_MIGRATION_SAFETY);
    const updatedSafety: MigrationSafetyRecord[] = [];
    for (const rec of safety) {
      const payload = await decryptJson<ProfileFieldPayload>(rec.encrypted, oldKey);
      const encrypted = await encryptJson(payload, newKey);
      updatedSafety.push({ ...rec, encrypted });
    }

    const storeNames = [STORE_SNAPSHOTS, STORE_PROFILE_ENTRIES, STORE_PENDING, STORE_MIGRATION_SAFETY];
    const tx = db.transaction(storeNames, 'readwrite');
    const snapStore = tx.objectStore(STORE_SNAPSHOTS);
    for (const rec of updated) snapStore.put(rec);
    const entryStore = tx.objectStore(STORE_PROFILE_ENTRIES);
    for (const rec of updatedEntries) entryStore.put(rec);
    const pendingStore = tx.objectStore(STORE_PENDING);
    for (const rec of updatedPending) pendingStore.put(rec);
    const safetyStore = tx.objectStore(STORE_MIGRATION_SAFETY);
    for (const rec of updatedSafety) safetyStore.put(rec);
    await transactionDone(tx);

    return updated.length + updatedEntries.length + updatedPending.length + updatedSafety.length;
  }

  async getCleanupReport(): Promise<SmartCaptureCleanupReport | null> {
    const db = await this.open();
    const tx = db.transaction(STORE_META, 'readonly');
    const rec = (await requestToPromise(
      tx.objectStore(STORE_META).get(SMART_CAPTURE_CLEANUP_META_KEY)
    )) as { key: string; value?: SmartCaptureCleanupReport; updatedAt?: number } | undefined;
    if (!rec || !rec.value || typeof rec.value !== 'object') return null;
    return rec.value;
  }

  async saveCleanupReport(report: SmartCaptureCleanupReport): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({
      key: SMART_CAPTURE_CLEANUP_META_KEY,
      value: report,
      updatedAt: Date.now(),
    });
    await transactionDone(tx);
  }

  async dismissCleanupReviewItem(
    profileId: string,
    fieldKey: string
  ): Promise<SmartCaptureCleanupReport | null> {
    const current = await this.getCleanupReport();
    if (!current) return null;
    const remaining = current.reviewItems.filter(
      (item) => !(item.profileId === profileId && item.fieldKey === fieldKey)
    );
    const updated: SmartCaptureCleanupReport = {
      ...current,
      reviewItems: remaining,
      reviewDismissed: remaining.length === 0 ? true : current.reviewDismissed,
    };
    await this.saveCleanupReport(updated);
    return updated;
  }

  async dismissAllCleanupReview(): Promise<SmartCaptureCleanupReport | null> {
    const current = await this.getCleanupReport();
    if (!current) return null;
    const updated: SmartCaptureCleanupReport = {
      ...current,
      reviewItems: [],
      reviewDismissed: true,
    };
    await this.saveCleanupReport(updated);
    return updated;
  }

  async getVaultStats(): Promise<VaultStats> {
    const records = await this.getRawRecords();
    const urls = new Set<string>();
    const origins = new Set<string>();
    let estimatedBytes = 0;

    for (const rec of records) {
      urls.add(rec.canonicalUrl);
      origins.add(rec.origin);
      estimatedBytes += rec.encrypted.ciphertext.length + 256;
    }

    return {
      totalSnapshots: records.length,
      uniqueUrls: urls.size,
      uniqueOrigins: origins.size,
      estimatedBytes,
    };
  }
}

export const vaultDb = new VaultDatabase();
