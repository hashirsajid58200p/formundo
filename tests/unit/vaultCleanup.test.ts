import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyTombstones, mergeCloudVaults } from '@/core/cloudCrypto';
import type { CloudVaultPlaintextV1 } from '@/core/cloudSyncTypes';
import { VaultDatabase } from '@/core/db';
import { getActiveVaultKey, resetFallbackStorageForTests } from '@/core/storage';
import type { FieldFingerprint } from '@/core/types';
import {
  isCodeLikeOrPollutedDraftValue,
  isPollutedDraftRecord,
  runSmartCaptureUpgradeCleanup,
} from '@/core/vaultCleanup';

function makeFp(overrides: Partial<FieldFingerprint> = {}): FieldFingerprint {
  return {
    fieldKey: 'fp-1',
    canonicalUrl: 'https://job-boards.greenhouse.io/acme/jobs/123',
    origin: 'https://job-boards.greenhouse.io',
    pathname: '/acme/jobs/123',
    tagName: 'textarea',
    inputType: 'textarea',
    kind: 'textarea',
    label: 'Why do you want to work here?',
    placeholder: '',
    name: 'why_here',
    autocomplete: '',
    id: 'why_here',
    inShadowDom: false,
    shadowHostTags: [],
    fieldIndex: 0,
    ...overrides,
  };
}

describe('Phase E: Upgrade Cleanup of Polluted Vault & Sync Immunity', () => {
  let db: VaultDatabase;

  beforeEach(async () => {
    resetFallbackStorageForTests();
    db = new VaultDatabase(`formundo-phase-e-${Date.now()}-${Math.random()}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('detects excluded-surface drafts and code-like values accurately while keeping real long answers', () => {
    expect(isCodeLikeOrPollutedDraftValue('482913')).toBe(true);
    expect(isCodeLikeOrPollutedDraftValue('402-819')).toBe(true);
    expect(isCodeLikeOrPollutedDraftValue('WELCOME20')).toBe(true);
    expect(isCodeLikeOrPollutedDraftValue('35202-0000000-1')).toBe(true);
    expect(
      isCodeLikeOrPollutedDraftValue('export function sum(a: number, b: number) { return a + b; }')
    ).toBe(true);
    expect(
      isCodeLikeOrPollutedDraftValue(
        'I have spent five years building reliable browser extensions and distributed TypeScript systems.'
      )
    ).toBe(false);

    expect(
      isPollutedDraftRecord({
        canonicalUrl: 'https://chatgpt.com/c/thread-1',
        kind: 'contenteditable',
        value: 'Explain how Manifest V3 service workers handle alarms in Chromium.',
        label: 'Message ChatGPT',
        name: 'prompt',
      })
    ).toBe(true);

    expect(
      isPollutedDraftRecord({
        canonicalUrl: 'https://www.google.com/search',
        kind: 'textarea',
        value: 'best quiet mechanical keyboards under 100 dollars',
        label: 'Search',
        name: 'q',
      })
    ).toBe(true);

    expect(
      isPollutedDraftRecord({
        canonicalUrl: 'https://job-boards.greenhouse.io/acme/jobs/123',
        kind: 'textarea',
        value:
          'I have spent five years building reliable browser extensions and distributed TypeScript systems.',
        label: 'Why do you want to work here?',
        name: 'why_here',
      })
    ).toBe(false);
  });

  it('cleans a polluted vault on upgrade, flags old custom entries & saved names for review, and sync never resurrects deleted junk', async () => {
    const key = (await getActiveVaultKey())!;
    const t0 = Date.now() - 10_000;

    // 1. Seed a heavily polluted pre-Smart-Capture vault
    // Good draft (MUST survive!)
    await db.saveSnapshot(
      {
        fingerprint: makeFp({ fieldKey: 'fp-good-cover' }),
        value:
          'I have built local-first browser extensions and fast TypeScript applications for distributed teams.',
        pageTitle: 'Senior Engineer — Acme',
        fullUrl: 'https://job-boards.greenhouse.io/acme/jobs/123',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 50 }
    );

    // Polluted draft 1: AI chat (ChatGPT)
    await db.saveSnapshot(
      {
        fingerprint: makeFp({
          fieldKey: 'fp-chatgpt',
          canonicalUrl: 'https://chatgpt.com/c/old-chat',
          origin: 'https://chatgpt.com',
          pathname: '/c/old-chat',
          kind: 'contenteditable',
          tagName: 'div',
          label: 'Message ChatGPT',
          name: 'prompt-textarea',
        }),
        value: 'Write a quick summary of TypeScript discriminated unions with three examples.',
        pageTitle: 'ChatGPT',
        fullUrl: 'https://chatgpt.com/c/old-chat',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 50 }
    );

    // Polluted draft 2: Google search
    await db.saveSnapshot(
      {
        fingerprint: makeFp({
          fieldKey: 'fp-search',
          canonicalUrl: 'https://www.google.com/search',
          origin: 'https://www.google.com',
          pathname: '/search',
          label: 'Search',
          name: 'q',
        }),
        value: 'how to format iso date strings without timezone bugs in javascript',
        pageTitle: 'Google',
        fullUrl: 'https://www.google.com/search?q=test',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 50 }
    );

    // Polluted draft 3: OTP code on normal domain
    await db.saveSnapshot(
      {
        fingerprint: makeFp({
          fieldKey: 'fp-otp',
          canonicalUrl: 'https://app.example.com/verify',
          origin: 'https://app.example.com',
          pathname: '/verify',
          kind: 'input',
          tagName: 'input',
          inputType: 'text',
          label: 'Enter verification code',
          name: 'verify_code',
        }),
        value: '482913',
        pageTitle: 'Verify Account',
        fullUrl: 'https://app.example.com/verify',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 50 }
    );

    // Polluted draft 4: Code snippet in textarea on normal domain
    await db.saveSnapshot(
      {
        fingerprint: makeFp({
          fieldKey: 'fp-code',
          canonicalUrl: 'https://notes.example.com/scratch',
          origin: 'https://notes.example.com',
          pathname: '/scratch',
          label: 'Scratchpad',
          name: 'editor',
        }),
        value: 'export function computeHash(input: string): string { return input.trim(); }',
        pageTitle: 'Scratchpad',
        fullUrl: 'https://notes.example.com/scratch',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 50 }
    );

    // Polluted draft 5: CNIC on university portal
    await db.saveSnapshot(
      {
        fingerprint: makeFp({
          fieldKey: 'fp-cnic',
          canonicalUrl: 'https://admissions.nust.edu.pk/apply',
          origin: 'https://admissions.nust.edu.pk',
          pathname: '/apply',
          kind: 'input',
          tagName: 'input',
          inputType: 'text',
          label: 'CNIC Number',
          name: 'cnic',
        }),
        value: '35202-0000000-1',
        pageTitle: 'NUST Admissions',
        fullUrl: 'https://admissions.nust.edu.pk/apply',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 50 }
    );

    // Seed polluted + legitimate profile entries
    await db.upsertProfileValues(
      [
        {
          fieldKey: 'fullName',
          category: 'identity',
          isCustom: false,
          label: 'Full Name',
          tokens: ['full', 'name'],
          value: 'Muhammad Raza',
        },
        {
          fieldKey: 'email',
          category: 'contact',
          isCustom: false,
          label: 'Email',
          tokens: ['email'],
          value: 'hamza.raza@example.com',
        },
        {
          fieldKey: 'custom:cnic_number',
          category: 'custom',
          isCustom: true,
          label: 'CNIC Number',
          tokens: ['cnic', 'number'],
          value: '35202-0000000-1',
        },
        {
          fieldKey: 'custom:coupon_code',
          category: 'custom',
          isCustom: true,
          label: 'Coupon Code',
          tokens: ['coupon', 'code'],
          value: 'WELCOME20',
        },
        {
          fieldKey: 'custom:dribbble_url',
          category: 'custom',
          isCustom: true,
          label: 'Dribbble Profile',
          tokens: ['dribbble', 'url'],
          value: 'https://dribbble.com/hamza',
        },
      ],
      key
    );

    // Snapshot the polluted vault BEFORE cleanup to simulate an old Device B cloud backup!
    const staleRemotePlaintext = await db.exportPlaintextForSync(key);
    const staleRemoteVault: CloudVaultPlaintextV1 = {
      exportedAt: t0,
      ...staleRemotePlaintext,
      config: {
        retentionDays: 3,
        maxSnapshotsPerField: 40,
        exclusions: {
          blockedDomains: [],
          pausedDomains: [],
          allowedDomains: [],
          customFieldPatterns: [],
          excludeSearchInputs: true,
        },
      },
      deletions: emptyTombstones(),
    };

    // 2. Run Phase E upgrade cleanup
    const report = await runSmartCaptureUpgradeCleanup(db, key);

    expect(report.removedDrafts).toBe(5);
    expect(report.removedProfileEntries).toBe(2); // CNIC + Coupon auto-removed

    // Remaining drafts: ONLY the legitimate Greenhouse cover letter!
    const sessions = await db.listSessions(key);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.canonicalUrl).toBe('https://job-boards.greenhouse.io/acme/jobs/123');

    // Remaining profile: email + fullName + dribbble custom (CNIC & coupon GONE!)
    const remainingProfile = await db.getAllProfileFields(key);
    const keys = remainingProfile.map((f) => f.fieldKey);
    expect(keys).toContain('email');
    expect(keys).toContain('fullName');
    expect(keys).toContain('custom:dribbble_url');
    expect(keys).not.toContain('custom:cnic_number');
    expect(keys).not.toContain('custom:coupon_code');

    // Review items flagged: old custom entry (dribbble) + saved name (fullName)
    expect(report.reviewItems.some((item) => item.fieldKey === 'custom:dribbble_url')).toBe(true);
    expect(report.reviewItems.some((item) => item.fieldKey === 'fullName')).toBe(true);
    expect(report.reviewItems.some((item) => item.fieldKey === 'email')).toBe(false);

    // 3. Sync against the stale polluted remote cloud backup -> deleted junk MUST NOT come back!
    const cleanLocalPlaintext = await db.exportPlaintextForSync(key);
    const cleanLocalVault: CloudVaultPlaintextV1 = {
      exportedAt: Date.now(),
      ...cleanLocalPlaintext,
      config: staleRemoteVault.config,
      deletions: report.tombstones,
    };

    const merged = mergeCloudVaults(cleanLocalVault, staleRemoteVault, 5000);
    expect(merged.snapshots).toHaveLength(1);
    expect(merged.snapshots[0]!.canonicalUrl).toBe(
      'https://job-boards.greenhouse.io/acme/jobs/123'
    );
    const mergedProfileKeys = merged.profileEntries.map((e) => e.fieldKey);
    expect(mergedProfileKeys).not.toContain('custom:cnic_number');
    expect(mergedProfileKeys).not.toContain('custom:coupon_code');
    expect(mergedProfileKeys).toContain('email');
    expect(mergedProfileKeys).toContain('fullName');
  });
});
