import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultDatabase } from '@/core/db';
import {
  RETENTION_PRESET_DAYS,
  computeDraftExpiresAt,
  formatExpiryCountdown,
  resolveRetentionDaysForOrigin,
} from '@/core/retention';
import {
  DEFAULT_VAULT_CONFIG,
  getActiveVaultKey,
  resetFallbackStorageForTests,
} from '@/core/storage';
import type { FieldFingerprint } from '@/core/types';

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function makeFp(origin: string, pathname: string, fieldKey: string): FieldFingerprint {
  return {
    fieldKey,
    canonicalUrl: `${origin}${pathname}`,
    origin,
    pathname,
    tagName: 'textarea',
    inputType: 'textarea',
    kind: 'textarea',
    label: 'Cover Letter',
    placeholder: '',
    name: fieldKey,
    autocomplete: '',
    id: fieldKey,
    inShadowDom: false,
    shadowHostTags: [],
    fieldIndex: 0,
  };
}

describe('Phase 5: Temporary drafts retention, per-site overrides, size limits, and eternal profile', () => {
  let db: VaultDatabase;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T12:00:00.000Z'));
    resetFallbackStorageForTests();
    db = new VaultDatabase(`formundo-retention-${Math.random().toString(36).slice(2)}`);
  });

  afterEach(async () => {
    await db.close();
    vi.useRealTimers();
  });

  it('defaults retention to 3 days and exposes 1, 2, 3, 7, 30 presets', () => {
    expect(DEFAULT_VAULT_CONFIG.retentionDays).toBe(3);
    expect([...RETENTION_PRESET_DAYS]).toEqual([1, 2, 3, 7, 30]);
    expect(DEFAULT_VAULT_CONFIG.siteRetentionDays).toEqual({});
    expect(DEFAULT_VAULT_CONFIG.maxSnapshotChars).toBeGreaterThanOrEqual(50_000);
    expect(DEFAULT_VAULT_CONFIG.maxDraftStorageBytes).toBeGreaterThanOrEqual(5 * 1024 * 1024);
  });

  it('expires drafts strictly on clock schedule (default 3 days & custom) while Profile NEVER expires', async () => {
    const key = (await getActiveVaultKey())!;
    const t0 = Date.now();

    // Save a draft and a profile field at t0
    await db.saveSnapshot(
      {
        fingerprint: makeFp('https://jobs.example.com', '/apply', 'cover'),
        value: 'My detailed cover letter draft for Example Corp.',
        pageTitle: 'Example Apply',
        fullUrl: 'https://jobs.example.com/apply',
        reason: 'autosave',
        createdAt: t0,
      },
      key
    );

    await db.upsertProfileValues(
      [
        {
          fieldKey: 'linkedin',
          category: 'links',
          isCustom: false,
          label: 'LinkedIn',
          tokens: ['linkedin'],
          value: 'https://www.linkedin.com/in/alexrivera',
        },
      ],
      key
    );

    // Advance clock to 2 days 23 hours 59 minutes: draft must still exist
    vi.setSystemTime(t0 + 3 * MS_PER_DAY - 60_000);
    const prunedBefore = await db.pruneRetention({
      retentionDays: 3,
      siteRetentionDays: {},
      maxTotalSnapshots: 5000,
    });
    expect(prunedBefore).toBe(0);
    expect(await db.getRawRecords()).toHaveLength(1);

    // Advance clock to exactly 3 days + 1 second: draft MUST expire and be deleted
    vi.setSystemTime(t0 + 3 * MS_PER_DAY + 1_000);
    const prunedAtExpiry = await db.pruneRetention({
      retentionDays: 3,
      siteRetentionDays: {},
      maxTotalSnapshots: 5000,
    });
    expect(prunedAtExpiry).toBe(1);
    expect(await db.getRawRecords()).toHaveLength(0);

    // Advance clock by 10 YEARS: Profile MUST still be intact and readable!
    vi.setSystemTime(t0 + 3650 * MS_PER_DAY);
    await db.pruneRetention({
      retentionDays: 1,
      siteRetentionDays: {},
      maxTotalSnapshots: 5000,
    });
    const profileFields = await db.getAllProfileFields(key);
    expect(profileFields).toHaveLength(1);
    expect(profileFields[0]!.values[0]!.value).toBe('https://www.linkedin.com/in/alexrivera');
  });

  it('honors per-site retention overrides (shorter, longer, and subdomain inheritance)', async () => {
    const key = (await getActiveVaultKey())!;
    const t0 = Date.now();

    const config = {
      retentionDays: 3,
      siteRetentionDays: {
        'quick.example.com': 1,
        'longform.example.org': 14,
      },
      maxTotalSnapshots: 5000,
    };

    expect(resolveRetentionDaysForOrigin('https://quick.example.com', config)).toBe(1);
    expect(resolveRetentionDaysForOrigin('https://sub.longform.example.org', config)).toBe(14);
    expect(resolveRetentionDaysForOrigin('https://default.example.net', config)).toBe(3);

    await db.saveSnapshot(
      {
        fingerprint: makeFp('https://quick.example.com', '/f', 'q1'),
        value: 'Short-lived draft',
        pageTitle: 'Quick',
        fullUrl: 'https://quick.example.com/f',
        reason: 'autosave',
        createdAt: t0,
      },
      key
    );
    await db.saveSnapshot(
      {
        fingerprint: makeFp('https://default.example.net', '/f', 'd1'),
        value: 'Default 3-day draft',
        pageTitle: 'Default',
        fullUrl: 'https://default.example.net/f',
        reason: 'autosave',
        createdAt: t0,
      },
      key
    );
    await db.saveSnapshot(
      {
        fingerprint: makeFp('https://sub.longform.example.org', '/essay', 'l1'),
        value: 'Long-lived subdomain draft',
        pageTitle: 'Longform',
        fullUrl: 'https://sub.longform.example.org/essay',
        reason: 'autosave',
        createdAt: t0,
      },
      key
    );

    // At +1 day + 1s: quick.example.com expires, other two survive
    vi.setSystemTime(t0 + 1 * MS_PER_DAY + 1_000);
    expect(await db.pruneRetention(config)).toBe(1);
    expect((await db.getRawRecords()).map((r) => r.origin).sort()).toEqual([
      'https://default.example.net',
      'https://sub.longform.example.org',
    ]);

    // At +3 days + 1s: default.example.net expires, longform subdomain still survives
    vi.setSystemTime(t0 + 3 * MS_PER_DAY + 1_000);
    expect(await db.pruneRetention(config)).toBe(1);
    expect((await db.getRawRecords()).map((r) => r.origin)).toEqual([
      'https://sub.longform.example.org',
    ]);

    // At +14 days + 1s: longform subdomain finally expires
    vi.setSystemTime(t0 + 14 * MS_PER_DAY + 1_000);
    expect(await db.pruneRetention(config)).toBe(1);
    expect(await db.getRawRecords()).toHaveLength(0);
  });

  it('enforces sensible size limits (per-field char cap and total draft byte cap) without touching Profile', async () => {
    const key = (await getActiveVaultKey())!;
    const t0 = Date.now();

    // Save a profile item that must remain untouched
    await db.upsertProfileValues(
      [
        {
          fieldKey: 'github',
          category: 'links',
          isCustom: false,
          label: 'GitHub',
          tokens: ['github'],
          value: 'https://github.com/alexrivera',
        },
      ],
      key
    );

    // 1. Per-field char cap truncates oversized value safely
    const huge = 'x'.repeat(25_000);
    const capped = await db.saveSnapshot(
      {
        fingerprint: makeFp('https://docs.example.com', '/huge', 'hugeField'),
        value: huge,
        pageTitle: 'Huge Form',
        fullUrl: 'https://docs.example.com/huge',
        reason: 'autosave',
        createdAt: t0,
      },
      key,
      { maxSnapshotsPerField: 40, maxSnapshotChars: 10_000 }
    );
    expect(capped.charCount).toBe(10_000);
    expect(capped.payload.value.length).toBe(10_000);

    // 2. Save two more drafts later, then prune under a tight byte cap -> oldest drafts drop first
    await db.saveSnapshot(
      {
        fingerprint: makeFp('https://docs.example.com', '/mid', 'midField'),
        value: 'y'.repeat(4_000),
        pageTitle: 'Mid Form',
        fullUrl: 'https://docs.example.com/mid',
        reason: 'autosave',
        createdAt: t0 + 5_000,
      },
      key,
      { maxSnapshotsPerField: 40, maxSnapshotChars: 10_000 }
    );
    await db.saveSnapshot(
      {
        fingerprint: makeFp('https://docs.example.com', '/newest', 'newField'),
        value: 'z'.repeat(4_000),
        pageTitle: 'Newest Form',
        fullUrl: 'https://docs.example.com/newest',
        reason: 'autosave',
        createdAt: t0 + 10_000,
      },
      key,
      { maxSnapshotsPerField: 40, maxSnapshotChars: 10_000 }
    );

    // Tight byte cap allows only the newest draft (~8-12 KB encrypted), dropping the two older ones
    const prunedForSize = await db.pruneRetention({
      retentionDays: 30,
      siteRetentionDays: {},
      maxTotalSnapshots: 5000,
      maxDraftStorageBytes: 15_000,
    });
    expect(prunedForSize).toBeGreaterThanOrEqual(1);

    const remaining = await db.getRawRecords();
    expect(remaining.length).toBeGreaterThanOrEqual(1);
    expect(remaining[0]!.fieldKey).toBe('newField');

    // Profile is completely untouched
    const profileFields = await db.getAllProfileFields(key);
    expect(profileFields).toHaveLength(1);
    expect(profileFields[0]!.values[0]!.value).toBe('https://github.com/alexrivera');
  });

  it('computes and formats human-readable draft expiry countdowns', () => {
    const t0 = Date.now();
    const config = { retentionDays: 3, siteRetentionDays: { 'special.dev': 10 } };

    const expiresDefault = computeDraftExpiresAt(t0, 'https://normal.dev', config);
    expect(expiresDefault).toBe(t0 + 3 * MS_PER_DAY);
    expect(formatExpiryCountdown(expiresDefault, t0)).toBe('Expires in 3 days');

    const expiresSite = computeDraftExpiresAt(t0, 'https://special.dev', config);
    expect(expiresSite).toBe(t0 + 10 * MS_PER_DAY);
    expect(formatExpiryCountdown(expiresSite, t0)).toBe('Expires in 10 days');

    expect(formatExpiryCountdown(t0 + 6 * MS_PER_HOUR, t0)).toBe('Expires in 6 hours');
    expect(formatExpiryCountdown(t0 + 20 * 60_000, t0)).toBe('Expires in <1 hour');
  });
});
