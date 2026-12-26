import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VaultDatabase } from '@/core/db';
import {
  disablePassphraseLock,
  enablePassphraseLock,
  getActiveVaultKey,
  getVaultLockState,
  lockVault,
  resetFallbackStorageForTests,
  unlockVault,
} from '@/core/storage';
import type { FieldFingerprint } from '@/core/types';

function makeFingerprint(overrides: Partial<FieldFingerprint> = {}): FieldFingerprint {
  return {
    fieldKey: 'fp-cover-letter',
    canonicalUrl: 'https://jobs.example.com/apply/senior-eng',
    origin: 'https://jobs.example.com',
    pathname: '/apply/senior-eng',
    tagName: 'textarea',
    inputType: 'textarea',
    kind: 'textarea',
    label: 'Cover Letter',
    placeholder: 'Tell us why you want to join...',
    name: 'cover_letter',
    autocomplete: '',
    id: 'input-8821',
    inShadowDom: false,
    shadowHostTags: [],
    fieldIndex: 0,
    ...overrides,
  };
}

describe('VaultDatabase + encrypted storage lifecycle', () => {
  let db: VaultDatabase;

  beforeEach(async () => {
    await resetFallbackStorageForTests();
    db = new VaultDatabase(`formundo-test-${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('stores ciphertext at rest (never plaintext) and decrypts snapshots cleanly', async () => {
    const key = (await getActiveVaultKey())!;
    const secretText = 'Unique plaintext cover letter 991283 that must stay encrypted';

    await db.saveSnapshot(
      {
        fingerprint: makeFingerprint(),
        value: secretText,
        pageTitle: 'Senior Engineer — Apply',
        fullUrl: 'https://jobs.example.com/apply/senior-eng?ref=linkedin',
        reason: 'autosave',
      },
      key
    );

    const raw = await db.getRawRecords();
    expect(raw).toHaveLength(1);
    expect(JSON.stringify(raw[0])).not.toContain(secretText);
    expect(raw[0]!.encrypted.alg).toBe('AES-GCM');

    const form = await db.getFormSnapshot('https://jobs.example.com/apply/senior-eng', key);
    expect(form).not.toBeNull();
    expect(form!.fields).toHaveLength(1);
    expect(form!.fields[0]!.payload.value).toBe(secretText);
  });

  it('deduplicates identical consecutive saves but preserves pre-wipe snapshots', async () => {
    const key = (await getActiveVaultKey())!;
    const fp = makeFingerprint();

    await db.saveSnapshot(
      { fingerprint: fp, value: 'Draft v1', pageTitle: 'Apply', fullUrl: fp.canonicalUrl, reason: 'autosave', createdAt: 1000 },
      key
    );
    await db.saveSnapshot(
      { fingerprint: fp, value: 'Draft v1', pageTitle: 'Apply', fullUrl: fp.canonicalUrl, reason: 'autosave', createdAt: 2000 },
      key
    );
    expect(await db.getFieldHistory(fp.canonicalUrl, fp.fieldKey, key)).toHaveLength(1);

    await db.saveSnapshot(
      { fingerprint: fp, value: 'Draft v1', pageTitle: 'Apply', fullUrl: fp.canonicalUrl, reason: 'pre-wipe', createdAt: 3000 },
      key
    );
    expect(await db.getFieldHistory(fp.canonicalUrl, fp.fieldKey, key)).toHaveLength(2);
  });

  it('prunes old snapshots by retention days and maxTotalSnapshots', async () => {
    const key = (await getActiveVaultKey())!;
    const now = Date.now();
    const oldTime = now - 40 * 24 * 60 * 60 * 1000;

    await db.saveSnapshot(
      { fingerprint: makeFingerprint({ fieldKey: 'f1' }), value: 'Very old draft', pageTitle: 'Old', fullUrl: 'https://jobs.example.com/apply/senior-eng', reason: 'autosave', createdAt: oldTime },
      key
    );
    await db.saveSnapshot(
      { fingerprint: makeFingerprint({ fieldKey: 'f2' }), value: 'Fresh draft 1', pageTitle: 'New', fullUrl: 'https://jobs.example.com/apply/senior-eng', reason: 'autosave', createdAt: now - 1000 },
      key
    );
    await db.saveSnapshot(
      { fingerprint: makeFingerprint({ fieldKey: 'f3' }), value: 'Fresh draft 2', pageTitle: 'New', fullUrl: 'https://jobs.example.com/apply/senior-eng', reason: 'autosave', createdAt: now },
      key
    );

    const pruned = await db.pruneRetention({ retentionDays: 30, maxTotalSnapshots: 1 }, now);
    expect(pruned).toBe(2);
    const remaining = await db.getRawRecords();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.fieldKey).toBe('f3');
  });

  it('re-encrypts vault records cleanly across passphrase lock, unlock, and disable', async () => {
    const autoKey = (await getActiveVaultKey())!;
    await db.saveSnapshot(
      {
        fingerprint: makeFingerprint(),
        value: 'Highly sensitive job essay',
        pageTitle: 'Essay',
        fullUrl: 'https://jobs.example.com/apply/senior-eng',
        reason: 'autosave',
      },
      autoKey
    );

    // Enable passphrase lock (use smaller iterations in unit test for speed; crypto.test.ts tests 310k)
    await enablePassphraseLock('vault-pass-2026', db, 10_000);
    expect((await getVaultLockState()).mode).toBe('passphrase');
    expect((await getVaultLockState()).locked).toBe(false);

    // Lock vault -> active key becomes null
    await lockVault();
    expect((await getVaultLockState()).locked).toBe(true);
    expect(await getActiveVaultKey()).toBeNull();

    // Wrong passphrase rejected
    expect(await unlockVault('wrong-pass')).toBe(false);
    expect((await getVaultLockState()).locked).toBe(true);

    // Right passphrase unlocks & decrypts re-encrypted record
    expect(await unlockVault('vault-pass-2026')).toBe(true);
    const unlockedKey = (await getActiveVaultKey())!;
    const snaps = await db.getSnapshotsByUrl('https://jobs.example.com/apply/senior-eng', unlockedKey);
    expect(snaps[0]!.payload.value).toBe('Highly sensitive job essay');

    // Disable passphrase lock back to auto mode
    expect(await disablePassphraseLock('wrong-pass', db)).toBe(false);
    expect(await disablePassphraseLock('vault-pass-2026', db)).toBe(true);
    const backToAutoKey = (await getActiveVaultKey())!;
    const snapsAfter = await db.getSnapshotsByUrl('https://jobs.example.com/apply/senior-eng', backToAutoKey);
    expect(snapsAfter[0]!.payload.value).toBe('Highly sensitive job essay');
  });

  it('encrypts learned profile fields, ranks multi-value entries, and re-encrypts on lock toggle', async () => {
    const autoKey = (await getActiveVaultKey())!;
    await db.upsertProfileValues(
      [
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'personal@example.com',
        },
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'work@company.com',
        },
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'personal@example.com',
        },
      ],
      autoKey
    );

    // Ciphertext in IndexedDB never contains plaintext email
    const rawProfile = await db.getRawProfileRecords();
    expect(rawProfile).toHaveLength(1);
    expect(JSON.stringify(rawProfile[0])).not.toContain('personal@example.com');

    // personal@example.com used twice -> ranked #1 primary ahead of work@company.com
    const fields = await db.getAllProfileFields(autoKey);
    expect(fields).toHaveLength(1);
    expect(fields[0]!.values.map((v) => v.value)).toEqual([
      'personal@example.com',
      'work@company.com',
    ]);

    // Enable passphrase lock -> profile re-encrypts atomically alongside snapshots
    await enablePassphraseLock('profile-pass-2026', db, 10_000);
    const passKey = (await getActiveVaultKey())!;
    const afterLock = await db.getAllProfileFields(passKey);
    expect(afterLock[0]!.values[0]!.value).toBe('personal@example.com');

    await db.deleteProfileField('email');
    expect(await db.getAllProfileFields(passKey)).toHaveLength(0);
  });

  it('merges two people profiles cleanly and deleteEverything wipes all drafts, profiles, and pending reviews', async () => {
    const key = (await getActiveVaultKey())!;
    const p1 = await db.createProfile('Work');
    const p2 = await db.createProfile('Freelance');

    await db.upsertProfileValues(
      [
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'work@acmelabs.io',
        },
      ],
      key,
      p1.id
    );
    await db.upsertProfileValues(
      [
        {
          fieldKey: 'instagram',
          category: 'links',
          isCustom: false,
          label: 'Instagram',
          tokens: ['instagram'],
          value: 'https://www.instagram.com/jordandesign',
        },
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'freelance@acmelabs.io',
        },
      ],
      key,
      p2.id
    );

    const merged = await db.mergeProfiles(p2.id, p1.id, key);
    expect(merged.mergedFields).toBe(2);

    const remainingProfiles = await db.listProfiles();
    expect(remainingProfiles.some((p) => p.id === p2.id)).toBe(false);

    const p1Fields = await db.getAllProfileFields(key, p1.id);
    expect(p1Fields.find((f) => f.fieldKey === 'instagram')?.values[0]?.value).toBe(
      'https://www.instagram.com/jordandesign'
    );
    const emails = p1Fields.find((f) => f.fieldKey === 'email')?.values.map((v) => v.value) ?? [];
    expect(emails).toContain('work@acmelabs.io');
    expect(emails).toContain('freelance@acmelabs.io');

    await db.queuePendingReviews(
      [
        {
          fieldKey: 'facebook',
          category: 'links',
          isCustom: false,
          label: 'Facebook',
          tokens: ['facebook'],
          value: 'https://www.facebook.com/jordandesign',
        },
      ],
      key,
      'https://example.com/form',
      p1.id
    );

    await db.deleteEverything();
    const profilesAfter = await db.listProfiles();
    expect(profilesAfter).toHaveLength(1);
    expect(profilesAfter[0]!.name).toBe('Personal');
    expect(await db.getAllProfileFields(key)).toHaveLength(0);
    expect(await db.getPendingReviews(key, 'pending')).toHaveLength(0);
    expect((await db.getVaultStats()).totalSnapshots).toBe(0);
  });

  it('discards unanswered pending review items after 24 hours (Gate 7 TTL)', async () => {
    const key = (await getActiveVaultKey())!;
    await db.queuePendingReviews(
      [
        {
          fieldKey: 'linkedin',
          category: 'links',
          isCustom: false,
          label: 'LinkedIn',
          tokens: ['linkedin'],
          value: 'https://linkedin.com/in/maya',
        },
      ],
      key,
      'https://example.com/apply'
    );

    const now = Date.now();
    // Still waiting at 23 hours
    const at23h = await db.getPendingReviews(key, 'pending', now + 23 * 60 * 60 * 1000);
    expect(at23h).toHaveLength(1);

    // Automatically discarded after 24 hours + 1 second
    const at24h = await db.getPendingReviews(key, 'pending', now + 24 * 60 * 60 * 1000 + 1000);
    expect(at24h).toHaveLength(0);
  });
});
