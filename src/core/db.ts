import { decryptJson, encryptJson, sha256Hex } from './crypto';
import type {
  DraftSession,
  EncryptedFieldRecord,
  FieldSnapshot,
  FieldSnapshotPayload,
  FormSnapshot,
  SaveSnapshotInput,
  VaultConfig,
  VaultStats,
} from './types';

export const DEFAULT_DB_NAME = 'draftvault-db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';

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
  return `dv-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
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

export class VaultDatabase {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName: string = DEFAULT_DB_NAME) {
    this.dbName = dbName;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.dbName, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
            const store = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
            store.createIndex('by_canonicalUrl', 'canonicalUrl', { unique: false });
            store.createIndex('by_origin', 'origin', { unique: false });
            store.createIndex('by_fieldKey', 'fieldKey', { unique: false });
            store.createIndex('by_createdAt', 'createdAt', { unique: false });
            store.createIndex('by_url_field', ['canonicalUrl', 'fieldKey'], { unique: false });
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
          this.dbPromise = null;
          reject(request.error ?? new Error('Failed to open DraftVault IndexedDB'));
        };
      });
    }
    return this.dbPromise;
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
    limits?: Pick<VaultConfig, 'maxSnapshotsPerField'>
  ): Promise<FieldSnapshot> {
    const db = await this.open();
    const contentHash = await sha256Hex(`${input.value}\u0000${input.htmlValue ?? ''}`);

    // Deduplicate against latest snapshot for this exact URL + field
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
      value: input.value,
      htmlValue: input.htmlValue,
      selectionStart: input.selectionStart,
      selectionEnd: input.selectionEnd,
      label: input.fingerprint.label,
      placeholder: input.fingerprint.placeholder,
      name: input.fingerprint.name,
      pageTitle: input.pageTitle,
      fullUrl: input.fullUrl,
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
      charCount: input.value.length,
      wordCount: countWords(input.value),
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

  async pruneRetention(
    config: Pick<VaultConfig, 'retentionDays' | 'maxTotalSnapshots'>,
    now: number = Date.now()
  ): Promise<number> {
    const records = await this.getRawRecords();
    const cutoff = now - config.retentionDays * 24 * 60 * 60 * 1000;
    const deleteIds = new Set<string>();

    const surviving: EncryptedFieldRecord[] = [];
    for (const rec of records) {
      if (rec.createdAt < cutoff) {
        deleteIds.add(rec.id);
      } else {
        surviving.push(rec);
      }
    }

    if (surviving.length > config.maxTotalSnapshots) {
      const overflow = surviving.slice(config.maxTotalSnapshots);
      for (const rec of overflow) {
        deleteIds.add(rec.id);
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

  async reencryptAll(oldKey: CryptoKey, newKey: CryptoKey): Promise<number> {
    const records = await this.getRawRecords();
    if (records.length === 0) return 0;

    const updated: EncryptedFieldRecord[] = [];
    for (const rec of records) {
      const payload = await decryptJson<FieldSnapshotPayload>(rec.encrypted, oldKey);
      const encrypted = await encryptJson(payload, newKey);
      updated.push({ ...rec, encrypted });
    }

    const db = await this.open();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    for (const rec of updated) {
      store.put(rec);
    }
    await transactionDone(tx);
    return updated.length;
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
