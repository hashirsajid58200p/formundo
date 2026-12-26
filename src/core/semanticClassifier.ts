import { extractLabelText, isLikelyDynamicId } from './fingerprint';
import {
  formatDateForTarget,
  formatLinkForTarget,
  normalizeDateOfBirth,
  normalizeLink,
  type DateTargetHints,
} from './normalizer';
import { checkSensitiveField, isSensitiveValue } from './sensitiveGuard';
import type { ExclusionRules, ProfileCategory, ProfileFieldEntry } from './types';

/**
 * Smart Capture Gate 5 — Fixed Personal Profile Catalog (16 keys)
 * plus derived fill-only split Date of Birth parts (never stored standalone).
 */
export type CanonicalFieldKey =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'fatherName'
  | 'motherName'
  | 'dateOfBirth'
  | 'dobDay'
  | 'dobMonth'
  | 'dobYear'
  | 'email'
  | 'phone'
  | 'linkedin'
  | 'github'
  | 'instagram'
  | 'discord'
  | 'facebook'
  | 'twitter'
  | 'website'
  // Optional manual-profile Address & Work keys (never auto-learned; used for autofill only when saved by user)
  | 'company'
  | 'jobTitle'
  | 'addressLine1'
  | 'addressLine2'
  | 'city'
  | 'state'
  | 'country'
  | 'postalCode';

export interface FieldClassification {
  fieldKey: string;
  label: string;
  category: ProfileCategory;
  confidence: number;
  isCustom: boolean;
  tokens: string[];
}

export interface ProfileSuggestion {
  fieldKey: string;
  label: string;
  value: string;
  category: ProfileCategory;
  derived?: boolean;
}

interface CanonicalRule {
  key: CanonicalFieldKey;
  label: string;
  category: ProfileCategory;
  autocomplete: string[];
  exactPhrases: string[];
  tokenSets: string[][];
  singleTokens?: string[];
  negativeTokens?: string[];
  inputTypes?: string[];
  allowTextarea?: boolean;
  /** Derived-only target fields (e.g. split DOB day/month/year) hidden from manual add presets. */
  derivedOnly?: boolean;
  /** Optional manual-only Address & Work fields (never auto-learned; used for autofill when saved manually). */
  manualOnly?: boolean;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'box',
  'control',
  'eg',
  'enter',
  'field',
  'for',
  'here',
  'in',
  'input',
  'is',
  'my',
  'of',
  'optional',
  'or',
  'please',
  'provide',
  'required',
  'select',
  'text',
  'the',
  'to',
  'txt',
  'type',
  'value',
  'what',
  'your',
]);

const GENERIC_NON_CUSTOM_TOKENS = new Set([
  'answer',
  'billing',
  'body',
  'bug',
  'captcha',
  'code',
  'comment',
  'comments',
  'confirm',
  'confirmation',
  'content',
  'coupon',
  'cover',
  'date',
  'description',
  'details',
  'feedback',
  'id',
  'letter',
  'message',
  'msg',
  'name',
  'newsletter',
  'note',
  'notes',
  'number',
  'order',
  'other',
  'post',
  'promo',
  'query',
  'question',
  'reason',
  'referral',
  'reply',
  'search',
  'subject',
  'summary',
  'support',
  'ticket',
  'time',
  'title',
  'tracking',
  'verification',
]);

const CUSTOM_SYNONYMS: Record<string, string> = {
  account: 'handle',
  addr: 'address',
  cell: 'phone',
  exp: 'experience',
  handle: 'handle',
  id: 'handle',
  link: 'url',
  mobile: 'phone',
  nation: 'country',
  nationality: 'country',
  no: 'number',
  num: 'number',
  profile: 'url',
  tag: 'handle',
  tel: 'phone',
  telephone: 'phone',
  url: 'url',
  user: 'handle',
  username: 'handle',
};

/**
 * Gate 5 ownership rule:
 * Words that indicate a detail belongs to someone else (or an organization) — ALWAYS ignored.
 * Father and Mother have their own dedicated keys (`fatherName`, `motherName`).
 */
const NON_USER_OWNER_TOKENS = new Set([
  'guardian',
  'guardianname',
  'spouse',
  'spousename',
  'wife',
  'reference',
  'referrer',
  'referral',
  'emergency',
  'recruiter',
  'hiring',
  'company',
  'employer',
  'organization',
  'organisation',
  'org',
  'business',
  'manager',
  'supervisor',
  'mentor',
  'colleague',
  'advisor',
  'teacher',
  'professor',
  'doctor',
  'beneficiary',
  'kin',
  'nextofkin',
]);

const FATHER_OWNER_TOKENS = new Set(['father', 'fathers', 'fathername', 'dad']);
const MOTHER_OWNER_TOKENS = new Set(['mother', 'mothers', 'mothername', 'mom']);

const CANONICAL_RULES: CanonicalRule[] = [
  // ---- Name (4) ----
  {
    key: 'firstName',
    label: 'First Name',
    category: 'identity',
    autocomplete: ['given-name'],
    exactPhrases: ['first name', 'firstname', 'fname', 'given name', 'givenname', 'forename'],
    tokenSets: [
      ['first', 'name'],
      ['given', 'name'],
    ],
    singleTokens: ['fname', 'firstname', 'givenname', 'forename'],
    negativeTokens: ['last', 'family', 'sur', 'middle', 'card', 'cc', 'uname', 'username', 'parent', 'father', 'mother'],
  },
  {
    key: 'middleName',
    label: 'Middle Name',
    category: 'identity',
    autocomplete: ['additional-name'],
    exactPhrases: [
      'middle name',
      'middlename',
      'mname',
      'additional name',
      'middle initial',
      'middle i',
    ],
    tokenSets: [
      ['middle', 'name'],
      ['additional', 'name'],
      ['middle', 'initial'],
    ],
    singleTokens: ['mname', 'middlename'],
    negativeTokens: ['first', 'last', 'family', 'sur', 'father', 'mother', 'card', 'cc'],
  },
  {
    key: 'lastName',
    label: 'Last Name',
    category: 'identity',
    autocomplete: ['family-name'],
    exactPhrases: ['last name', 'lastname', 'lname', 'surname', 'family name', 'familyname'],
    tokenSets: [
      ['last', 'name'],
      ['family', 'name'],
      ['sur', 'name'],
    ],
    singleTokens: ['lname', 'lastname', 'surname', 'familyname'],
    negativeTokens: ['first', 'given', 'middle', 'card', 'cc', 'uname', 'username', 'parent', 'father', 'mother'],
  },
  {
    key: 'fullName',
    label: 'Full Name',
    category: 'identity',
    autocomplete: ['name'],
    exactPhrases: [
      'full name',
      'fullname',
      'applicant name',
      'candidate name',
      'student name',
      'contact name',
      'legal name',
      'name',
    ],
    tokenSets: [
      ['full', 'name'],
      ['applicant', 'name'],
      ['candidate', 'name'],
      ['student', 'name'],
      ['contact', 'name'],
      ['legal', 'name'],
      ['person', 'name'],
    ],
    singleTokens: ['fullname'],
    negativeTokens: [
      'first',
      'last',
      'given',
      'family',
      'sur',
      'middle',
      'initial',
      'parent',
      'father',
      'fathers',
      'mother',
      'mothers',
      'dad',
      'mom',
      'user',
      'username',
      'uname',
      'userid',
      'login',
      'account',
      'nick',
      'school',
      'university',
      'college',
      'project',
      'product',
      'file',
      'card',
      'cc',
      'cardholder',
      'issuer',
      'bank',
      'title',
      'position',
      'domain',
      'site',
      'street',
      'city',
      'country',
    ],
  },

  // ---- Family (2) ----
  {
    key: 'fatherName',
    label: "Father's Name",
    category: 'identity',
    autocomplete: [],
    exactPhrases: [
      'father name',
      'fathers name',
      'father s name',
      'father full name',
      'father husband name',
      'dad name',
    ],
    tokenSets: [
      ['father', 'name'],
      ['fathers', 'name'],
      ['dad', 'name'],
    ],
    singleTokens: ['fathername'],
    negativeTokens: [
      'mother',
      'mothers',
      'phone',
      'email',
      'mobile',
      'occupation',
      'income',
      'address',
      'number',
      'cnic',
      'job',
    ],
  },
  {
    key: 'motherName',
    label: "Mother's Name",
    category: 'identity',
    autocomplete: [],
    exactPhrases: [
      'mother name',
      'mothers name',
      'mother s name',
      'mother full name',
      'mom name',
    ],
    tokenSets: [
      ['mother', 'name'],
      ['mothers', 'name'],
      ['mom', 'name'],
    ],
    singleTokens: ['mothername'],
    negativeTokens: [
      'father',
      'fathers',
      'phone',
      'email',
      'mobile',
      'occupation',
      'income',
      'address',
      'number',
      'cnic',
      'job',
    ],
  },

  // ---- Birth (1 + 3 derived fill-only split parts) ----
  {
    key: 'dateOfBirth',
    label: 'Date of Birth',
    category: 'identity',
    autocomplete: ['bday'],
    exactPhrases: [
      'date of birth',
      'birth date',
      'birthdate',
      'birthday',
      'dob',
      'born on',
    ],
    tokenSets: [
      ['date', 'birth'],
      ['birth', 'date'],
    ],
    singleTokens: ['dob', 'birthdate', 'birthday'],
    negativeTokens: ['day', 'month', 'year', 'place', 'city', 'country', 'certificate'],
  },
  {
    key: 'dobDay',
    label: 'Birth Day',
    category: 'identity',
    autocomplete: ['bday-day'],
    exactPhrases: ['birth day', 'dob day', 'day of birth', 'birthday day'],
    tokenSets: [
      ['birth', 'day'],
      ['dob', 'day'],
      ['day', 'birth'],
    ],
    derivedOnly: true,
    negativeTokens: ['month', 'year', 'start', 'end', 'expiry', 'expiration'],
  },
  {
    key: 'dobMonth',
    label: 'Birth Month',
    category: 'identity',
    autocomplete: ['bday-month'],
    exactPhrases: ['birth month', 'dob month', 'month of birth', 'birthday month'],
    tokenSets: [
      ['birth', 'month'],
      ['dob', 'month'],
      ['month', 'birth'],
    ],
    derivedOnly: true,
    negativeTokens: ['day', 'year', 'start', 'end', 'expiry', 'expiration', 'card'],
  },
  {
    key: 'dobYear',
    label: 'Birth Year',
    category: 'identity',
    autocomplete: ['bday-year'],
    exactPhrases: ['birth year', 'dob year', 'year of birth', 'birthday year'],
    tokenSets: [
      ['birth', 'year'],
      ['dob', 'year'],
      ['year', 'birth'],
    ],
    derivedOnly: true,
    negativeTokens: ['day', 'month', 'graduation', 'grad', 'start', 'end', 'expiry', 'expiration', 'card'],
  },

  // ---- Contact (2) ----
  {
    key: 'email',
    label: 'Email',
    category: 'contact',
    autocomplete: ['email'],
    exactPhrases: [
      'email',
      'e mail',
      'email address',
      'mail address',
      'contact email',
      'work email',
      'personal email',
      'candidate email',
      'applicant email',
    ],
    tokenSets: [
      ['email', 'address'],
      ['e', 'mail'],
      ['mail', 'address'],
    ],
    singleTokens: ['email'],
    inputTypes: ['email'],
    negativeTokens: ['subject', 'body', 'message', 'marketing', 'newsletter', 'code', 'challenge', 'verify', 'verification'],
  },
  {
    key: 'phone',
    label: 'Phone',
    category: 'contact',
    autocomplete: ['tel', 'tel-national'],
    exactPhrases: [
      'phone',
      'phone number',
      'mobile',
      'mobile number',
      'mobile phone',
      'telephone',
      'cell phone',
      'whatsapp',
    ],
    tokenSets: [
      ['phone', 'number'],
      ['mobile', 'number'],
      ['contact', 'number'],
      ['tel', 'number'],
    ],
    singleTokens: ['phone', 'mobile', 'telephone', 'cellphone', 'whatsapp'],
    inputTypes: ['tel'],
    negativeTokens: [
      'country',
      'extension',
      'ext',
      'pin',
      'otp',
      'verification',
      'code',
      'challenge',
      'office',
      'fax',
      'customer',
      'service',
      'support',
      'bank',
      'card',
      'cc',
      'issuer',
    ],
  },

  // ---- Links (7) ----
  {
    key: 'linkedin',
    label: 'LinkedIn',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'linkedin',
      'linkedin url',
      'linkedin profile',
      'linkedin profile url',
      'linkedin username',
      'linkedin handle',
      'linked in',
    ],
    tokenSets: [
      ['linkedin', 'url'],
      ['linkedin', 'profile'],
      ['linkedin', 'link'],
      ['linkedin', 'username'],
      ['linkedin', 'handle'],
      ['linkedin', 'short'],
    ],
    singleTokens: ['linkedin'],
    negativeTokens: [],
  },
  {
    key: 'github',
    label: 'GitHub',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'github',
      'github url',
      'github profile',
      'github profile url',
      'github username',
      'github handle',
      'code profile',
      'git profile',
    ],
    tokenSets: [
      ['github', 'url'],
      ['github', 'profile'],
      ['github', 'link'],
      ['github', 'username'],
      ['github', 'handle'],
      ['github', 'user'],
      ['code', 'profile'],
      ['git', 'profile'],
    ],
    singleTokens: ['github'],
    negativeTokens: ['repo', 'repository', 'issue', 'pr'],
  },
  {
    key: 'instagram',
    label: 'Instagram',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'instagram',
      'instagram url',
      'instagram profile',
      'instagram profile url',
      'instagram handle',
      'instagram username',
      'instagram link',
      'ig handle',
      'ig username',
      'ig url',
      'ig profile',
      'insta handle',
      'insta username',
    ],
    tokenSets: [
      ['instagram', 'url'],
      ['instagram', 'profile'],
      ['instagram', 'link'],
      ['instagram', 'handle'],
      ['instagram', 'username'],
      ['ig', 'handle'],
      ['ig', 'username'],
      ['ig', 'url'],
      ['ig', 'profile'],
      ['insta', 'handle'],
      ['insta', 'username'],
      ['insta', 'url'],
    ],
    singleTokens: ['instagram', 'insta'],
    negativeTokens: ['brand'],
  },
  {
    key: 'discord',
    label: 'Discord',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'discord',
      'discord username',
      'discord handle',
      'discord tag',
      'discord id',
      'discord profile',
      'discord url',
    ],
    tokenSets: [
      ['discord', 'username'],
      ['discord', 'handle'],
      ['discord', 'tag'],
      ['discord', 'id'],
      ['discord', 'profile'],
      ['discord', 'url'],
    ],
    singleTokens: ['discord'],
    negativeTokens: ['server', 'invite', 'webhook', 'channel'],
  },
  {
    key: 'facebook',
    label: 'Facebook',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'facebook',
      'facebook url',
      'facebook profile',
      'facebook profile url',
      'facebook page',
      'facebook handle',
      'facebook username',
      'facebook link',
      'fb url',
      'fb profile',
      'fb link',
    ],
    tokenSets: [
      ['facebook', 'url'],
      ['facebook', 'profile'],
      ['facebook', 'link'],
      ['facebook', 'page'],
      ['facebook', 'handle'],
      ['facebook', 'username'],
      ['fb', 'url'],
      ['fb', 'profile'],
      ['fb', 'link'],
    ],
    singleTokens: ['facebook'],
    negativeTokens: ['brand', 'ad', 'pixel'],
  },
  {
    key: 'twitter',
    label: 'X / Twitter',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'twitter',
      'twitter handle',
      'twitter url',
      'twitter profile',
      'twitter username',
      'x handle',
      'x profile',
      'x username',
      'x url',
      'x link',
      'x twitter',
    ],
    tokenSets: [
      ['twitter', 'handle'],
      ['twitter', 'url'],
      ['twitter', 'profile'],
      ['twitter', 'username'],
      ['x', 'handle'],
      ['x', 'profile'],
      ['x', 'username'],
      ['x', 'url'],
      ['x', 'link'],
    ],
    singleTokens: ['twitter'],
    negativeTokens: ['brand'],
  },
  {
    key: 'website',
    label: 'Website / Portfolio',
    category: 'links',
    autocomplete: ['url'],
    exactPhrases: [
      'website',
      'portfolio',
      'portfolio url',
      'portfolio website',
      'portfolio link',
      'personal website',
      'personal portfolio',
      'personal site',
      'personal url',
      'homepage',
      'blog url',
    ],
    tokenSets: [
      ['portfolio', 'url'],
      ['portfolio', 'website'],
      ['portfolio', 'link'],
      ['portfolio', 'site'],
      ['personal', 'website'],
      ['personal', 'portfolio'],
      ['website', 'url'],
      ['personal', 'site'],
      ['personal', 'url'],
      ['web', 'site'],
    ],
    singleTokens: ['website', 'portfolio', 'homepage'],
    negativeTokens: [
      'github',
      'linkedin',
      'twitter',
      'instagram',
      'insta',
      'ig',
      'facebook',
      'fb',
      'discord',
      'webhook',
      'callback',
      'redirect',
      'ticket',
      'jira',
      'issue',
    ],
  },

  // ---- Optional Manual-Only Address & Work (8 — never auto-learned; fill-only when user saves them) ----
  {
    key: 'company',
    label: 'Company',
    category: 'work',
    autocomplete: ['organization'],
    exactPhrases: ['company', 'company name', 'organization', 'organisation', 'employer', 'current company'],
    tokenSets: [
      ['company', 'name'],
      ['current', 'company'],
    ],
    singleTokens: ['company', 'organization', 'organisation', 'employer'],
    negativeTokens: ['email', 'phone', 'website', 'url', 'address', 'size', 'type'],
    manualOnly: true,
  },
  {
    key: 'jobTitle',
    label: 'Job Title',
    category: 'work',
    autocomplete: ['organization-title'],
    exactPhrases: ['job title', 'position', 'role', 'current title', 'occupation', 'designation'],
    tokenSets: [
      ['job', 'title'],
      ['current', 'title'],
      ['job', 'role'],
    ],
    singleTokens: ['position', 'occupation', 'designation'],
    negativeTokens: ['prefix', 'salutation', 'mr', 'mrs', 'project', 'page', 'post'],
    manualOnly: true,
  },
  {
    key: 'addressLine1',
    label: 'Address Line 1',
    category: 'location',
    autocomplete: ['address-line1', 'street-address'],
    exactPhrases: [
      'address line 1',
      'address 1',
      'street address',
      'mailing address',
      'home address',
      'residential address',
      'address',
    ],
    tokenSets: [
      ['address', '1'],
      ['address', 'line', '1'],
      ['street', 'address'],
    ],
    singleTokens: ['street'],
    negativeTokens: [
      '2',
      'two',
      'apt',
      'apartment',
      'suite',
      'email',
      'web',
      'ip',
      'mac',
      'wallet',
      'city',
      'state',
      'province',
      'country',
      'zip',
      'postal',
    ],
    manualOnly: true,
  },
  {
    key: 'addressLine2',
    label: 'Address Line 2',
    category: 'location',
    autocomplete: ['address-line2'],
    exactPhrases: ['address line 2', 'address 2', 'apartment', 'suite', 'apt suite', 'unit'],
    tokenSets: [
      ['address', '2'],
      ['address', 'line', '2'],
    ],
    singleTokens: ['apartment', 'suite'],
    negativeTokens: ['1', 'email', 'web', 'city', 'state', 'country', 'zip'],
    manualOnly: true,
  },
  {
    key: 'city',
    label: 'City',
    category: 'location',
    autocomplete: ['address-level2'],
    exactPhrases: ['city', 'town', 'address city', 'current city'],
    tokenSets: [
      ['address', 'city'],
      ['current', 'city'],
    ],
    singleTokens: ['city', 'town'],
    negativeTokens: ['birth', 'place', 'state', 'country', 'zip', 'card', 'bank'],
    manualOnly: true,
  },
  {
    key: 'state',
    label: 'State / Province',
    category: 'location',
    autocomplete: ['address-level1'],
    exactPhrases: ['state', 'province', 'state province', 'address state', 'region'],
    tokenSets: [
      ['state', 'province'],
      ['address', 'state'],
    ],
    singleTokens: ['state', 'province'],
    negativeTokens: ['country', 'city', 'zip', 'united', 'card', 'bank'],
    manualOnly: true,
  },
  {
    key: 'country',
    label: 'Country',
    category: 'location',
    autocomplete: ['country', 'country-name'],
    exactPhrases: ['country', 'country name', 'country region', 'nation'],
    tokenSets: [
      ['country', 'name'],
      ['country', 'region'],
    ],
    singleTokens: ['country'],
    negativeTokens: ['code', 'phone', 'calling', 'dial', 'birth', 'card', 'bank'],
    manualOnly: true,
  },
  {
    key: 'postalCode',
    label: 'Postal / Zip Code',
    category: 'location',
    autocomplete: ['postal-code'],
    exactPhrases: ['zip', 'zip code', 'zipcode', 'postal code', 'postcode', 'address zip'],
    tokenSets: [
      ['zip', 'code'],
      ['postal', 'code'],
      ['address', 'zip'],
    ],
    singleTokens: ['zip', 'zipcode', 'postcode', 'postal'],
    negativeTokens: ['card', 'billing', 'phone', 'country', 'otp', 'verification'],
    manualOnly: true,
  },
];

const CANONICAL_BY_KEY = new Map<string, CanonicalRule>(CANONICAL_RULES.map((r) => [r.key, r]));

export const CANONICAL_FIELD_DEFINITIONS: ReadonlyArray<{
  key: CanonicalFieldKey;
  label: string;
  category: ProfileCategory;
}> = CANONICAL_RULES.filter((r) => !r.derivedOnly && !r.manualOnly).map(({ key, label, category }) => ({
  key,
  label,
  category,
}));

export const MANUAL_PROFILE_FIELD_DEFINITIONS: ReadonlyArray<{
  key: CanonicalFieldKey;
  label: string;
  category: ProfileCategory;
}> = CANONICAL_RULES.filter((r) => r.manualOnly === true).map(({ key, label, category }) => ({
  key,
  label,
  category,
}));

export const MANUAL_ONLY_FIELD_KEYS = new Set<string>(
  MANUAL_PROFILE_FIELD_DEFINITIONS.map((d) => d.key)
);

const MONTH_ALIASES: Record<string, string[]> = {
  '01': ['1', '01', 'jan', 'january'],
  '02': ['2', '02', 'feb', 'february'],
  '03': ['3', '03', 'mar', 'march'],
  '04': ['4', '04', 'apr', 'april'],
  '05': ['5', '05', 'may'],
  '06': ['6', '06', 'jun', 'june'],
  '07': ['7', '07', 'jul', 'july'],
  '08': ['8', '08', 'aug', 'august'],
  '09': ['9', '09', 'sep', 'sept', 'september'],
  '10': ['10', 'oct', 'october'],
  '11': ['11', 'nov', 'november'],
  '12': ['12', 'dec', 'december'],
};

const COUNTRY_ALIASES: Record<string, string[]> = {
  ae: ['ae', 'are', 'uae', 'united arab emirates'],
  au: ['au', 'aus', 'australia'],
  bd: ['bd', 'bgd', 'bangladesh'],
  br: ['br', 'bra', 'brazil'],
  ca: ['ca', 'can', 'canada'],
  cn: ['cn', 'chn', 'china'],
  de: ['de', 'deu', 'germany', 'deutschland'],
  es: ['es', 'esp', 'spain'],
  fr: ['fr', 'fra', 'france'],
  gb: ['gb', 'gbr', 'uk', 'united kingdom', 'great britain'],
  in: ['in', 'ind', 'india'],
  it: ['it', 'ita', 'italy'],
  jp: ['jp', 'jpn', 'japan'],
  mx: ['mx', 'mex', 'mexico'],
  nl: ['nl', 'nld', 'netherlands', 'holland'],
  pk: ['pk', 'pak', 'pakistan'],
  sa: ['sa', 'sau', 'saudi arabia', 'ksa'],
  sg: ['sg', 'sgp', 'singapore'],
  tr: ['tr', 'tur', 'turkey', 'turkiye'],
  us: ['us', 'usa', 'united states', 'united states of america'],
};

const ALIAS_TO_GROUP = new Map<string, Set<string>>();
for (const aliases of Object.values(COUNTRY_ALIASES)) {
  const group = new Set(aliases);
  for (const alias of aliases) {
    ALIAS_TO_GROUP.set(alias, group);
  }
}

const MONTH_ALIAS_TO_GROUP = new Map<string, Set<string>>();
for (const aliases of Object.values(MONTH_ALIASES)) {
  const group = new Set(aliases);
  for (const alias of aliases) {
    MONTH_ALIAS_TO_GROUP.set(alias, group);
  }
}

/** Collapse common split brand tokens and expand form-developer shorthand before stop-word filtering. */
function collapseBrandTokens(text: string): string {
  return text
    .replace(/\blinked[\s_-]*ins?\b/gi, 'linkedin')
    .replace(/\bgit[\s_-]*hubs?\b/gi, 'github')
    .replace(/\binsta[\s_-]*grams?\b/gi, 'instagram')
    .replace(/\bface[\s_-]*books?\b/gi, 'facebook')
    .replace(/\byou[\s_-]*tubes?\b/gi, 'youtube')
    .replace(/\bweb[\s_-]*sites?\b/gi, 'website')
    .replace(/\be[\s_-]+mail\b/gi, 'email');
}

function expandFieldAbbreviations(text: string): string {
  return text
    .replace(/\b(?:frst|fst|firs)name\b/g, 'first name')
    .replace(/\b(?:frst|fst)\b/g, 'first')
    .replace(/\b(?:lst|sur)name\b/g, 'last name')
    .replace(/\blst\b/g, 'last')
    .replace(/\bmid(?:dle)?name\b/g, 'middle name')
    .replace(/\bmiddle\s+i\b/g, 'middle initial')
    .replace(/\bmid\s+i\b/g, 'middle initial')
    .replace(/\bhome\s*phon(?:e)?\b/g, 'home phone')
    .replace(/\bwork\s*phon(?:e)?\b/g, 'work phone')
    .replace(/\bcell\s*phon(?:e)?\b/g, 'cell phone')
    .replace(/\bfax\s*phon(?:e)?\b/g, 'fax phone')
    .replace(/\b(?:phon|phn)\b/g, 'phone')
    .replace(/\bemail\s*(?:adr|addr)\b/g, 'email address')
    .replace(/\badr\s*state\b/g, 'address state')
    .replace(/\badr\s*city\b/g, 'address city')
    .replace(/\b(?:adr|addr)\b/g, 'address')
    .replace(/\buname\b/g, 'username');
}

function preprocessSignalText(raw: string): string {
  // Strip leading numeric ordering prefix commonly used in legacy/RoboForm attributes (e.g. "02frstname", "25web_site", "10address1")
  const withoutOrderPrefix = raw.trim().replace(/^\d{1,3}[_-]*(?=[a-zA-Z])/, '');
  const split = withoutOrderPrefix
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  return expandFieldAbbreviations(collapseBrandTokens(split))
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSignal(raw: string): string[] {
  if (!raw) return [];
  const expanded = preprocessSignalText(raw);

  if (!expanded) return [];
  return expanded
    .split(/\s+/)
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}

function normalizePhrase(raw: string): string {
  return preprocessSignalText(raw);
}

function canonicalizeCustomTokens(tokens: string[]): string[] {
  const mapped = tokens
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t))
    .map((t) => CUSTOM_SYNONYMS[t] ?? t);
  return Array.from(new Set(mapped)).sort();
}

function getFieldsetLegendText(element: Element): string {
  const fieldset = element.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  return legend?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

export function extractDateHintsFromElement(element?: Element): DateTargetHints | undefined {
  if (!element) return undefined;
  const inputType =
    element instanceof HTMLInputElement
      ? (element.getAttribute('type') || element.type || 'text').toLowerCase()
      : element.tagName.toLowerCase();
  return {
    inputType,
    name: (element.getAttribute('name') || '').trim(),
    label: extractLabelText(element),
    placeholder: (element.getAttribute('placeholder') || '').trim(),
    pattern: (element.getAttribute('pattern') || '').trim(),
  };
}

function matchesPhraseAtWordBoundary(phrase: string, candidate: string): boolean {
  if (!phrase || !candidate) return false;
  // Bare "name" must ONLY match an exact standalone "name" (never a substring of another field)
  if (candidate === 'name') {
    return phrase === 'name';
  }
  if (phrase === candidate) return true;
  return (
    phrase.startsWith(`${candidate} `) ||
    phrase.endsWith(` ${candidate}`) ||
    phrase.includes(` ${candidate} `)
  );
}

function scoreSignalAgainstRule(
  phrase: string,
  tokens: string[],
  rule: CanonicalRule,
  weight: number
): number {
  if (!phrase && tokens.length === 0) return 0;

  const tokenSet = new Set(tokens);
  if (rule.negativeTokens) {
    for (const neg of rule.negativeTokens) {
      if (tokenSet.has(neg)) {
        return -3 * weight;
      }
    }
  }

  let score = 0;

  if (phrase && rule.exactPhrases.some((p) => matchesPhraseAtWordBoundary(phrase, p))) {
    score = Math.max(score, 2.6 * weight);
  }

  for (const required of rule.tokenSets) {
    if (required.every((t) => tokenSet.has(t))) {
      score = Math.max(score, 2.4 * weight);
    }
  }

  if (rule.singleTokens) {
    for (const single of rule.singleTokens) {
      if (tokenSet.has(single)) {
        score = Math.max(score, 1.9 * weight);
      }
    }
  }

  return score;
}

const COMPANY_OWNER_TOKENS = new Set([
  'company',
  'employer',
  'organization',
  'organisation',
  'org',
]);

export function classifyElement(
  element: Element,
  options?: { rules?: Partial<ExclusionRules>; allowCustom?: boolean; allowManualOnly?: boolean }
): FieldClassification | null {
  if (checkSensitiveField(element, options?.rules).blocked) {
    return null;
  }

  const allowManualOnly = options?.allowManualOnly === true;

  const tag = element.tagName.toLowerCase();
  const isTextareaOrRich = tag === 'textarea' || (tag !== 'input' && tag !== 'select');
  const inputType =
    element instanceof HTMLInputElement
      ? (element.getAttribute('type') || element.type || 'text').toLowerCase()
      : tag;

  const autocomplete = (element.getAttribute('autocomplete') || '').toLowerCase().trim();
  const autocompleteTokens = autocomplete ? autocomplete.split(/\s+/) : [];
  const label = extractLabelText(element);
  const name = (element.getAttribute('name') || '').trim();
  const placeholder = (element.getAttribute('placeholder') || '').trim();
  const rawId = (element.getAttribute('id') || '').trim();
  const stableId = !isLikelyDynamicId(rawId) ? rawId : '';
  const legend = getFieldsetLegendText(element);

  // Order of evidence (Gate 5): autocomplete -> label -> name/id -> placeholder -> legend
  const signals: Array<{ phrase: string; tokens: string[]; weight: number }> = [
    { phrase: normalizePhrase(label), tokens: tokenizeSignal(label), weight: 1.8 },
    { phrase: normalizePhrase(name), tokens: tokenizeSignal(name), weight: 1.35 },
    { phrase: normalizePhrase(stableId), tokens: tokenizeSignal(stableId), weight: 1.1 },
    { phrase: normalizePhrase(placeholder), tokens: tokenizeSignal(placeholder), weight: 0.9 },
    { phrase: normalizePhrase(legend), tokens: tokenizeSignal(legend), weight: 0.4 },
  ];

  const primaryTokens = Array.from(new Set(signals.slice(0, 4).flatMap((s) => s.tokens)));
  const primaryTokenSet = new Set(primaryTokens);

  const hasFatherOwner = primaryTokens.some((t) => FATHER_OWNER_TOKENS.has(t));
  const hasMotherOwner = primaryTokens.some((t) => MOTHER_OWNER_TOKENS.has(t));
  const hasCompanyOwner = primaryTokens.some((t) => COMPANY_OWNER_TOKENS.has(t));

  // Gate 5 non-user owner rejection: guardian, spouse, reference, emergency, referrer, recruiter, company, etc.
  // Special case 1 (Pakistan forms): "Father / Husband Name" maps to fatherName when `father` is present.
  // Special case 2 (Manual Address & Work fill mode): `company` may ONLY match the `company` rule (never user name/email/phone).
  const hasStrictNonUserOwner =
    primaryTokens.some(
      (t) =>
        NON_USER_OWNER_TOKENS.has(t) && !(allowManualOnly && COMPANY_OWNER_TOKENS.has(t))
    ) ||
    (primaryTokenSet.has('husband') && !hasFatherOwner);
  if (hasStrictNonUserOwner) {
    return null;
  }

  // Tier 1: Gold-standard HTML autocomplete token match (respecting family ownership isolation)
  if (autocompleteTokens.length > 0 && !hasFatherOwner && !hasMotherOwner) {
    for (const rule of CANONICAL_RULES) {
      if (isTextareaOrRich && !rule.allowTextarea) continue;
      if (rule.manualOnly && !allowManualOnly) continue;
      if (hasCompanyOwner && rule.key !== 'company') continue;
      if (rule.autocomplete.some((t) => autocompleteTokens.includes(t))) {
        // Don't blindly map autocomplete="url" to website if another platform token is present
        if (
          rule.key === 'website' &&
          rule.negativeTokens?.some((neg) => primaryTokenSet.has(neg))
        ) {
          continue;
        }
        return {
          fieldKey: rule.key,
          label: rule.label,
          category: rule.category,
          confidence: 1,
          isCustom: false,
          tokens: primaryTokens,
        };
      }
    }
  }

  let bestRule: CanonicalRule | null = null;
  let bestScore = 0;

  for (const rule of CANONICAL_RULES) {
    if (isTextareaOrRich && !rule.allowTextarea) continue;
    if (rule.manualOnly && !allowManualOnly) continue;

    // Family & company owner isolation: Father/Mother/Company fields may ONLY match their dedicated key
    if (hasFatherOwner && rule.key !== 'fatherName') continue;
    if (hasMotherOwner && rule.key !== 'motherName') continue;
    if (hasCompanyOwner && rule.key !== 'company') continue;

    let score = 0;
    let blockedByNegative = false;

    if (rule.negativeTokens?.some((neg) => primaryTokenSet.has(neg))) {
      const labelHasNeg = rule.negativeTokens.some((neg) => signals[0]!.tokens.includes(neg));
      const nameHasNeg = rule.negativeTokens.some((neg) => signals[1]!.tokens.includes(neg));
      const idHasNeg = rule.negativeTokens.some((neg) => signals[2]!.tokens.includes(neg));
      if (labelHasNeg || nameHasNeg || idHasNeg) {
        blockedByNegative = true;
      }
    }

    if (blockedByNegative) continue;

    for (const sig of signals) {
      score += scoreSignalAgainstRule(sig.phrase, sig.tokens, rule, sig.weight);
    }

    if (rule.inputTypes?.includes(inputType)) {
      score += 2.6;
    }

    // Placeholder host hints
    const placeholderHost = placeholder.toLowerCase();
    if (rule.key === 'github' && placeholderHost.includes('github.com')) score += 1.2;
    if (rule.key === 'linkedin' && placeholderHost.includes('linkedin.com')) score += 1.2;
    if (
      rule.key === 'instagram' &&
      (placeholderHost.includes('instagram.com') || placeholderHost.includes('instagr.am'))
    ) {
      score += 1.2;
    }
    if (
      rule.key === 'facebook' &&
      (placeholderHost.includes('facebook.com') || placeholderHost.includes('fb.com'))
    ) {
      score += 1.2;
    }
    if (
      rule.key === 'discord' &&
      (placeholderHost.includes('discord.com') || placeholderHost.includes('discordapp.com'))
    ) {
      score += 1.2;
    }
    if (
      rule.key === 'twitter' &&
      (placeholderHost.includes('twitter.com') || placeholderHost.includes('x.com'))
    ) {
      score += 1.2;
    }

    // Disambiguation: plain "name" with no owner/type modifiers -> fullName
    if (
      rule.key === 'fullName' &&
      (signals[0]!.phrase === 'name' || signals[1]!.phrase === 'name') &&
      score < 2.5
    ) {
      score = Math.max(score, 2.5);
    }

    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  // Gate 5: a low score means ignore, not guess
  if (bestRule && bestScore >= 2.2) {
    return {
      fieldKey: bestRule.key,
      label: bestRule.label,
      category: bestRule.category,
      confidence: Math.min(1, Number((bestScore / 5).toFixed(2))),
      isCustom: false,
      tokens: primaryTokens,
    };
  }

  // Tier 2: Custom fields ONLY when explicitly requested (e.g. user right-click "Save this to my profile")
  if (options?.allowCustom === true && !isTextareaOrRich) {
    const primarySource = label || name || placeholder || stableId;
    const rawTokens = tokenizeSignal(label || name || placeholder || stableId);
    const customTokens = canonicalizeCustomTokens(rawTokens);

    if (
      primarySource.length >= 3 &&
      customTokens.length >= 1 &&
      customTokens.length <= 5 &&
      !customTokens.every((t) => GENERIC_NON_CUSTOM_TOKENS.has(t))
    ) {
      const displayLabel = (label || placeholder || name || stableId)
        .replace(/[*:\s]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      return {
        fieldKey: `custom:${customTokens.join('_')}`,
        label: displayLabel || customTokens.join(' '),
        category: 'custom',
        confidence: 0.7,
        isCustom: true,
        tokens: customTokens,
      };
    }
  }

  return null;
}

const VALID_NAME_CHARS_RE = /^[\p{L}\p{M}\s.'’-]+$/u;
const HAS_LETTER_RE = /\p{L}/u;

function isValidPersonName(value: string, minLen: number, maxLen: number, maxWords: number): boolean {
  if (value.length < minLen || value.length > maxLen) return false;
  if (/[\r\n]/.test(value)) return false;
  if (/\d/.test(value)) return false;
  if (!HAS_LETTER_RE.test(value)) return false;
  if (!VALID_NAME_CHARS_RE.test(value)) return false;
  const words = value.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= maxWords;
}

export function isValidProfileValue(
  fieldKey: string,
  rawValue: string,
  isCustom = false,
  elementOrDateHints?: Element | DateTargetHints
): boolean {
  const value = rawValue.trim();
  if (!value) return false;
  if (isSensitiveValue(value).blocked) return false;

  if (isCustom || fieldKey.startsWith('custom:')) {
    return value.length >= 1 && value.length <= 180 && !/[\r\n]/.test(value);
  }

  switch (fieldKey as CanonicalFieldKey) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 120;
    case 'phone': {
      if (!/^[0-9+\s().-]+$/.test(value)) return false;
      const digits = value.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15 && value.length <= 28;
    }
    case 'firstName':
    case 'middleName':
    case 'lastName':
      return isValidPersonName(value, 1, 40, 3);
    case 'fullName':
    case 'fatherName':
    case 'motherName':
      return isValidPersonName(value, 2, 80, 6);
    case 'dateOfBirth': {
      const hints =
        elementOrDateHints && typeof Element !== 'undefined' && elementOrDateHints instanceof Element
          ? extractDateHintsFromElement(elementOrDateHints)
          : (elementOrDateHints as DateTargetHints | undefined);
      return normalizeDateOfBirth(value, hints) !== null;
    }
    case 'dobDay':
    case 'dobMonth':
    case 'dobYear':
      // Split DOB parts are derived dynamically from dateOfBirth and never saved standalone.
      return false;
    case 'linkedin':
    case 'github':
    case 'twitter':
    case 'instagram':
    case 'facebook':
    case 'discord':
      return normalizeLink(fieldKey, value) !== null;
    case 'website': {
      if (value.length < 4 || value.length > 200 || /\s/.test(value)) return false;
      const norm = normalizeLink('website', value);
      return norm !== null;
    }
    case 'company':
    case 'jobTitle':
    case 'addressLine1':
    case 'addressLine2':
    case 'city':
    case 'state':
    case 'country':
    case 'postalCode':
      return value.length >= 1 && value.length <= 140 && !/[\r\n]/.test(value);
    default:
      return false;
  }
}

export function jaccardSimilarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function getCanonicalFieldMeta(key: string): {
  label: string;
  category: ProfileCategory;
} | null {
  const rule = CANONICAL_BY_KEY.get(key);
  if (!rule) return null;
  return { label: rule.label, category: rule.category };
}

export function resolveProfileSuggestionsForClassification(
  classification: FieldClassification,
  profileFields: readonly ProfileFieldEntry[]
): ProfileSuggestion[] {
  const byKey = new Map<string, ProfileFieldEntry>(profileFields.map((f) => [f.fieldKey, f]));
  const suggestions: ProfileSuggestion[] = [];
  const seenValues = new Set<string>();

  const pushUnique = (item: ProfileSuggestion) => {
    const norm = item.value.trim().toLowerCase();
    if (!norm || seenValues.has(norm)) return;
    seenValues.add(norm);
    suggestions.push(item);
  };

  const direct = byKey.get(classification.fieldKey);
  const directTopUpdatedAt = direct?.values[0]?.updatedAt ?? 0;

  const pushDirect = () => {
    if (!direct) return;
    for (const entry of direct.values) {
      pushUnique({
        fieldKey: direct.fieldKey,
        label: direct.label,
        value: entry.value,
        category: direct.category,
      });
    }
  };

  if (classification.fieldKey === 'fullName') {
    const firstEntry = byKey.get('firstName')?.values[0];
    const lastEntry = byKey.get('lastName')?.values[0];
    const first = firstEntry?.value.trim();
    const last = lastEntry?.value.trim();
    const derivedNewer =
      Boolean(first && last) &&
      Math.min(firstEntry!.updatedAt, lastEntry!.updatedAt) > directTopUpdatedAt;

    if (derivedNewer && first && last) {
      pushUnique({
        fieldKey: 'fullName',
        label: 'Full Name',
        value: `${first} ${last}`,
        category: 'identity',
        derived: true,
      });
    }
    pushDirect();
    if (!derivedNewer && first && last) {
      pushUnique({
        fieldKey: 'fullName',
        label: 'Full Name',
        value: `${first} ${last}`,
        category: 'identity',
        derived: true,
      });
    }
  } else if (classification.fieldKey === 'firstName' || classification.fieldKey === 'lastName') {
    const fullEntry = byKey.get('fullName')?.values[0];
    const middleSaved = byKey.get('middleName')?.values[0]?.value.trim().toLowerCase() ?? '';
    const parts = fullEntry?.value.trim().split(/\s+/) ?? [];
    let derivedVal = '';
    if (parts.length >= 2) {
      if (classification.fieldKey === 'firstName') {
        derivedVal = parts[0]!;
      } else if (
        parts.length >= 3 &&
        middleSaved &&
        parts.slice(1, -1).join(' ').toLowerCase() === middleSaved
      ) {
        derivedVal = parts[parts.length - 1]!;
      } else {
        derivedVal = parts.slice(1).join(' ');
      }
    }
    const derivedNewer = Boolean(derivedVal && fullEntry && fullEntry.updatedAt > directTopUpdatedAt);

    if (derivedNewer && derivedVal) {
      pushUnique({
        fieldKey: classification.fieldKey,
        label: classification.fieldKey === 'firstName' ? 'First Name' : 'Last Name',
        value: derivedVal,
        category: 'identity',
        derived: true,
      });
    }
    pushDirect();
    if (!derivedNewer && derivedVal) {
      pushUnique({
        fieldKey: classification.fieldKey,
        label: classification.fieldKey === 'firstName' ? 'First Name' : 'Last Name',
        value: derivedVal,
        category: 'identity',
        derived: true,
      });
    }
  } else if (classification.fieldKey === 'middleName') {
    pushDirect();
    if (suggestions.length === 0) {
      const fullEntry = byKey.get('fullName')?.values[0];
      const parts = fullEntry?.value.trim().split(/\s+/) ?? [];
      if (parts.length >= 3) {
        pushUnique({
          fieldKey: 'middleName',
          label: 'Middle Name',
          value: parts.slice(1, -1).join(' '),
          category: 'identity',
          derived: true,
        });
      }
    }
  } else if (
    classification.fieldKey === 'dobDay' ||
    classification.fieldKey === 'dobMonth' ||
    classification.fieldKey === 'dobYear'
  ) {
    const dobEntries = byKey.get('dateOfBirth')?.values ?? [];
    const part =
      classification.fieldKey === 'dobDay'
        ? 'day'
        : classification.fieldKey === 'dobMonth'
          ? 'month'
          : 'year';
    for (const entry of dobEntries) {
      const formatted = formatDateForTarget(entry.value, { part });
      if (formatted) {
        pushUnique({
          fieldKey: classification.fieldKey,
          label: classification.label,
          value: formatted,
          category: 'identity',
          derived: true,
        });
      }
    }
  } else {
    pushDirect();
  }

  // Fuzzy Jaccard match ONLY against user-saved custom fields
  if (classification.isCustom && suggestions.length === 0 && classification.tokens.length > 0) {
    let bestCustom: ProfileFieldEntry | null = null;
    let bestSim = 0;

    for (const field of profileFields) {
      if (!field.isCustom || field.values.length === 0) continue;
      const fieldTokens =
        field.tokens.length > 0 ? field.tokens : canonicalizeCustomTokens(tokenizeSignal(field.label));
      const sim = jaccardSimilarity(classification.tokens, fieldTokens);
      if (sim > bestSim) {
        bestSim = sim;
        bestCustom = field;
      }
    }

    if (bestCustom && bestSim >= 0.65) {
      for (const entry of bestCustom.values) {
        pushUnique({
          fieldKey: bestCustom.fieldKey,
          label: bestCustom.label,
          value: entry.value,
          category: 'custom',
        });
      }
    }
  }

  return suggestions;
}

export function isMiddleInitialField(element: Element): boolean {
  if (element instanceof HTMLInputElement && element.maxLength === 1) {
    return true;
  }
  const combined = [
    extractLabelText(element),
    element.getAttribute('name') || '',
    element.getAttribute('id') || '',
    element.getAttribute('placeholder') || '',
  ]
    .filter(Boolean)
    .join(' ');
  const norm = normalizePhrase(combined);
  return /\bmiddle\s+initial\b|\binitial\b|\bmi\b/.test(norm);
}

export function resolveProfileSuggestionsForElement(
  element: Element,
  profileFields: readonly ProfileFieldEntry[],
  rules?: Partial<ExclusionRules>,
  classificationOverride?: FieldClassification | null
): { classification: FieldClassification; suggestions: ProfileSuggestion[] } | null {
  if (profileFields.length === 0) return null;
  const hasSavedCustom = profileFields.some((f) => f.isCustom);
  const hasSavedManualOnly = profileFields.some((f) => MANUAL_ONLY_FIELD_KEYS.has(f.fieldKey));
  const classification =
    classificationOverride !== undefined
      ? classificationOverride
      : classifyElement(element, {
          rules,
          allowCustom: hasSavedCustom,
          allowManualOnly: hasSavedManualOnly,
        });
  if (!classification) return null;

  let suggestions = resolveProfileSuggestionsForClassification(classification, profileFields);

  const LINK_KEYS = new Set([
    'linkedin',
    'github',
    'twitter',
    'instagram',
    'facebook',
    'discord',
    'website',
  ]);
  if (suggestions.length > 0) {
    const inputType =
      element instanceof HTMLInputElement
        ? (element.getAttribute('type') || element.type || 'text').toLowerCase()
        : element.tagName.toLowerCase();
    const maxLength =
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element.maxLength > 0
          ? element.maxLength
          : undefined
        : undefined;
    const hints = {
      inputType,
      name: (element.getAttribute('name') || '').trim(),
      label: extractLabelText(element),
      placeholder: (element.getAttribute('placeholder') || '').trim(),
      pattern: (element.getAttribute('pattern') || '').trim(),
      maxLength,
    };
    const wantsMiddleInitial =
      classification.fieldKey === 'middleName' && isMiddleInitialField(element);
    const adapted: ProfileSuggestion[] = [];
    for (const s of suggestions) {
      if (s.fieldKey === 'middleName' && wantsMiddleInitial) {
        const ch = s.value.trim().charAt(0).toUpperCase();
        if (ch) adapted.push({ ...s, value: ch });
        continue;
      }
      if (s.fieldKey === 'dateOfBirth') {
        const formatted = formatDateForTarget(s.value, hints);
        // Gate 6 / DOB: if the target field has no clue for an ambiguous date, do not guess/fill it
        if (!formatted) continue;
        adapted.push({ ...s, value: formatted });
        continue;
      }
      if (!LINK_KEYS.has(s.fieldKey) && !s.fieldKey.includes('url') && !s.fieldKey.includes('link')) {
        adapted.push(s);
        continue;
      }
      const norm = normalizeLink(s.fieldKey, s.value);
      if (!norm) {
        adapted.push(s);
        continue;
      }
      adapted.push({ ...s, value: formatLinkForTarget(norm, hints) });
    }
    suggestions = adapted;
  }

  // If element is a <select>, filter suggestions to ones that match a real <option>
  if (element instanceof HTMLSelectElement && suggestions.length > 0) {
    const matched: ProfileSuggestion[] = [];
    for (const s of suggestions) {
      const optVal = matchSelectOptionValue(element, s.value);
      if (optVal !== null) {
        const opt = Array.from(element.options).find((o) => o.value === optVal);
        matched.push({
          ...s,
          value: opt?.textContent?.trim() || s.value,
        });
      }
    }
    suggestions = matched;
  }

  if (suggestions.length === 0) return null;
  return { classification, suggestions };
}

function normalizeSelectString(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchSelectOptionValue(
  select: HTMLSelectElement,
  desiredValue: string
): string | null {
  const desired = desiredValue.trim();
  if (!desired) return null;
  const desiredLower = desired.toLowerCase();
  const desiredNorm = normalizeSelectString(desired);
  const options = Array.from(select.options).filter((o) => !o.disabled);

  for (const opt of options) {
    if (opt.value.trim().toLowerCase() === desiredLower) {
      return opt.value;
    }
  }

  for (const opt of options) {
    if ((opt.textContent ?? '').trim().toLowerCase() === desiredLower) {
      return opt.value;
    }
  }

  const aliasGroup = ALIAS_TO_GROUP.get(desiredNorm) ?? MONTH_ALIAS_TO_GROUP.get(desiredNorm);
  if (aliasGroup) {
    for (const opt of options) {
      const valNorm = normalizeSelectString(opt.value);
      const txtNorm = normalizeSelectString(opt.textContent ?? '');
      if (aliasGroup.has(valNorm) || aliasGroup.has(txtNorm)) {
        return opt.value;
      }
    }
  }

  if (/^\d{1,4}$/.test(desiredNorm)) {
    const desiredNum = Number.parseInt(desiredNorm, 10);
    for (const opt of options) {
      const valTrim = opt.value.trim();
      const txtTrim = (opt.textContent ?? '').trim();
      if (/^\d{1,4}$/.test(valTrim) && Number.parseInt(valTrim, 10) === desiredNum) {
        return opt.value;
      }
      if (/^\d{1,4}$/.test(txtTrim) && Number.parseInt(txtTrim, 10) === desiredNum) {
        return opt.value;
      }
    }
  }

  if (desiredNorm.length >= 2) {
    for (const opt of options) {
      if (!opt.value.trim()) continue;
      const valNorm = normalizeSelectString(opt.value);
      const txtNorm = normalizeSelectString(opt.textContent ?? '');
      if (
        valNorm === desiredNorm ||
        txtNorm === desiredNorm ||
        txtNorm.startsWith(`${desiredNorm} `) ||
        txtNorm.includes(desiredNorm) ||
        (txtNorm.length >= 3 && desiredNorm.includes(txtNorm))
      ) {
        return opt.value;
      }
    }
  }

  return null;
}
