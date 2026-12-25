import { extractLabelText, isLikelyDynamicId } from './fingerprint';
import {
  formatDateForTarget,
  formatLinkForTarget,
  normalizeDateOfBirth,
  normalizeLink,
} from './normalizer';
import { checkSensitiveField, isSensitiveValue } from './sensitiveGuard';
import type { ExclusionRules, ProfileCategory, ProfileFieldEntry } from './types';

export type CanonicalFieldKey =
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'parentName'
  | 'dateOfBirth'
  | 'dobDay'
  | 'dobMonth'
  | 'dobYear'
  | 'username'
  | 'email'
  | 'phone'
  | 'addressLine1'
  | 'addressLine2'
  | 'city'
  | 'state'
  | 'postalCode'
  | 'country'
  | 'company'
  | 'jobTitle'
  | 'yearsExperience'
  | 'university'
  | 'degree'
  | 'graduationYear'
  | 'noticePeriod'
  | 'salaryExpectation'
  | 'workAuthorization'
  | 'skills'
  | 'bio'
  | 'github'
  | 'linkedin'
  | 'twitter'
  | 'instagram'
  | 'facebook'
  | 'website';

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

const CANONICAL_RULES: CanonicalRule[] = [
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
    negativeTokens: ['last', 'family', 'sur', 'company', 'business', 'middle', 'card', 'parent', 'father', 'mother', 'guardian', 'dad', 'mom'],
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
    negativeTokens: ['first', 'given', 'company', 'business', 'middle', 'card', 'parent', 'father', 'mother', 'guardian', 'dad', 'mom'],
  },
  {
    key: 'fullName',
    label: 'Full Name',
    category: 'identity',
    autocomplete: ['name'],
    exactPhrases: ['full name', 'fullname', 'applicant name', 'candidate name', 'contact name', 'name'],
    tokenSets: [
      ['full', 'name'],
      ['applicant', 'name'],
      ['candidate', 'name'],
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
      'parent',
      'father',
      'mother',
      'guardian',
      'dad',
      'mom',
      'user',
      'username',
      'nick',
      'company',
      'org',
      'organization',
      'business',
      'employer',
      'school',
      'university',
      'college',
      'project',
      'product',
      'file',
      'card',
      'cardholder',
      'bank',
      'domain',
      'site',
      'street',
      'city',
      'country',
      'referral',
      'referrer',
      'emergency',
      'reference',
      'manager',
      'supervisor',
    ],
  },
  {
    key: 'parentName',
    label: 'Parent / Guardian Name',
    category: 'identity',
    autocomplete: [],
    exactPhrases: [
      'parent name',
      'father name',
      'fathers name',
      'mother name',
      'mothers name',
      'guardian name',
      'parent guardian name',
      'parent or guardian',
      'father s name',
      'mother s name',
    ],
    tokenSets: [
      ['parent', 'name'],
      ['father', 'name'],
      ['fathers', 'name'],
      ['mother', 'name'],
      ['mothers', 'name'],
      ['guardian', 'name'],
    ],
    singleTokens: ['fathername', 'mothername', 'parentname', 'guardianname'],
    negativeTokens: ['phone', 'email', 'mobile', 'occupation', 'income', 'address', 'number'],
  },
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
  {
    key: 'username',
    label: 'Username',
    category: 'identity',
    autocomplete: ['username'],
    exactPhrases: ['username', 'user name', 'user id', 'login name', 'display name', 'nickname'],
    tokenSets: [
      ['user', 'name'],
      ['display', 'name'],
    ],
    singleTokens: ['username', 'nickname'],
    negativeTokens: [
      'discord',
      'twitter',
      'x',
      'github',
      'linkedin',
      'instagram',
      'insta',
      'ig',
      'facebook',
      'fb',
      'slack',
      'telegram',
    ],
  },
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
    ],
    tokenSets: [
      ['email', 'address'],
      ['e', 'mail'],
      ['mail', 'address'],
    ],
    singleTokens: ['email'],
    inputTypes: ['email'],
    negativeTokens: ['subject', 'body', 'message', 'marketing', 'newsletter'],
  },
  {
    key: 'phone',
    label: 'Phone',
    category: 'contact',
    autocomplete: ['tel', 'tel-national'],
    exactPhrases: ['phone', 'phone number', 'mobile', 'mobile number', 'telephone', 'cell phone', 'whatsapp'],
    tokenSets: [
      ['phone', 'number'],
      ['mobile', 'number'],
      ['contact', 'number'],
      ['tel', 'number'],
    ],
    singleTokens: ['phone', 'mobile', 'telephone', 'cellphone', 'whatsapp'],
    inputTypes: ['tel'],
    negativeTokens: ['country', 'extension', 'ext', 'pin', 'otp', 'verification', 'emergency', 'reference', 'company', 'office'],
  },
  {
    key: 'addressLine1',
    label: 'Street Address',
    category: 'location',
    autocomplete: ['street-address', 'address-line1'],
    exactPhrases: ['street address', 'address line 1', 'address 1', 'mailing address', 'home address', 'address'],
    tokenSets: [
      ['street', 'address'],
      ['address', 'line', '1'],
      ['address', '1'],
      ['home', 'address'],
      ['mailing', 'address'],
    ],
    singleTokens: ['street'],
    negativeTokens: ['email', 'mail', 'ip', 'mac', 'wallet', 'line2', '2', 'apt', 'suite', 'web', 'url'],
    allowTextarea: true,
  },
  {
    key: 'addressLine2',
    label: 'Address Line 2',
    category: 'location',
    autocomplete: ['address-line2'],
    exactPhrases: ['address line 2', 'address 2', 'apartment', 'suite', 'apt suite', 'unit'],
    tokenSets: [
      ['address', 'line', '2'],
      ['address', '2'],
      ['apt', 'suite'],
    ],
    singleTokens: ['apartment', 'suite', 'address2', 'addr2'],
    negativeTokens: ['email', 'phone'],
  },
  {
    key: 'city',
    label: 'City',
    category: 'location',
    autocomplete: ['address-level2'],
    exactPhrases: ['city', 'town', 'city town', 'municipality', 'locality', 'current city'],
    tokenSets: [
      ['current', 'city'],
      ['home', 'city'],
    ],
    singleTokens: ['city', 'town', 'locality'],
    negativeTokens: ['country', 'state', 'zip', 'postal', 'university'],
  },
  {
    key: 'state',
    label: 'State / Province',
    category: 'location',
    autocomplete: ['address-level1'],
    exactPhrases: ['state', 'province', 'state province', 'region', 'county'],
    tokenSets: [
      ['state', 'province'],
      ['state', 'region'],
    ],
    singleTokens: ['state', 'province', 'region'],
    negativeTokens: ['country', 'united', 'status', 'statement', 'estate'],
  },
  {
    key: 'postalCode',
    label: 'Postal / ZIP Code',
    category: 'location',
    autocomplete: ['postal-code'],
    exactPhrases: ['zip', 'zip code', 'zipcode', 'postal code', 'postalcode', 'postcode'],
    tokenSets: [
      ['zip', 'code'],
      ['postal', 'code'],
      ['post', 'code'],
    ],
    singleTokens: ['zip', 'zipcode', 'postcode', 'postalcode', 'postal'],
    negativeTokens: ['country', 'phone', 'promo', 'coupon', 'otp', 'referral', 'security', 'verification'],
  },
  {
    key: 'country',
    label: 'Country',
    category: 'location',
    autocomplete: ['country', 'country-name'],
    exactPhrases: ['country', 'country name', 'country region', 'nation', 'nationality'],
    tokenSets: [
      ['country', 'region'],
      ['country', 'name'],
      ['country', 'residence'],
    ],
    singleTokens: ['country', 'nation', 'nationality'],
    negativeTokens: ['code', 'dial', 'phone', 'calling'],
  },
  {
    key: 'company',
    label: 'Company',
    category: 'work',
    autocomplete: ['organization'],
    exactPhrases: ['company', 'company name', 'organization', 'organisation', 'employer', 'current company'],
    tokenSets: [
      ['company', 'name'],
      ['current', 'company'],
      ['current', 'employer'],
      ['organization', 'name'],
    ],
    singleTokens: ['company', 'organization', 'organisation', 'employer', 'workplace'],
    negativeTokens: [
      'email',
      'phone',
      'url',
      'website',
      'size',
      'address',
      'country',
      'linkedin',
      'github',
      'twitter',
      'instagram',
      'facebook',
      'profile',
      'handle',
      'link',
    ],
  },
  {
    key: 'jobTitle',
    label: 'Job Title',
    category: 'work',
    autocomplete: ['organization-title'],
    exactPhrases: [
      'job title',
      'current title',
      'role',
      'position',
      'occupation',
      'designation',
      'experience level',
      'role level',
    ],
    tokenSets: [
      ['job', 'title'],
      ['current', 'title'],
      ['current', 'role'],
      ['job', 'role'],
      ['experience', 'level'],
      ['role', 'level'],
    ],
    singleTokens: ['jobtitle', 'occupation', 'designation'],
    negativeTokens: ['post', 'article', 'project', 'page', 'book'],
  },
  {
    key: 'yearsExperience',
    label: 'Years of Experience',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['years of experience', 'years experience', 'total experience', 'work experience years'],
    tokenSets: [
      ['years', 'experience'],
      ['total', 'experience'],
      ['experience', 'years'],
    ],
    singleTokens: ['yoe'],
    negativeTokens: ['level'],
  },
  {
    key: 'university',
    label: 'University / School',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['university', 'college', 'school', 'institution', 'alma mater'],
    tokenSets: [
      ['university', 'name'],
      ['school', 'name'],
      ['college', 'name'],
    ],
    singleTokens: ['university', 'college', 'school', 'institution'],
    negativeTokens: ['email', 'high'],
  },
  {
    key: 'degree',
    label: 'Degree',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['degree', 'major', 'field of study', 'qualification', 'education level'],
    tokenSets: [
      ['field', 'study'],
      ['education', 'level'],
      ['highest', 'degree'],
    ],
    singleTokens: ['degree', 'major', 'qualification'],
    negativeTokens: ['year', 'date'],
  },
  {
    key: 'graduationYear',
    label: 'Graduation Year',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['graduation year', 'grad year', 'year graduated', 'class of'],
    tokenSets: [
      ['graduation', 'year'],
      ['grad', 'year'],
      ['year', 'graduated'],
    ],
    negativeTokens: ['birth', 'dob'],
  },
  {
    key: 'noticePeriod',
    label: 'Notice Period',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['notice period', 'availability', 'available start', 'start date'],
    tokenSets: [
      ['notice', 'period'],
      ['earliest', 'start'],
    ],
  },
  {
    key: 'salaryExpectation',
    label: 'Expected Salary',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['salary expectation', 'expected salary', 'desired salary', 'expected ctc', 'compensation'],
    tokenSets: [
      ['expected', 'salary'],
      ['desired', 'salary'],
      ['salary', 'expectation'],
      ['expected', 'ctc'],
      ['desired', 'compensation'],
    ],
  },
  {
    key: 'workAuthorization',
    label: 'Work Authorization',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['work authorization', 'visa status', 'sponsorship', 'authorized to work'],
    tokenSets: [
      ['work', 'authorization'],
      ['visa', 'status'],
      ['require', 'sponsorship'],
    ],
  },
  {
    key: 'skills',
    label: 'Skills',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['skills', 'key skills', 'technical skills', 'tech stack'],
    tokenSets: [
      ['technical', 'skills'],
      ['key', 'skills'],
      ['tech', 'stack'],
    ],
    singleTokens: ['skills'],
    allowTextarea: true,
  },
  {
    key: 'bio',
    label: 'Bio / About',
    category: 'work',
    autocomplete: [],
    exactPhrases: ['bio', 'about me', 'about yourself', 'short bio', 'professional summary'],
    tokenSets: [
      ['about', 'yourself'],
      ['about', 'me'],
      ['short', 'bio'],
      ['professional', 'summary'],
    ],
    singleTokens: ['bio', 'biography'],
    allowTextarea: true,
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
      ['code', 'profile'],
      ['git', 'profile'],
    ],
    singleTokens: ['github'],
    negativeTokens: ['company', 'org', 'organization', 'repo', 'repository', 'issue', 'pr'],
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    category: 'links',
    autocomplete: [],
    exactPhrases: [
      'linkedin',
      'linkedin url',
      'linkedin profile',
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
    negativeTokens: ['company', 'employer', 'organization'],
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
    negativeTokens: ['company', 'brand'],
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
    negativeTokens: ['company', 'brand', 'business'],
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
    negativeTokens: ['company', 'brand', 'business', 'ad', 'pixel'],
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
      'portfolio link',
      'personal website',
      'personal site',
      'personal url',
      'homepage',
      'blog url',
    ],
    tokenSets: [
      ['portfolio', 'url'],
      ['portfolio', 'link'],
      ['portfolio', 'site'],
      ['personal', 'website'],
      ['website', 'url'],
      ['personal', 'site'],
      ['personal', 'url'],
      ['web', 'site'],
    ],
    singleTokens: ['website', 'portfolio', 'homepage'],
    inputTypes: ['url'],
    negativeTokens: [
      'github',
      'linkedin',
      'twitter',
      'instagram',
      'insta',
      'ig',
      'facebook',
      'fb',
      'company',
      'employer',
      'organization',
      'business',
      'referral',
      'webhook',
      'callback',
      'redirect',
    ],
  },
];

const CANONICAL_BY_KEY = new Map<string, CanonicalRule>(CANONICAL_RULES.map((r) => [r.key, r]));

export const CANONICAL_FIELD_DEFINITIONS: ReadonlyArray<{
  key: CanonicalFieldKey;
  label: string;
  category: ProfileCategory;
}> = CANONICAL_RULES.filter((r) => !r.derivedOnly).map(({ key, label, category }) => ({
  key,
  label,
  category,
}));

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

/** Collapse common split brand tokens before stop-word filtering (Linked_In → linkedin). */
function collapseBrandTokens(text: string): string {
  return text
    .replace(/\blinked[\s_-]*ins?\b/gi, 'linkedin')
    .replace(/\bgit[\s_-]*hubs?\b/gi, 'github')
    .replace(/\binsta[\s_-]*grams?\b/gi, 'instagram')
    .replace(/\bface[\s_-]*books?\b/gi, 'facebook')
    .replace(/\byou[\s_-]*tubes?\b/gi, 'youtube')
    .replace(/\bweb[\s_-]*sites?\b/gi, 'website');
}

export function tokenizeSignal(raw: string): string[] {
  if (!raw) return [];
  const expanded = collapseBrandTokens(
    raw
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .toLowerCase()
      .trim()
  );

  if (!expanded) return [];
  return expanded
    .split(/\s+/)
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}

function normalizePhrase(raw: string): string {
  return collapseBrandTokens(
    raw
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
  );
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

  if (phrase && rule.exactPhrases.some((p) => phrase === p || phrase.includes(p))) {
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

export function classifyElement(
  element: Element,
  options?: { rules?: Partial<ExclusionRules>; allowCustom?: boolean }
): FieldClassification | null {
  if (checkSensitiveField(element, options?.rules).blocked) {
    return null;
  }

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

  // Tier 1: Gold-standard HTML autocomplete token match
  if (autocompleteTokens.length > 0) {
    for (const rule of CANONICAL_RULES) {
      if (isTextareaOrRich && !rule.allowTextarea) continue;
      if (rule.autocomplete.some((t) => autocompleteTokens.includes(t))) {
        return {
          fieldKey: rule.key,
          label: rule.label,
          category: rule.category,
          confidence: 1,
          isCustom: false,
          tokens: tokenizeSignal(`${label} ${name}`),
        };
      }
    }
  }

  const signals: Array<{ phrase: string; tokens: string[]; weight: number }> = [
    { phrase: normalizePhrase(label), tokens: tokenizeSignal(label), weight: 1.6 },
    { phrase: normalizePhrase(name), tokens: tokenizeSignal(name), weight: 1.4 },
    { phrase: normalizePhrase(placeholder), tokens: tokenizeSignal(placeholder), weight: 1.1 },
    { phrase: normalizePhrase(stableId), tokens: tokenizeSignal(stableId), weight: 1.0 },
    { phrase: normalizePhrase(legend), tokens: tokenizeSignal(legend), weight: 0.4 },
  ];

  // Combine all tokens across label/name/placeholder/id for cross-signal pair checks
  const combinedTokens = Array.from(
    new Set(signals.slice(0, 4).flatMap((s) => s.tokens))
  );
  const combinedTokenSet = new Set(combinedTokens);

  let bestRule: CanonicalRule | null = null;
  let bestScore = 0;

  for (const rule of CANONICAL_RULES) {
    if (isTextareaOrRich && !rule.allowTextarea) continue;

    let score = 0;
    let blockedByNegative = false;

    if (rule.negativeTokens?.some((neg) => combinedTokenSet.has(neg))) {
      // Only allow override if label or name itself strongly matches exact phrase without negative
      const labelHasNeg = rule.negativeTokens.some((neg) => signals[0]!.tokens.includes(neg));
      const nameHasNeg = rule.negativeTokens.some((neg) => signals[1]!.tokens.includes(neg));
      if (labelHasNeg || nameHasNeg) {
        blockedByNegative = true;
      }
    }

    if (blockedByNegative) continue;

    for (const sig of signals) {
      const s = scoreSignalAgainstRule(sig.phrase, sig.tokens, rule, sig.weight);
      if (s > 0) {
        score += s;
      } else if (s < 0) {
        score += s;
      }
    }

    if (rule.inputTypes?.includes(inputType)) {
      score += inputType === 'url' ? 0.9 : 2.6;
    }

    // Placeholder host hints (e.g. "Profile URL" + https://github.com/username)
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
      rule.key === 'twitter' &&
      (placeholderHost.includes('twitter.com') ||
        placeholderHost.includes('x.com') ||
        (placeholder.includes('@') &&
          !placeholderHost.includes('instagram') &&
          !placeholderHost.includes('discord') &&
          !placeholderHost.includes('.')))
    ) {
      score += 0.8;
    }
    if (
      rule.key === 'website' &&
      /https?:\/\//i.test(placeholder) &&
      !placeholderHost.includes('github.com') &&
      !placeholderHost.includes('linkedin.com') &&
      !placeholderHost.includes('twitter.com') &&
      !placeholderHost.includes('x.com') &&
      !placeholderHost.includes('instagram.com') &&
      !placeholderHost.includes('facebook.com')
    ) {
      score += 0.6;
    }

    // Special disambiguation: plain "name" in label/name with no modifiers -> fullName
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

  if (bestRule && bestScore >= 2.2) {
    return {
      fieldKey: bestRule.key,
      label: bestRule.label,
      category: bestRule.category,
      confidence: Math.min(1, Number((bestScore / 5).toFixed(2))),
      isCustom: false,
      tokens: combinedTokens,
    };
  }

  // Tier 2: Custom long-tail semantic key for clearly labeled inputs & selects
  if (options?.allowCustom !== false && !isTextareaOrRich) {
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

export function isValidProfileValue(
  fieldKey: string,
  rawValue: string,
  isCustom = false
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
      const digits = value.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15 && value.length <= 28;
    }
    case 'firstName':
    case 'lastName':
      return value.length >= 1 && value.length <= 40 && !/[\r\n]/.test(value) && value.split(/\s+/).length <= 3;
    case 'fullName':
    case 'parentName':
      return value.length >= 2 && value.length <= 80 && !/[\r\n]/.test(value);
    case 'dateOfBirth':
      return normalizeDateOfBirth(value) !== null;
    case 'dobDay':
    case 'dobMonth':
    case 'dobYear':
      // Split DOB parts are derived dynamically from dateOfBirth and never saved standalone.
      return false;
    case 'postalCode':
      return value.length >= 3 && value.length <= 12 && /^[a-zA-Z0-9\s-]+$/.test(value);
    case 'graduationYear':
      return /^(19[5-9]\d|20[0-4]\d)$/.test(value);
    case 'github':
    case 'twitter':
    case 'instagram':
    case 'facebook':
      return value.length >= 2 && value.length <= 160 && !/\s/.test(value);
    case 'linkedin':
      return value.length >= 3 && value.length <= 200 && !/\s/.test(value);
    case 'website':
      return (
        value.length >= 4 &&
        value.length <= 200 &&
        !/\s/.test(value) &&
        /^(https?:\/\/)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(value)
      );
    case 'bio':
      // Long free-text stays draft-only (baseline B2). Short blurbs may still be queued.
      return value.length >= 2 && value.length <= 200 && !/[\r\n]/.test(value);
    case 'skills':
      return value.length >= 2 && value.length <= 400;
    default:
      return value.length >= 1 && value.length <= 180 && !/[\r\n]/.test(value);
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

  // 1 & 2. Direct exact key match + recency-aware derived name resolution (fullName <-> firstName + lastName)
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
    const fullEntries = byKey.get('fullName')?.values ?? [];
    const fullTopUpdatedAt = fullEntries[0]?.updatedAt ?? 0;
    const derivedNewer = fullTopUpdatedAt > directTopUpdatedAt;

    const pushDerivedSplit = () => {
      for (const entry of fullEntries) {
        const parts = entry.value.trim().split(/\s+/);
        if (parts.length >= 2) {
          const derivedVal =
            classification.fieldKey === 'firstName' ? parts[0]! : parts.slice(1).join(' ');
          pushUnique({
            fieldKey: classification.fieldKey,
            label: classification.label,
            value: derivedVal,
            category: 'identity',
            derived: true,
          });
        }
      }
    };

    if (derivedNewer) {
      pushDerivedSplit();
      pushDirect();
    } else {
      pushDirect();
      pushDerivedSplit();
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

  // 3. Fuzzy Jaccard match against learned custom fields
  if (classification.isCustom && suggestions.length === 0 && classification.tokens.length > 0) {
    let bestCustom: ProfileFieldEntry | null = null;
    let bestSim = 0;

    for (const field of profileFields) {
      if (!field.isCustom || field.values.length === 0) continue;
      const fieldTokens = field.tokens.length > 0 ? field.tokens : canonicalizeCustomTokens(tokenizeSignal(field.label));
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

export function resolveProfileSuggestionsForElement(
  element: Element,
  profileFields: readonly ProfileFieldEntry[],
  rules?: Partial<ExclusionRules>
): { classification: FieldClassification; suggestions: ProfileSuggestion[] } | null {
  if (profileFields.length === 0) return null;
  const classification = classifyElement(element, { rules, allowCustom: true });
  if (!classification) return null;

  let suggestions = resolveProfileSuggestionsForClassification(classification, profileFields);

  // Adapt link suggestions to what the target element asks for (full URL, path, username/handle, maxlength)
  const LINK_KEYS = new Set(['linkedin', 'github', 'twitter', 'instagram', 'facebook', 'website']);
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
    suggestions = suggestions.map((s) => {
      if (s.fieldKey === 'dateOfBirth') {
        return { ...s, value: formatDateForTarget(s.value, hints) };
      }
      if (!LINK_KEYS.has(s.fieldKey) && !s.fieldKey.includes('url') && !s.fieldKey.includes('link')) {
        return s;
      }
      const norm = normalizeLink(s.fieldKey, s.value);
      if (!norm) return s;
      return { ...s, value: formatLinkForTarget(norm, hints) };
    });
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

  // 1. Exact value match (case-insensitive)
  for (const opt of options) {
    if (opt.value.trim().toLowerCase() === desiredLower) {
      return opt.value;
    }
  }

  // 2. Exact visible label match (case-insensitive)
  for (const opt of options) {
    if ((opt.textContent ?? '').trim().toLowerCase() === desiredLower) {
      return opt.value;
    }
  }

  // 3. Country/region & month alias match (e.g. "Pakistan" <-> "PK", "05" <-> "May" <-> "5")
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

  // 3b. Numeric equality for day/year dropdowns ("05" <-> "5", "14" <-> "14")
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

  // 4. Normalized prefix/substring match (skip placeholder empty values)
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
