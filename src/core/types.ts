export type FieldKind = 'input' | 'textarea' | 'select' | 'contenteditable';

export type SnapshotReason = 'autosave' | 'pre-wipe' | 'pagehide' | 'manual';

export interface FingerprintMeta {
  tagName: string;
  inputType: string;
  inShadowDom: boolean;
  shadowHostTags: string[];
  fieldIndex: number;
  autocomplete: string;
}

export interface FieldFingerprint extends FingerprintMeta {
  fieldKey: string;
  canonicalUrl: string;
  origin: string;
  pathname: string;
  kind: FieldKind;
  label: string;
  placeholder: string;
  name: string;
  id: string;
}

export interface FieldSnapshotPayload {
  value: string;
  htmlValue?: string;
  selectionStart?: number;
  selectionEnd?: number;
  label: string;
  placeholder: string;
  name: string;
  pageTitle: string;
  fullUrl: string;
  savedReason?: string;
}

export interface EncryptedPayload {
  version: 1;
  alg: 'AES-GCM';
  iv: string;
  ciphertext: string;
}

export interface EncryptedFieldRecord {
  id: string;
  fieldKey: string;
  canonicalUrl: string;
  origin: string;
  kind: FieldKind;
  reason: SnapshotReason;
  charCount: number;
  wordCount: number;
  contentHash: string;
  createdAt: number;
  fingerprintMeta: FingerprintMeta;
  encrypted: EncryptedPayload;
}

export interface FieldSnapshot {
  id: string;
  fieldKey: string;
  canonicalUrl: string;
  origin: string;
  kind: FieldKind;
  reason: SnapshotReason;
  charCount: number;
  wordCount: number;
  contentHash: string;
  createdAt: number;
  fingerprintMeta: FingerprintMeta;
  payload: FieldSnapshotPayload;
}

export interface FormSnapshot {
  canonicalUrl: string;
  origin: string;
  pageTitle: string;
  updatedAt: number;
  fields: FieldSnapshot[];
  totalSnapshots: number;
}

export interface DraftSession {
  canonicalUrl: string;
  origin: string;
  pageTitle: string;
  fieldCount: number;
  snapshotCount: number;
  hasPreWipe: boolean;
  lastUpdatedAt: number;
}

export interface ExclusionRules {
  blockedDomains: string[];
  pausedDomains: string[];
  allowedDomains?: string[];
  customFieldPatterns: string[];
  excludeSearchInputs: boolean;
}

export interface VaultConfig {
  enabled: boolean;
  showIndicator: boolean;
  showInlineTrigger: boolean;
  uiDefaultsVersion?: number;
  autoLearnProfile: boolean;
  enableProfileAutofill: boolean;
  debounceMs: number;
  retentionDays: number;
  siteRetentionDays: Record<string, number>;
  maxSnapshotsPerField: number;
  maxTotalSnapshots: number;
  maxSnapshotChars: number;
  maxDraftStorageBytes: number;
  wipeGuardMinChars: number;
  wipeGuardDropRatio: number;
  exclusions: ExclusionRules;
  passphraseLockEnabled: boolean;
  autoLockMinutes: number;
  onboardingCompleted?: boolean;
  /**
   * Store-policy data handling agreement (Phase G).
   * FormUndo must not collect drafts or profile items until the user explicitly agrees.
   */
  dataConsentAccepted?: boolean;
  dataConsentAcceptedAt?: number;
  dataConsentVersion?: string;
}

export interface VaultKeyMetadata {
  mode: 'auto' | 'passphrase';
  autoKeyJwk?: JsonWebKey;
  salt?: string;
  iterations?: number;
  verifier?: EncryptedPayload;
}

export interface VaultLockState {
  mode: 'auto' | 'passphrase';
  locked: boolean;
  unlockedAt?: number;
}

export interface VaultStats {
  totalSnapshots: number;
  uniqueUrls: number;
  uniqueOrigins: number;
  estimatedBytes: number;
}

export interface SaveSnapshotInput {
  fingerprint: FieldFingerprint;
  value: string;
  htmlValue?: string;
  selectionStart?: number;
  selectionEnd?: number;
  pageTitle: string;
  fullUrl: string;
  reason: SnapshotReason;
  createdAt?: number;
  savedReason?: string;
}

export type ProfileCategory = 'identity' | 'contact' | 'location' | 'work' | 'links' | 'custom';

export interface ProfileValueEntry {
  value: string;
  updatedAt: number;
  useCount: number;
  sourceOrigin?: string;
  savedReason?: string;
}

export interface ProfileFieldPayload {
  label: string;
  tokens: string[];
  values: ProfileValueEntry[];
}

/** @deprecated Legacy v2 flat profile row — retained for migration/export compat. */
export interface EncryptedProfileRecord {
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  updatedAt: number;
  encrypted: EncryptedPayload;
}

export interface ProfileRecord {
  id: string;
  name: string;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
  /** Normalized email used to match learn batches to a person (plaintext index). */
  anchorEmail?: string;
  /** Display/full name used as a secondary identity anchor. */
  anchorName?: string;
}

export interface EncryptedProfileEntryRecord {
  id: string;
  profileId: string;
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  updatedAt: number;
  encrypted: EncryptedPayload;
}

export interface ProfileFieldEntry {
  /** Present on rows loaded from IDB v3; optional for in-memory suggestion fixtures. */
  id?: string;
  /** Present on rows loaded from IDB v3; optional for in-memory suggestion fixtures. */
  profileId?: string;
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  label: string;
  tokens: string[];
  values: ProfileValueEntry[];
  updatedAt: number;
}

export interface LearnProfileItem {
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  label: string;
  tokens: string[];
  value: string;
  sourceOrigin?: string;
  suggestedProfileId?: string;
  savedReason?: string;
}

export type PendingReviewStatus = 'pending' | 'accepted' | 'dismissed';

export interface PendingReviewPayload {
  label: string;
  tokens: string[];
  value: string;
  sourceOrigin?: string;
  fullUrl?: string;
  suggestedProfileId?: string;
  savedReason?: string;
}

export interface EncryptedPendingReviewRecord {
  id: string;
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  status: PendingReviewStatus;
  createdAt: number;
  updatedAt: number;
  sourceOrigin?: string;
  encrypted: EncryptedPayload;
}

export interface PendingReviewEntry {
  id: string;
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  status: PendingReviewStatus;
  label: string;
  tokens: string[];
  value: string;
  sourceOrigin?: string;
  fullUrl?: string;
  suggestedProfileId?: string;
  savedReason?: string;
  createdAt: number;
  updatedAt: number;
}

export type SchemaMigrationStage =
  | 'pending'
  | 'safety_copied'
  | 'default_profile_ready'
  | 'entries_migrated'
  | 'legacy_cleared'
  | 'complete';

export interface SchemaMigrationState {
  key: 'schemaMigration';
  fromVersion: number;
  toVersion: number;
  stage: SchemaMigrationStage;
  safetyCopyCount: number;
  migratedEntryCount: number;
  defaultProfileId?: string;
  updatedAt: number;
  error?: string;
}

export interface MigrationSafetyRecord {
  id: string;
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  updatedAt: number;
  encrypted: EncryptedPayload;
  copiedAt: number;
}

export type MetaRecord =
  | SchemaMigrationState
  | { key: 'activeProfileId'; value: string; updatedAt: number };

export interface VaultBackupV2 {
  app: 'FormUndo';
  formatVersion: 2;
  exportedAt: string;
  encryptionMode: 'auto' | 'passphrase';
  salt?: string;
  iterations?: number;
  /** Passphrase verifier blob (required to unlock after passphrase-mode import). */
  verifier?: EncryptedPayload;
  recordCount: number;
  config: {
    retentionDays: number;
    exclusions: ExclusionRules;
  };
  records: EncryptedFieldRecord[];
  /** Legacy flat profile rows. */
  profileRecords: EncryptedProfileRecord[];
}

export interface VaultBackupV3 {
  app: 'FormUndo';
  formatVersion: 3;
  exportedAt: string;
  encryptionMode: 'auto' | 'passphrase';
  salt?: string;
  iterations?: number;
  /** Passphrase verifier blob (required to unlock after passphrase-mode import). */
  verifier?: EncryptedPayload;
  recordCount: number;
  profileCount: number;
  profileEntryCount: number;
  pendingReviewCount: number;
  config: {
    retentionDays: number;
    siteRetentionDays?: Record<string, number>;
    exclusions: ExclusionRules;
  };
  records: EncryptedFieldRecord[];
  profiles: ProfileRecord[];
  profileEntries: EncryptedProfileEntryRecord[];
  pendingReviews: EncryptedPendingReviewRecord[];
  /** Flattened active-profile entries for tools that still expect v2 shape. */
  profileRecords: EncryptedProfileRecord[];
}

export type VaultBackup = VaultBackupV2 | VaultBackupV3;

/** Normalized import payload written into IndexedDB v3 stores. */
export interface VaultBackupImportPayload {
  formatVersion: 2 | 3;
  encryptionMode: 'auto' | 'passphrase';
  salt?: string;
  iterations?: number;
  verifier?: EncryptedPayload;
  config?: {
    retentionDays?: number;
    siteRetentionDays?: Record<string, number>;
    exclusions?: ExclusionRules;
  };
  records: EncryptedFieldRecord[];
  profiles: ProfileRecord[];
  profileEntries: EncryptedProfileEntryRecord[];
  pendingReviews: EncryptedPendingReviewRecord[];
  activeProfileId: string;
}
