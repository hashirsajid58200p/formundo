import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseVaultBackupJson, VaultBackupError } from '@/core/backup';
import { createPassphraseVerifier, encryptJson, generateVaultKey } from '@/core/crypto';
import { VaultDatabase } from '@/core/db';
import { getActiveVaultKey, resetFallbackStorageForTests } from '@/core/storage';
import type {
  EncryptedFieldRecord,
  EncryptedProfileEntryRecord,
  EncryptedProfileRecord,
  ProfileFieldPayload,
  ProfileRecord,
} from '@/core/types';

describe('parseVaultBackupJson', () => {
  it('rejects non-FormUndo JSON', () => {
    expect(() => parseVaultBackupJson('{"app":"Other","formatVersion":3}')).toThrow(
      VaultBackupError
    );
  });

  it('rejects unsupported formatVersion', () => {
    expect(() =>
      parseVaultBackupJson(JSON.stringify({ app: 'FormUndo', formatVersion: 1, records: [] }))
    ).toThrow(/formatVersion/);
  });

  it('normalizes v2 flat profileRecords into a default profile', async () => {
    const key = await generateVaultKey();
    const payload: ProfileFieldPayload = {
      label: 'Email',
      tokens: ['email'],
      values: [{ value: 'v2@example.com', updatedAt: 1, useCount: 1 }],
    };
    const encrypted = await encryptJson(payload, key);
    const flat: EncryptedProfileRecord = {
      fieldKey: 'email',
      category: 'contact',
      isCustom: false,
      updatedAt: 1,
      encrypted,
    };

    const parsed = parseVaultBackupJson(
      JSON.stringify({
        app: 'FormUndo',
        formatVersion: 2,
        exportedAt: new Date().toISOString(),
        encryptionMode: 'auto',
        recordCount: 0,
        config: { retentionDays: 14, exclusions: { blockedDomains: [] } },
        records: [],
        profileRecords: [flat],
      })
    );

    expect(parsed.formatVersion).toBe(2);
    expect(parsed.profiles).toHaveLength(1);
    expect(parsed.profiles[0]?.isDefault).toBe(true);
    expect(parsed.profileEntries).toHaveLength(1);
    expect(parsed.profileEntries[0]?.fieldKey).toBe('email');
    expect(parsed.profileEntries[0]?.profileId).toBe(parsed.activeProfileId);
    expect(parsed.pendingReviews).toEqual([]);
  });

  it('parses v3 multi-profile backups', async () => {
    const key = await generateVaultKey();
    const profile: ProfileRecord = {
      id: 'p1',
      name: 'Alex',
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    };
    const entryPayload: ProfileFieldPayload = {
      label: 'Email',
      tokens: ['email'],
      values: [{ value: 'alex@example.com', updatedAt: 1, useCount: 1 }],
    };
    const entry: EncryptedProfileEntryRecord = {
      id: 'e1',
      profileId: 'p1',
      fieldKey: 'email',
      category: 'contact',
      isCustom: false,
      updatedAt: 1,
      encrypted: await encryptJson(entryPayload, key),
    };

    const parsed = parseVaultBackupJson(
      JSON.stringify({
        app: 'FormUndo',
        formatVersion: 3,
        exportedAt: new Date().toISOString(),
        encryptionMode: 'auto',
        recordCount: 0,
        profileCount: 1,
        profileEntryCount: 1,
        pendingReviewCount: 0,
        config: { retentionDays: 30, exclusions: { blockedDomains: [] } },
        records: [],
        profiles: [profile],
        profileEntries: [entry],
        pendingReviews: [],
        profileRecords: [],
      })
    );

    expect(parsed.formatVersion).toBe(3);
    expect(parsed.profiles[0]?.name).toBe('Alex');
    expect(parsed.profileEntries[0]?.id).toBe('e1');
    expect(parsed.activeProfileId).toBe('p1');
  });

  it('requires verifier for passphrase backups', () => {
    expect(() =>
      parseVaultBackupJson(
        JSON.stringify({
          app: 'FormUndo',
          formatVersion: 3,
          encryptionMode: 'passphrase',
          salt: 'abc',
          iterations: 310000,
          records: [],
          profiles: [],
          profileEntries: [],
          pendingReviews: [],
          profileRecords: [],
        })
      )
    ).toThrow(/verifier/);
  });
});

describe('VaultDatabase.importBackupPayload', () => {
  let db: VaultDatabase;
  let dbName: string;

  beforeEach(async () => {
    await resetFallbackStorageForTests();
    dbName = `formundo-backup-${crypto.randomUUID()}`;
    db = new VaultDatabase(dbName);
  });

  afterEach(async () => {
    await db.close();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  });

  it('replaces snapshots and profile entries from a v3 payload', async () => {
    const key = await getActiveVaultKey();
    expect(key).toBeTruthy();

    // Seed something that should be wiped.
    await db.upsertProfileValues(
      [
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'old@example.com',
        },
      ],
      key!
    );

    const profile: ProfileRecord = {
      id: 'import-p1',
      name: 'Imported',
      isDefault: true,
      createdAt: 10,
      updatedAt: 10,
      anchorEmail: 'new@example.com',
    };
    const entryPayload: ProfileFieldPayload = {
      label: 'Email',
      tokens: ['email'],
      values: [{ value: 'new@example.com', updatedAt: 10, useCount: 3 }],
    };
    const entry: EncryptedProfileEntryRecord = {
      id: 'import-e1',
      profileId: 'import-p1',
      fieldKey: 'email',
      category: 'contact',
      isCustom: false,
      updatedAt: 10,
      encrypted: await encryptJson(entryPayload, key!),
    };
    const snapPayload = {
      label: 'Cover',
      placeholder: '',
      name: 'cover',
      value: 'hello draft',
      pageTitle: 'Job',
      fullUrl: 'https://jobs.example/apply',
    };
    const record: EncryptedFieldRecord = {
      id: 'snap-1',
      fieldKey: 'cover',
      canonicalUrl: 'https://jobs.example/apply',
      origin: 'https://jobs.example',
      kind: 'textarea',
      reason: 'autosave',
      charCount: 11,
      wordCount: 2,
      contentHash: 'abc',
      createdAt: 10,
      fingerprintMeta: {
        tagName: 'TEXTAREA',
        inputType: 'textarea',
        inShadowDom: false,
        shadowHostTags: [],
        fieldIndex: 0,
        autocomplete: '',
      },
      encrypted: await encryptJson(snapPayload, key!),
    };

    const counts = await db.importBackupPayload({
      formatVersion: 3,
      encryptionMode: 'auto',
      records: [record],
      profiles: [profile],
      profileEntries: [entry],
      pendingReviews: [],
      activeProfileId: 'import-p1',
    });

    expect(counts).toEqual({
      records: 1,
      profiles: 1,
      profileEntries: 1,
      pendingReviews: 0,
    });

    const profiles = await db.listProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.name).toBe('Imported');

    const fields = await db.getAllProfileFields(key!);
    expect(fields).toHaveLength(1);
    expect(fields[0]?.values[0]?.value).toBe('new@example.com');

    const drafts = await db.getFormSnapshot('https://jobs.example/apply', key!);
    expect(drafts?.fields.some((f) => f.payload.value === 'hello draft')).toBe(true);
  });

  it('round-trips passphrase verifier metadata through parse', async () => {
    const key = await generateVaultKey();
    const verifier = await createPassphraseVerifier(key);
    const parsed = parseVaultBackupJson(
      JSON.stringify({
        app: 'FormUndo',
        formatVersion: 3,
        encryptionMode: 'passphrase',
        salt: 'c2FsdA==',
        iterations: 310000,
        verifier,
        records: [],
        profiles: [
          {
            id: 'p1',
            name: 'Personal',
            isDefault: true,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        profileEntries: [],
        pendingReviews: [],
        profileRecords: [],
      })
    );
    expect(parsed.encryptionMode).toBe('passphrase');
    expect(parsed.verifier).toEqual(verifier);
  });
});
