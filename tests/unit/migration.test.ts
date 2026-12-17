import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encryptJson } from '@/core/crypto';
import { DB_VERSION, VaultDatabase } from '@/core/db';
import { getActiveVaultKey, resetFallbackStorageForTests } from '@/core/storage';
import type { EncryptedProfileRecord, ProfileFieldPayload } from '@/core/types';

const LEGACY_NAME = 'formundo-legacy-v2';

async function seedLegacyV2Database(dbName: string, key: CryptoKey): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('snapshots')) {
        const store = db.createObjectStore('snapshots', { keyPath: 'id' });
        store.createIndex('by_canonicalUrl', 'canonicalUrl', { unique: false });
        store.createIndex('by_origin', 'origin', { unique: false });
        store.createIndex('by_fieldKey', 'fieldKey', { unique: false });
        store.createIndex('by_createdAt', 'createdAt', { unique: false });
        store.createIndex('by_url_field', ['canonicalUrl', 'fieldKey'], { unique: false });
      }
      if (!db.objectStoreNames.contains('profile')) {
        const profileStore = db.createObjectStore('profile', { keyPath: 'fieldKey' });
        profileStore.createIndex('by_category', 'category', { unique: false });
        profileStore.createIndex('by_updatedAt', 'updatedAt', { unique: false });
      }
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error ?? new Error('legacy open failed'));
  });

  const payload: ProfileFieldPayload = {
    label: 'Email',
    tokens: ['email'],
    values: [{ value: 'migrate@example.com', updatedAt: 1000, useCount: 2 }],
  };
  const encrypted = await encryptJson(payload, key);
  const legacy: EncryptedProfileRecord = {
    fieldKey: 'email',
    category: 'contact',
    isCustom: false,
    updatedAt: 1000,
    encrypted,
  };

  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName, 2);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('profile', 'readwrite');
      tx.objectStore('profile').put(legacy);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error ?? new Error('legacy seed failed'));
    };
    request.onerror = () => reject(request.error ?? new Error('legacy reopen failed'));
  });
}

describe('IndexedDB v3 schema migration', () => {
  let db: VaultDatabase;
  let dbName: string;

  beforeEach(async () => {
    await resetFallbackStorageForTests();
    dbName = `${LEGACY_NAME}-${crypto.randomUUID()}`;
  });

  afterEach(async () => {
    if (db) await db.close();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it('exports DB_VERSION 3', () => {
    expect(DB_VERSION).toBe(3);
  });

  it('migrates encrypted v2 profile rows into default profile entries with safety copy', async () => {
    const key = (await getActiveVaultKey())!;
    await seedLegacyV2Database(dbName, key);

    db = new VaultDatabase(dbName);
    const state = await db.ensureSchemaMigrated();
    expect(state.stage).toBe('complete');
    expect(state.safetyCopyCount).toBeGreaterThanOrEqual(1);
    expect(state.migratedEntryCount).toBeGreaterThanOrEqual(1);
    expect(state.defaultProfileId).toBeTruthy();

    const profiles = await db.listProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]!.isDefault).toBe(true);
    expect(profiles[0]!.name).toBe('Personal');

    const fields = await db.getAllProfileFields(key);
    expect(fields).toHaveLength(1);
    expect(fields[0]!.fieldKey).toBe('email');
    expect(fields[0]!.profileId).toBe(profiles[0]!.id);
    expect(fields[0]!.values[0]!.value).toBe('migrate@example.com');

    // Legacy flat store cleared after migration
    const rawDb = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(dbName, DB_VERSION);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (rawDb.objectStoreNames.contains('profile')) {
      const tx = rawDb.transaction('profile', 'readonly');
      const leftover = await new Promise<unknown[]>((resolve, reject) => {
        const r = tx.objectStore('profile').getAll();
        r.onsuccess = () => resolve(r.result as unknown[]);
        r.onerror = () => reject(r.error);
      });
      expect(leftover).toHaveLength(0);
    }
    rawDb.close();
  });

  it('is resumable: second ensureSchemaMigrated call stays complete and idempotent', async () => {
    const key = (await getActiveVaultKey())!;
    await seedLegacyV2Database(dbName, key);
    db = new VaultDatabase(dbName);

    const first = await db.ensureSchemaMigrated();
    expect(first.stage).toBe('complete');
    const second = await db.ensureSchemaMigrated();
    expect(second.stage).toBe('complete');

    const fields = await db.getAllProfileFields(key);
    expect(fields).toHaveLength(1);
  });

  it('supports multiple profiles and pending review queue without breaking silent learn compat', async () => {
    db = new VaultDatabase(`formundo-v3-fresh-${crypto.randomUUID()}`);
    const key = (await getActiveVaultKey())!;

    await db.upsertProfileValues(
      [
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'a@example.com',
        },
      ],
      key
    );

    const second = await db.createProfile('Work');
    await db.upsertProfileValues(
      [
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'work@company.com',
        },
      ],
      key,
      second.id
    );

    const personal = await db.getAllProfileFields(key);
    const work = await db.getAllProfileFields(key, second.id);
    expect(personal[0]!.values[0]!.value).toBe('a@example.com');
    expect(work[0]!.values[0]!.value).toBe('work@company.com');

    const queued = await db.queuePendingReviews(
      [
        {
          fieldKey: 'linkedin',
          category: 'links',
          isCustom: false,
          label: 'LinkedIn',
          tokens: ['linkedin'],
          value: 'linkedin.com/in/hashir/?utm_source=share',
        },
      ],
      key,
      'https://example.com/links'
    );
    expect(queued).toBe(1);

    const pending = await db.getPendingReviews(key);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.value).toContain('linkedin.com/in/hashir');

    const accepted = await db.acceptPendingReviews([pending[0]!.id], key);
    expect(accepted).toBe(1);
    const after = await db.getAllProfileFields(key);
    expect(after.some((f) => f.fieldKey === 'linkedin')).toBe(true);

    const migration = await db.getMigrationState();
    expect(migration?.stage).toBe('complete');
  });
});
