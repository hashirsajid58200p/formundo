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
  customFieldPatterns: string[];
  excludeSearchInputs: boolean;
}

export interface VaultConfig {
  enabled: boolean;
  showIndicator: boolean;
  showInlineTrigger: boolean;
  autoLearnProfile: boolean;
  enableProfileAutofill: boolean;
  debounceMs: number;
  retentionDays: number;
  maxSnapshotsPerField: number;
  maxTotalSnapshots: number;
  wipeGuardMinChars: number;
  wipeGuardDropRatio: number;
  exclusions: ExclusionRules;
  passphraseLockEnabled: boolean;
  autoLockMinutes: number;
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
}

export type ProfileCategory = 'identity' | 'contact' | 'location' | 'work' | 'links' | 'custom';

export interface ProfileValueEntry {
  value: string;
  updatedAt: number;
  useCount: number;
  sourceOrigin?: string;
}

export interface ProfileFieldPayload {
  label: string;
  tokens: string[];
  values: ProfileValueEntry[];
}

export interface EncryptedProfileRecord {
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  updatedAt: number;
  encrypted: EncryptedPayload;
}

export interface ProfileFieldEntry {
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
}
