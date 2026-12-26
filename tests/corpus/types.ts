export type CorpusSplit = 'dev' | 'holdout';

export type CorpusCategory =
  | 'job-platform'
  | 'university-form'
  | 'sign-up'
  | 'otp-screen'
  | 'checkout'
  | 'ai-chat'
  | 'search'
  | 'social-composer'
  | 'iframe'
  | 'spa';

export const ALL_CORPUS_CATEGORIES: readonly CorpusCategory[] = [
  'job-platform',
  'university-form',
  'sign-up',
  'otp-screen',
  'checkout',
  'ai-chat',
  'search',
  'social-composer',
  'iframe',
  'spa',
] as const;

/**
 * Smart Capture Deep Plan — Gate 5 fixed personal profile catalog.
 * Only these 16 keys belong in Profile; everything else must be null (ignored or draft-only).
 */
export type SmartProfileKey =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'fatherName'
  | 'motherName'
  | 'dateOfBirth'
  | 'email'
  | 'phone'
  | 'linkedin'
  | 'github'
  | 'instagram'
  | 'discord'
  | 'facebook'
  | 'twitter'
  | 'website';

export const SMART_PROFILE_CATALOG: readonly SmartProfileKey[] = [
  'fullName',
  'firstName',
  'middleName',
  'lastName',
  'fatherName',
  'motherName',
  'dateOfBirth',
  'email',
  'phone',
  'linkedin',
  'github',
  'instagram',
  'discord',
  'facebook',
  'twitter',
  'website',
] as const;

export type ExpectedDecisionReason =
  | 'allow-profile'
  | 'allow-draft'
  | 'reject-gate1-site'
  | 'reject-gate2-chat-search'
  | 'reject-gate3-secret'
  | 'reject-gate3-otp'
  | 'reject-gate3-national-id'
  | 'reject-gate3-payment'
  | 'reject-gate4-not-real-form'
  | 'reject-gate5-non-user-owner'
  | 'reject-gate5-not-in-catalog'
  | 'reject-gate6-invalid-value'
  | 'reject-gate6-ambiguous-date'
  | 'reject-draft-too-short'
  | 'reject-draft-not-application';

export interface CorpusFieldExpectation {
  /** Matches `data-corpus-id` on the target element inside the page HTML. */
  fieldId: string;
  /** Human-readable description of the field scenario. */
  description: string;
  /** Synthetic test value typed/entered into the field (never real secrets, cards, or codes). */
  sampleValue: string;
  /** Whether FormUndo should save this field's value as a temporary draft. */
  expectedDraftSave: boolean;
  /** Expected Gate 5 catalog key if this field should be offered for Profile, or null otherwise. */
  expectedProfileKey: SmartProfileKey | null;
  /** Expected normalized value when saved (e.g. ISO YYYY-MM-DD for DOB, canonical profile URL). */
  expectedNormalizedValue?: string;
  /** Primary rule/gate explaining why this field is allowed or rejected. */
  expectedReason: ExpectedDecisionReason;
  /** Scenario tags for stratified reporting (e.g. 'pakistan', 'otp', 'cnic', 'ai-chat'). */
  tags: string[];
}

export interface CorpusPage {
  id: string;
  split: CorpusSplit;
  category: CorpusCategory;
  title: string;
  url: string;
  /** True when this page represents a form/widget mounted inside an iframe. */
  isIframe?: boolean;
  /** True when this page represents an SPA view/step transition. */
  isSpa?: boolean;
  /** Complete HTML body markup containing every `[data-corpus-id]` element listed in `fields`. */
  html: string;
  fields: CorpusFieldExpectation[];
}
