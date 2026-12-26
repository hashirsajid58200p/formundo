import { emptyTombstones } from './cloudCrypto';
import type { CloudTombstones } from './cloudSyncTypes';
import type { VaultDatabase } from './db';
import { isSensitiveUrl, isSensitiveValue } from './sensitiveGuard';
import { matchDefaultOffSite } from './siteLists';
import type { FieldKind, ProfileFieldEntry } from './types';

export const SMART_CAPTURE_CLEANUP_VERSION = 1;
export const SMART_CAPTURE_CLEANUP_META_KEY = 'smart_capture_cleanup_v1';

export interface CleanupReviewItem {
  profileId: string;
  fieldKey: string;
  label: string;
  value: string;
  reason: 'legacy-custom' | 'saved-name';
}

export interface SmartCaptureCleanupReport {
  version: number;
  completedAt: number;
  removedDrafts: number;
  removedProfileEntries: number;
  reviewItems: CleanupReviewItem[];
  reviewDismissed: boolean;
}

export interface SmartCaptureCleanupRunResult extends SmartCaptureCleanupReport {
  skipped: boolean;
  tombstones: CloudTombstones;
}

const SHORT_NUMERIC_CODE_RE = /^(?:\d{1,8}|\d{3}[-\s]\d{3}|\d{4}[-\s]\d{4})$/;
const COUPON_OR_PROMO_CODE_RE = /^(?=.*\d)(?=.*[A-Z])[A-Z0-9_-]{4,18}$/;
const SOURCE_CODE_SNIPPET_RE =
  /(?:\bexport\s+(?:default\s+)?(?:function|const|class|interface|type)\b|\bfunction\s+\w+\s*\(|\bconst\s+\w+\s*=|\bimport\s+[\w*{},\s]+\s+from\s+['"]|\bSELECT\s+.+\s+FROM\s+|#!\s*\/|<script\b|=>\s*\{)/;

const POLLUTED_DRAFT_META_RE =
  /(?:^|[^a-z0-9])(otp\d*|2fa|mfa|totp|passcode|verif(?:y|ication)[_-\s]?code|code[_-\s]?sent|one[_-\s]?time|password|passwd|pwd|card[_-\s]?num|cvv|cvc|cc[_-]|cnic|b[_-\s]?form|nadra|passport|ssn|iban|coupon|promo|voucher|search|prompt|message\s+chatgpt|message\s+claude|reply|comment)(?:$|[^a-z0-9])/i;

const JUNK_PROFILE_KEY_OR_LABEL_RE =
  /(?:^|[^a-z0-9])(otp\d*|2fa|mfa|passcode|verif(?:y|ication)|code[_-\s]?sent|password|passwd|pwd|card[_-\s]?num|cvv|cvc|cc[_-]|cnic|b[_-\s]?form|nadra|passport|ssn|iban|coupon|promo|voucher|search|discount[_-\s]?code|referral[_-\s]?code|ticket[_-\s]?url)(?:$|[^a-z0-9])/i;

const NAME_REVIEW_KEYS = new Set([
  'fullName',
  'firstName',
  'middleName',
  'lastName',
  'fatherName',
  'motherName',
  'parentName',
]);

/**
 * True when a stored draft value looks like a short numeric/OTP code, coupon code,
 * sensitive secret/ID/card, or source code snippet.
 */
export function isCodeLikeOrPollutedDraftValue(rawValue: string): boolean {
  const value = rawValue.trim();
  if (!value) return true;
  if (isSensitiveValue(value).blocked) return true;
  if (SHORT_NUMERIC_CODE_RE.test(value)) return true;
  if (COUPON_OR_PROMO_CODE_RE.test(value)) return true;
  if (SOURCE_CODE_SNIPPET_RE.test(value)) return true;
  return false;
}

export interface DraftCleanupCandidate {
  canonicalUrl: string;
  fullUrl?: string;
  kind: FieldKind;
  value: string;
  label?: string;
  name?: string;
  placeholder?: string;
  autocomplete?: string;
}

/**
 * Determines whether an existing draft snapshot violates Smart Capture rules
 * (excluded surface, code-like/secret value, single-line input, or <30 chars).
 */
export function isPollutedDraftRecord(candidate: DraftCleanupCandidate): boolean {
  const url = candidate.fullUrl || candidate.canonicalUrl;
  if (matchDefaultOffSite(url) || isSensitiveUrl(url)) {
    return true;
  }

  // Single-line inputs and selects belong to Profile, never temporary Drafts
  if (candidate.kind === 'input' || candidate.kind === 'select') {
    return true;
  }

  const trimmed = candidate.value.trim();
  if (trimmed.length < 30) {
    return true;
  }

  if (isCodeLikeOrPollutedDraftValue(trimmed)) {
    return true;
  }

  const ac = (candidate.autocomplete || '').toLowerCase();
  if (ac.includes('one-time-code') || ac.includes('password') || /\bcc-/.test(ac)) {
    return true;
  }

  const meta = [candidate.label, candidate.name, candidate.placeholder].filter(Boolean).join(' ');
  if (meta && POLLUTED_DRAFT_META_RE.test(meta)) {
    return true;
  }

  return false;
}

/**
 * Determines whether a stored profile entry is clear secret/code junk (CNIC, OTP, coupon, password, card)
 * that should be deleted automatically on upgrade and never resurrected by sync.
 */
export function isJunkOrSecretProfileEntry(entry: {
  fieldKey: string;
  label: string;
  isCustom: boolean;
  values: Array<{ value: string }>;
}): boolean {
  const meta = `${entry.fieldKey} ${entry.label}`;
  if (JUNK_PROFILE_KEY_OR_LABEL_RE.test(meta)) {
    return true;
  }
  if (entry.values.length === 0) return false;
  const allJunk = entry.values.every((v) => {
    const t = v.value.trim();
    if (!t) return true;
    if (isSensitiveValue(t).blocked) return true;
    if (entry.isCustom && (SHORT_NUMERIC_CODE_RE.test(t) || COUPON_OR_PROMO_CODE_RE.test(t))) {
      return true;
    }
    return false;
  });
  return allJunk;
}

function buildReviewItems(entries: readonly ProfileFieldEntry[]): CleanupReviewItem[] {
  const items: CleanupReviewItem[] = [];
  for (const entry of entries) {
    const topValue = entry.values[0]?.value?.trim() ?? '';
    if (!topValue) continue;
    if (entry.isCustom) {
      items.push({
        profileId: entry.profileId ?? 'default',
        fieldKey: entry.fieldKey,
        label: entry.label || entry.fieldKey,
        value: topValue,
        reason: 'legacy-custom',
      });
    } else if (NAME_REVIEW_KEYS.has(entry.fieldKey)) {
      items.push({
        profileId: entry.profileId ?? 'default',
        fieldKey: entry.fieldKey,
        label: entry.label || entry.fieldKey,
        value: topValue,
        reason: 'saved-name',
      });
    }
  }
  return items;
}

/**
 * Phase E upgrade cleanup:
 * 1. Deletes polluted drafts (excluded surfaces, code-like/secret values, short/single-line inputs)
 *    and records snapshot tombstones so sync never brings them back.
 * 2. Deletes clearly junk/secret profile entries (CNIC, OTP, coupon, card) with profileEntry tombstones.
 * 3. Flags remaining old custom entries and saved names for user review in Options.
 * 4. Prunes expired (>24h) pending reviews.
 */
export async function runSmartCaptureUpgradeCleanup(
  db: VaultDatabase,
  key: CryptoKey,
  options?: { force?: boolean; now?: number }
): Promise<SmartCaptureCleanupRunResult> {
  const now = options?.now ?? Date.now();
  const existing = await db.getCleanupReport();
  if (!options?.force && existing && existing.version >= SMART_CAPTURE_CLEANUP_VERSION) {
    return {
      ...existing,
      skipped: true,
      tombstones: emptyTombstones(),
    };
  }

  const tombstones = emptyTombstones();

  // 1. Scan & clean polluted drafts
  const exported = await db.exportPlaintextForSync(key);
  const pollutedSnapshotIds: string[] = [];
  for (const snap of exported.snapshots) {
    const polluted = isPollutedDraftRecord({
      canonicalUrl: snap.canonicalUrl,
      fullUrl: snap.payload.fullUrl,
      kind: snap.kind,
      value: snap.payload.value,
      label: snap.payload.label,
      name: snap.payload.name,
      placeholder: snap.payload.placeholder,
      autocomplete: snap.fingerprintMeta.autocomplete,
    });
    if (polluted) {
      pollutedSnapshotIds.push(snap.id);
      const dedupeKey = `${snap.canonicalUrl}::${snap.fieldKey}::${snap.contentHash}`;
      tombstones.snapshots[dedupeKey] = now;
    }
  }

  for (const id of pollutedSnapshotIds) {
    await db.deleteSnapshot(id);
  }

  // 2. Scan & clean clear secret/code junk profile entries across all profiles
  let removedProfileEntries = 0;
  const profiles = await db.listProfiles();
  const survivingForReview: ProfileFieldEntry[] = [];

  for (const profile of profiles) {
    const entries = await db.getAllProfileFields(key, profile.id);
    for (const entry of entries) {
      const isJunk = isJunkOrSecretProfileEntry({
        fieldKey: entry.fieldKey,
        label: entry.label,
        isCustom: entry.isCustom,
        values: entry.values,
      });
      if (isJunk) {
        await db.deleteProfileField(entry.fieldKey, profile.id);
        tombstones.profileEntries[`${profile.id}::${entry.fieldKey}`] = now;
        removedProfileEntries += 1;
      } else {
        survivingForReview.push({ ...entry, profileId: profile.id });
      }
    }
  }

  // 3. Prune expired (>24h) pending reviews
  await db.pruneExpiredPendingReviews(now);

  const reviewItems = buildReviewItems(survivingForReview);
  const report: SmartCaptureCleanupReport = {
    version: SMART_CAPTURE_CLEANUP_VERSION,
    completedAt: now,
    removedDrafts: pollutedSnapshotIds.length,
    removedProfileEntries,
    reviewItems,
    reviewDismissed: reviewItems.length === 0,
  };

  await db.saveCleanupReport(report);

  return {
    ...report,
    skipped: false,
    tombstones,
  };
}
