import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import {
  decryptCloudVault,
  encryptCloudVault,
  generateRecoveryKey,
  isRecoveryKeyFormat,
  mergeCloudVaults,
  parseCloudEnvelopeJson,
  unwrapSyncKeyWithRecoveryKey,
  wrapSyncKeyWithRecoveryKey,
} from '@/core/cloudCrypto';
import {
  CloudAuthError,
  DropboxAppFolderAdapter,
  GoogleDriveAppDataAdapter,
  WebDavAdapter,
} from '@/core/cloudProviders';
import type { CloudVaultPlaintextV1 } from '@/core/cloudSyncTypes';
import { deriveKeyFromPassphrase, generateSaltBase64 } from '@/core/crypto';

function makeSampleVault(overrides: Partial<CloudVaultPlaintextV1> = {}): CloudVaultPlaintextV1 {
  return {
    exportedAt: 1_700_000_000_000,
    activeProfileId: 'prof-default-cloud',
    profiles: [
      {
        id: 'prof-default-cloud',
        name: 'Personal',
        isDefault: true,
        createdAt: 1000,
        updatedAt: 2000,
        anchorEmail: 'jordan@acmelabs.io',
        anchorName: 'Jordan Taylor',
      },
      {
        id: 'prof-work',
        name: 'Work',
        isDefault: false,
        createdAt: 1500,
        updatedAt: 2500,
      },
    ],
    profileEntries: [
      {
        profileId: 'prof-default-cloud',
        fieldKey: 'email',
        category: 'contact',
        isCustom: false,
        updatedAt: 2000,
        payload: {
          label: 'Email',
          tokens: ['email'],
          values: [{ value: 'jordan@acmelabs.io', updatedAt: 2000, useCount: 3 }],
        },
      },
    ],
    snapshots: [
      {
        id: 'snap-1',
        fieldKey: 'field-message',
        canonicalUrl: 'https://supabase.com/contact/sales',
        origin: 'https://supabase.com',
        kind: 'textarea',
        reason: 'autosave',
        charCount: 42,
        wordCount: 7,
        contentHash: 'hash-abc',
        createdAt: 2100,
        fingerprintMeta: {
          tagName: 'textarea',
          inputType: '',
          inShadowDom: false,
          shadowHostTags: [],
          fieldIndex: 0,
          autocomplete: '',
        },
        payload: {
          value: 'Migrating 12 Postgres clusters to Supabase',
          label: 'Message',
          placeholder: '',
          name: 'message',
          pageTitle: 'Contact Sales',
          fullUrl: 'https://supabase.com/contact/sales',
        },
      },
    ],
    config: {
      retentionDays: 30,
      maxSnapshotsPerField: 40,
      exclusions: {
        blockedDomains: ['bank.example.com'],
        pausedDomains: [],
        customFieldPatterns: [],
        excludeSearchInputs: true,
      },
    },
    ...overrides,
  };
}

describe('cloudCrypto (E2EE + gzip + conflict-free merge)', () => {
  it('encrypts with AES-256-GCM + PBKDF2, hides all plaintext, and decrypts cleanly', async () => {
    const salt = generateSaltBase64();
    const key = await deriveKeyFromPassphrase('super-secret-sync-passphrase', salt, 10_000);
    const plain = makeSampleVault();

    const envelope = await encryptCloudVault(plain, key, salt, 'device-1', 10_000);
    const rawJson = JSON.stringify(envelope);

    // Zero plaintext leakage in cloud blob
    expect(rawJson).not.toContain('jordan@acmelabs.io');
    expect(rawJson).not.toContain('Migrating 12 Postgres');
    expect(rawJson).not.toContain('supabase.com');

    const parsed = parseCloudEnvelopeJson(rawJson);
    const decrypted = await decryptCloudVault(parsed, key);
    expect(decrypted).toEqual(plain);
  });

  it('rejects wrong sync passphrase and tampered ciphertext', async () => {
    const salt = generateSaltBase64();
    const rightKey = await deriveKeyFromPassphrase('correct-passphrase-123', salt, 10_000);
    const wrongKey = await deriveKeyFromPassphrase('wrong-passphrase-999', salt, 10_000);
    const envelope = await encryptCloudVault(makeSampleVault(), rightKey, salt, 'dev-1', 10_000);

    await expect(decryptCloudVault(envelope, wrongKey)).rejects.toThrow(/Incorrect sync passphrase/i);

    const tampered = { ...envelope, ciphertext: `AAAA${envelope.ciphertext.slice(4)}` };
    await expect(decryptCloudVault(tampered, rightKey)).rejects.toThrow();
  });

  it('unifies fresh-browser empty default Personal profile with cloud Personal without duplicates', () => {
    const cloud = makeSampleVault();
    const freshLocal: CloudVaultPlaintextV1 = {
      exportedAt: 1_700_000_005_000,
      activeProfileId: 'fresh-browser-random-uuid',
      profiles: [
        {
          id: 'fresh-browser-random-uuid',
          name: 'Personal',
          isDefault: true,
          createdAt: 3000,
          updatedAt: 3000,
        },
      ],
      profileEntries: [],
      snapshots: [],
      config: {
        retentionDays: 30,
        maxSnapshotsPerField: 40,
        exclusions: {
          blockedDomains: ['internal.local'],
          pausedDomains: [],
          customFieldPatterns: [],
          excludeSearchInputs: true,
        },
      },
    };

    const merged = mergeCloudVaults(freshLocal, cloud);

    // Exactly 2 profiles (Personal + Work), NO duplicate Personal!
    expect(merged.profiles).toHaveLength(2);
    expect(merged.profiles.filter((p) => p.isDefault)).toHaveLength(1);
    expect(merged.profiles[0]?.id).toBe('prof-default-cloud');
    expect(merged.profileEntries).toHaveLength(1);
    expect(merged.profileEntries[0]?.profileId).toBe('prof-default-cloud');
    expect(merged.snapshots).toHaveLength(1);
    expect(merged.config.exclusions.blockedDomains).toEqual(
      expect.arrayContaining(['bank.example.com', 'internal.local'])
    );
  });
});

describe('cloudProviders adapters', () => {
  it('WebDavAdapter handles 404 empty remote, PUT upload, GET download, and 401 auth error', async () => {
    let storedBody: string | null = null;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        storedBody = String(init.body ?? '');
        return new Response('', { status: 201 });
      }
      if (!storedBody) return new Response('Not Found', { status: 404 });
      return new Response(storedBody, { status: 200 });
    });

    const adapter = new WebDavAdapter(
      {
        provider: 'webdav',
        folderUrl: 'https://cloud.example.com/dav/FormUndo/',
        username: 'jordan',
        password: 'app-password',
        accountLabel: 'jordan @ cloud.example.com',
      },
      mockFetch as unknown as typeof fetch
    );

    expect(await adapter.download()).toBeNull();

    const salt = generateSaltBase64();
    const key = await deriveKeyFromPassphrase('passphrase-1234', salt, 10_000);
    const env = await encryptCloudVault(makeSampleVault(), key, salt, 'd1', 10_000);
    await adapter.upload(env);

    const downloaded = await adapter.download();
    expect(downloaded?.ciphertext).toBe(env.ciphertext);

    const authFailFetch = vi.fn(async () => new Response('Unauthorized', { status: 401 }));
    const badAdapter = new WebDavAdapter(
      {
        provider: 'webdav',
        folderUrl: 'https://cloud.example.com/dav/FormUndo',
        username: 'bad',
        password: 'bad',
        accountLabel: 'bad',
      },
      authFailFetch as unknown as typeof fetch
    );
    await expect(badAdapter.download()).rejects.toBeInstanceOf(CloudAuthError);
  });

  it('GoogleDriveAppDataAdapter queries appDataFolder, creates multipart file, and updates via PATCH', async () => {
    let savedJson: string | null = null;
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: savedJson ? [{ id: 'file-42' }] : [] }), {
          status: 200,
        });
      }
      if (u.includes('uploadType=multipart') && init?.method === 'POST') {
        const body = String(init.body ?? '');
        const match = body.match(/\{"app":"FormUndo"[\s\S]*\}/);
        savedJson = match ? match[0] : null;
        return new Response(JSON.stringify({ id: 'file-42' }), { status: 200 });
      }
      if (u.includes('uploadType=media') && init?.method === 'PATCH') {
        savedJson = String(init.body ?? '');
        return new Response(JSON.stringify({ id: 'file-42' }), { status: 200 });
      }
      if (u.includes('/files/file-42?alt=media')) {
        return new Response(savedJson ?? '', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const adapter = new GoogleDriveAppDataAdapter(
      {
        provider: 'google-drive',
        accessToken: 'tok-123',
        accountLabel: 'Google Drive',
      },
      mockFetch as unknown as typeof fetch
    );

    expect(await adapter.download()).toBeNull();
    const salt = generateSaltBase64();
    const key = await deriveKeyFromPassphrase('passphrase-1234', salt, 10_000);
    const env = await encryptCloudVault(makeSampleVault(), key, salt, 'd1', 10_000);

    await adapter.upload(env);
    const loaded = await adapter.download();
    expect(loaded?.iv).toBe(env.iv);

    // Second upload updates existing file via PATCH
    const env2 = await encryptCloudVault(makeSampleVault({ exportedAt: 9999 }), key, salt, 'd1', 10_000);
    await adapter.upload(env2);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/files/file-42?uploadType=media'),
      expect.objectContaining({ method: 'PATCH' })
    );
  });

  it('DropboxAppFolderAdapter treats 409 path/not_found as empty remote and round-trips upload/download', async () => {
    let saved: string | null = null;
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/files/download')) {
        if (!saved) {
          return new Response(JSON.stringify({ error_summary: 'path/not_found/...' }), {
            status: 409,
          });
        }
        return new Response(saved, { status: 200 });
      }
      if (u.endsWith('/files/upload')) {
        saved = String(init?.body ?? '');
        return new Response(JSON.stringify({ name: 'formundo-vault.enc.json' }), { status: 200 });
      }
      return new Response('', { status: 404 });
    });

    const adapter = new DropboxAppFolderAdapter(
      {
        provider: 'dropbox',
        accessToken: 'dbx-tok',
        accountLabel: 'Dropbox',
      },
      mockFetch as unknown as typeof fetch
    );

    expect(await adapter.download()).toBeNull();
    const salt = generateSaltBase64();
    const key = await deriveKeyFromPassphrase('passphrase-1234', salt, 10_000);
    const env = await encryptCloudVault(makeSampleVault(), key, salt, 'd1', 10_000);
    await adapter.upload(env);

    const downloaded = await adapter.download();
    expect(downloaded?.ciphertext).toBe(env.ciphertext);
  });

  it('connectCloudAccount auto-completes 1-click Google Drive sync with ready=true and restores in 1 click on reinstall', async () => {
    const { VaultDatabase } = await import('@/core/db');
    const { connectCloudAccount, clearStoredCloudState } = await import('@/core/cloudSyncManager');
    const { resetFallbackStorageForTests } = await import('@/core/storage');
    await resetFallbackStorageForTests();

    let savedJson: string | null = null;
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: savedJson ? [{ id: 'f-1' }] : [] }), { status: 200 });
      }
      if (u.includes('uploadType=multipart') && init?.method === 'POST') {
        const body = String(init.body ?? '');
        const match = body.match(/\{"app":"FormUndo"[\s\S]*\}/);
        savedJson = match ? match[0] : null;
        return new Response(JSON.stringify({ id: 'f-1' }), { status: 200 });
      }
      if (u.includes('uploadType=media') && init?.method === 'PATCH') {
        savedJson = String(init.body ?? '');
        return new Response(JSON.stringify({ id: 'f-1' }), { status: 200 });
      }
      if (u.includes('/files/f-1?alt=media')) {
        return new Response(savedJson ?? '', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const store = new Map<string, unknown>();
    const origChrome = (globalThis as unknown as { chrome?: unknown }).chrome;
    (globalThis as unknown as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          async get(keys: string | string[]) {
            const list = Array.isArray(keys) ? keys : [keys];
            const out: Record<string, unknown> = {};
            for (const k of list) if (store.has(k)) out[k] = store.get(k);
            return out;
          },
          async set(items: Record<string, unknown>) {
            for (const [k, v] of Object.entries(items)) store.set(k, v);
          },
          async remove(keys: string | string[]) {
            const list = Array.isArray(keys) ? keys : [keys];
            for (const k of list) store.delete(k);
          },
        },
      },
    };

    const db1 = new VaultDatabase(`formundo-1click-a-${crypto.randomUUID()}`);
    const db2 = new VaultDatabase(`formundo-1click-b-${crypto.randomUUID()}`);
    try {
      // Browser #1: 1-click connect with no remote backup -> immediately ready=true & uploaded!
      const res1 = await connectCloudAccount(
        { provider: 'google-drive', accessToken: 'tok-a', accountLabel: 'Google Drive' },
        db1
      );
      expect(res1.status.connected).toBe(true);
      expect(res1.status.ready).toBe(true);
      expect(res1.status.keyMode).toBe('account');
      expect(res1.status.pendingRemote).toBeNull();
      expect(savedJson).toBeTruthy();

      // Browser #2 (reinstall): clear local cloud state and 1-click connect -> immediately ready=true & restored!
      await clearStoredCloudState();
      const res2 = await connectCloudAccount(
        { provider: 'google-drive', accessToken: 'tok-b', accountLabel: 'Google Drive' },
        db2
      );
      expect(res2.status.connected).toBe(true);
      expect(res2.status.ready).toBe(true);
      expect(res2.status.keyMode).toBe('account');
      expect(res2.remoteFound).toBe(true);
      expect(res2.status.pendingRemote).toBeNull();
    } finally {
      globalThis.fetch = origFetch;
      (globalThis as unknown as { chrome?: unknown }).chrome = origChrome;
      await db1.close();
      await db2.close();
    }
  });

  it('GoogleDriveAppDataAdapter silently renews expired token on 401 and retries cleanly', async () => {
    let calls = 0;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
      if (auth === 'Bearer expired-tok') {
        return new Response('Unauthorized', { status: 401 });
      }
      if (auth === 'Bearer fresh-tok') {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      return new Response('Forbidden', { status: 403 });
    });

    const onTokenExpired = vi.fn(async () => ({
      accessToken: 'fresh-tok',
      expiresAt: Date.now() + 3600_000,
    }));

    const adapter = new GoogleDriveAppDataAdapter(
      {
        provider: 'google-drive',
        accessToken: 'expired-tok',
        accountLabel: 'Google Drive',
      },
      mockFetch as unknown as typeof fetch,
      onTokenExpired
    );

    const res = await adapter.download();
    expect(res).toBeNull();
    expect(onTokenExpired).toHaveBeenCalledTimes(1);
    expect(calls).toBe(2);
    expect(adapter.getUpdatedConnection()).toMatchObject({ accessToken: 'fresh-tok' });
  });
});

describe('Phase 6: Recovery key and deletion-safe two-device merge', () => {
  it('wraps and unwraps the E2EE sync key via a Recovery Key when passphrase is forgotten', async () => {
    const salt = generateSaltBase64();
    const syncKey = await deriveKeyFromPassphrase('original-passphrase-2026', salt, 10_000);
    const recoveryKey = generateRecoveryKey();
    expect(isRecoveryKeyFormat(recoveryKey)).toBe(true);
    expect(isRecoveryKeyFormat('ordinary-passphrase')).toBe(false);

    const wrapped = await wrapSyncKeyWithRecoveryKey(syncKey, recoveryKey);
    const envelope = await encryptCloudVault(
      makeSampleVault(),
      syncKey,
      salt,
      'dev-1',
      10_000,
      wrapped
    );

    // Wrong recovery key must fail
    await expect(
      unwrapSyncKeyWithRecoveryKey(envelope.recoveryWrappedKey!, generateRecoveryKey())
    ).rejects.toThrow(/recovery key/i);

    // Correct recovery key restores the exact vault without the passphrase!
    const recoveredKey = await unwrapSyncKeyWithRecoveryKey(
      envelope.recoveryWrappedKey!,
      recoveryKey
    );
    const restored = await decryptCloudVault(envelope, recoveredKey);
    expect(restored.profileEntries[0]?.payload.values[0]?.value).toBe('jordan@acmelabs.io');
  });

  it('merges two devices with tombstones so deletions never resurrect, while newer re-adds win', () => {
    const deviceB = makeSampleVault({ exportedAt: 5_000 });
    const deviceA = makeSampleVault({
      exportedAt: 6_000,
      profiles: [deviceB.profiles[0]!], // deleted prof-work at t=5500
      profileEntries: [], // deleted email at t=5500
      snapshots: [], // deleted snap-1 at t=5500
      config: {
        ...deviceB.config,
        exclusions: {
          ...deviceB.config.exclusions,
          blockedDomains: [], // unblocked bank.example.com at t=5500
        },
      },
      deletions: {
        profiles: { 'prof-work': 5_500 },
        profileEntries: { 'prof-default-cloud::email': 5_500 },
        snapshots: { 'https://supabase.com/contact/sales::field-message::hash-abc': 5_500 },
        urls: {},
        blockedDomains: { 'bank.example.com': 5_500 },
        pausedDomains: {},
      },
    });

    const merged = mergeCloudVaults(deviceA, deviceB);
    // Deleted profile, profile field, snapshot, and blocked domain MUST stay deleted!
    expect(merged.profiles.map((p) => p.id)).toEqual(['prof-default-cloud']);
    expect(merged.profileEntries).toHaveLength(0);
    expect(merged.snapshots).toHaveLength(0);
    expect(merged.config.exclusions.blockedDomains).toEqual([]);

    // Now Device B re-adds email at t=7000 (> tombstone 5500) -> MUST survive!
    const deviceBReadded = makeSampleVault({
      exportedAt: 7_000,
      profileEntries: [
        {
          ...deviceB.profileEntries[0]!,
          updatedAt: 7_000,
        },
      ],
    });
    const mergedAfterReadd = mergeCloudVaults(merged, deviceBReadded);
    expect(mergedAfterReadd.profileEntries).toHaveLength(1);
    expect(mergedAfterReadd.profileEntries[0]?.fieldKey).toBe('email');
  });

  it('preserves allowedDomains across cloud sync merges and honors allowedDomains deletion tombstones', () => {
    const local = makeSampleVault({
      exportedAt: 5_000,
      config: {
        ...makeSampleVault().config,
        exclusions: {
          ...makeSampleVault().config.exclusions,
          allowedDomains: ['jobs.company.com', 'portal.example.org'],
        },
      },
    });
    const remote = makeSampleVault({
      exportedAt: 6_000,
      config: {
        ...makeSampleVault().config,
        exclusions: {
          ...makeSampleVault().config.exclusions,
          allowedDomains: ['careers.acme.io', 'portal.example.org'],
        },
      },
      deletions: {
        profiles: {},
        profileEntries: {},
        snapshots: {},
        urls: {},
        blockedDomains: {},
        pausedDomains: {},
        allowedDomains: { 'portal.example.org': 5_800 },
      },
    });

    const merged = mergeCloudVaults(local, remote);
    expect(merged.config.exclusions.allowedDomains).toEqual(['jobs.company.com', 'careers.acme.io']);
  });
});
