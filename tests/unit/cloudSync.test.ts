import { describe, expect, it, vi } from 'vitest';
import {
  decryptCloudVault,
  encryptCloudVault,
  mergeCloudVaults,
  parseCloudEnvelopeJson,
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
});
