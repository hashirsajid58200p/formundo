/**
 * Pure value normalizers for profile learning / autofill.
 * Phase 1 ships the module; Phase 3 wires it into learn + restore paths.
 */

export type LinkNetwork =
  | 'linkedin'
  | 'github'
  | 'twitter'
  | 'instagram'
  | 'facebook'
  | 'discord'
  | 'website'
  | 'unknown';

export type LinkOutputFormat = 'canonicalUrl' | 'pathForm' | 'handle' | 'handleWithAt' | 'bareDomain';

export interface NormalizedLink {
  network: LinkNetwork;
  raw: string;
  /** https://www.linkedin.com/in/handle (or equivalent) */
  canonicalUrl: string;
  /** Username / slug without @ */
  handle: string;
  /** Network-specific path form, e.g. in/handle or handle */
  pathForm: string;
  /** @handle (useful for X/Twitter) */
  handleWithAt: string;
  /** host without www, e.g. linkedin.com */
  bareDomain: string;
}

export interface LinkTargetHints {
  inputType?: string;
  name?: string;
  label?: string;
  placeholder?: string;
  maxLength?: number;
  pattern?: string;
}

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'ref_url',
  'si',
  's',
  'source',
  'igshid',
  'igsh',
  'mibextid',
]);

function trimValue(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function stripTrackingParams(url: URL): void {
  const keys = Array.from(url.searchParams.keys());
  for (const key of keys) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
}

function ensureUrl(raw: string): URL | null {
  const trimmed = trimValue(raw);
  if (!trimmed) return null;
  // Names like "Hashir Sajid" must never become https://hashir%20sajid
  if (/\s/.test(trimmed)) return null;
  const candidates = [trimmed];
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    candidates.unshift(`https://${trimmed}`);
  }
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (/\s|%20/i.test(url.hostname)) return null;
      if (!url.hostname.includes('.') && !url.hostname.includes('localhost')) {
        // Bare words without a TLD are not link hosts (unless caller passes a scheme+path network hint).
        if (!trimmed.includes('/') && !trimmed.includes('.')) return null;
      }
      return url;
    } catch {
      // try next
    }
  }
  return null;
}

function firstPathSegment(pathname: string): string {
  return pathname
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean)[0] ?? '';
}

function linkedInHandle(pathname: string): string {
  const parts = pathname
    .split('/')
    .map((p) => decodeURIComponent(p).trim())
    .filter(Boolean);
  const inIdx = parts.findIndex((p) => p.toLowerCase() === 'in' || p.toLowerCase() === 'pub');
  if (inIdx >= 0 && parts[inIdx + 1]) {
    return parts[inIdx + 1]!.replace(/\/+$/, '');
  }
  return parts[0] ?? '';
}

function githubHandle(pathname: string): string {
  const seg = firstPathSegment(pathname);
  if (!seg || ['features', 'topics', 'collections', 'events', 'sponsors', 'settings', 'login', 'join'].includes(seg.toLowerCase())) {
    return '';
  }
  return seg;
}

function twitterHandle(pathname: string): string {
  const seg = firstPathSegment(pathname).replace(/^@/, '');
  if (!seg || ['home', 'explore', 'search', 'i', 'intent', 'share', 'login', 'signup'].includes(seg.toLowerCase())) {
    return '';
  }
  return seg;
}

function instagramHandle(pathname: string): string {
  const seg = firstPathSegment(pathname).replace(/^@/, '');
  if (
    !seg ||
    ['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'direct', 'tv', 'about', 'legal'].includes(
      seg.toLowerCase()
    )
  ) {
    return '';
  }
  return seg;
}

function facebookHandle(url: URL): string {
  const seg = firstPathSegment(url.pathname).replace(/^@/, '');
  if (!seg) return '';
  if (seg.toLowerCase() === 'profile.php') {
    const id = url.searchParams.get('id')?.trim();
    return id ? `profile.php?id=${id}` : '';
  }
  if (
    ['sharer', 'share', 'share.php', 'login', 'login.php', 'groups', 'events', 'watch', 'marketplace', 'help', 'policies'].includes(
      seg.toLowerCase()
    )
  ) {
    return '';
  }
  return seg;
}

function hostWithoutWww(hostname: string): string {
  return hostname.replace(/^(www|m|mobile)\./i, '').toLowerCase();
}

function detectNetworkFromFieldKey(fieldKey: string): LinkNetwork | null {
  const key = fieldKey.toLowerCase();
  if (key === 'linkedin' || key.includes('linkedin')) return 'linkedin';
  if (key === 'github' || key.includes('github')) return 'github';
  if (key === 'twitter' || key === 'x' || key.includes('twitter')) return 'twitter';
  if (key === 'instagram' || key.includes('instagram')) return 'instagram';
  if (key === 'facebook' || key.includes('facebook')) return 'facebook';
  if (key === 'discord' || key.includes('discord')) return 'discord';
  if (key === 'website' || key.includes('website') || key.includes('portfolio')) return 'website';
  return null;
}

function detectNetworkFromHost(hostname: string): LinkNetwork {
  const host = hostWithoutWww(hostname);
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  if (
    host === 'twitter.com' ||
    host === 'x.com' ||
    host.endsWith('.twitter.com') ||
    host.endsWith('.x.com')
  ) {
    return 'twitter';
  }
  if (
    host === 'instagram.com' ||
    host === 'instagr.am' ||
    host.endsWith('.instagram.com')
  ) {
    return 'instagram';
  }
  if (
    host === 'facebook.com' ||
    host === 'fb.com' ||
    host.endsWith('.facebook.com')
  ) {
    return 'facebook';
  }
  if (
    host === 'discord.com' ||
    host === 'discordapp.com' ||
    host === 'discord.gg' ||
    host.endsWith('.discord.com')
  ) {
    return 'discord';
  }
  return 'website';
}

const VALID_PLATFORM_HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,38}[A-Za-z0-9])?(?:#\d{4})?$/;

function looksLikeExplicitUrl(raw: string): boolean {
  if (raw.startsWith('@') || /^in\/[A-Za-z0-9._-]+$/i.test(raw)) return false;
  if (/^https?:\/\//i.test(raw) || /^(?:www|m|mobile)\./i.test(raw)) return true;
  if (raw.includes('/')) return true;
  return false;
}

function discordHandle(pathname: string): string {
  const parts = pathname
    .split('/')
    .map((p) => decodeURIComponent(p).trim())
    .filter(Boolean);
  if (parts[0]?.toLowerCase() === 'users' && parts[1]) {
    return parts[1];
  }
  return parts[0] ?? '';
}

function buildNormalized(
  network: LinkNetwork,
  raw: string,
  handle: string,
  canonicalUrl: string,
  pathForm: string,
  bareDomain: string
): NormalizedLink {
  return {
    network,
    raw,
    handle,
    canonicalUrl,
    pathForm,
    handleWithAt: handle ? `@${handle}` : '',
    bareDomain,
  };
}

/**
 * Normalize a social/website value into canonical forms.
 * Accepts messy inputs: missing scheme, tracking params, @handles, bare usernames.
 */
export function normalizeLink(fieldKey: string, value: string): NormalizedLink | null {
  const raw = trimValue(value);
  if (!raw || /\s/.test(raw)) return null;

  const hinted = detectNetworkFromFieldKey(fieldKey);
  const isSpecificPlatform = Boolean(hinted && hinted !== 'website' && hinted !== 'unknown');

  // For specific social platforms, only treat as a URL when it looks like a URL (not a dotted handle like kiran.design or @sofia.creates)
  const shouldParseAsUrl = !isSpecificPlatform || looksLikeExplicitUrl(raw);
  const asUrl = shouldParseAsUrl ? ensureUrl(raw.replace(/^@/, '')) : null;

  // Bare handle / path without a parseable host
  if (!asUrl) {
    if (!isSpecificPlatform || !hinted) return null;
    const handle = raw.replace(/^@/, '').replace(/^in\//i, '').split(/[/?#]/)[0] ?? '';
    if (!handle || !VALID_PLATFORM_HANDLE_RE.test(handle)) return null;
    if (hinted === 'linkedin') {
      return buildNormalized(
        'linkedin',
        raw,
        handle,
        `https://www.linkedin.com/in/${handle}`,
        `in/${handle}`,
        'linkedin.com'
      );
    }
    if (hinted === 'github') {
      return buildNormalized(
        'github',
        raw,
        handle,
        `https://github.com/${handle}`,
        handle,
        'github.com'
      );
    }
    if (hinted === 'twitter') {
      return buildNormalized(
        'twitter',
        raw,
        handle,
        `https://x.com/${handle}`,
        handle,
        'x.com'
      );
    }
    if (hinted === 'instagram') {
      return buildNormalized(
        'instagram',
        raw,
        handle,
        `https://www.instagram.com/${handle}`,
        handle,
        'instagram.com'
      );
    }
    if (hinted === 'facebook') {
      return buildNormalized(
        'facebook',
        raw,
        handle,
        `https://www.facebook.com/${handle}`,
        handle,
        'facebook.com'
      );
    }
    if (hinted === 'discord') {
      return buildNormalized('discord', raw, handle, handle, handle, 'discord.com');
    }
    return null;
  }

  stripTrackingParams(asUrl);
  asUrl.hash = '';
  const detectedHostNetwork = detectNetworkFromHost(asUrl.hostname);

  // Gate 6: A URL entered in a specific platform field MUST belong to that platform's domain
  if (isSpecificPlatform && hinted && detectedHostNetwork !== hinted) {
    return null;
  }

  const network = hinted && hinted !== 'unknown' ? hinted : detectedHostNetwork;
  const bareDomain = hostWithoutWww(asUrl.hostname);

  if (network === 'linkedin') {
    const handle = linkedInHandle(asUrl.pathname);
    if (!handle) return null;
    return buildNormalized(
      'linkedin',
      raw,
      handle,
      `https://www.linkedin.com/in/${handle}`,
      `in/${handle}`,
      'linkedin.com'
    );
  }

  if (network === 'github') {
    const handle = githubHandle(asUrl.pathname);
    if (!handle) return null;
    return buildNormalized(
      'github',
      raw,
      handle,
      `https://github.com/${handle}`,
      handle,
      'github.com'
    );
  }

  if (network === 'twitter') {
    const handle = twitterHandle(asUrl.pathname);
    if (!handle) return null;
    return buildNormalized(
      'twitter',
      raw,
      handle,
      `https://x.com/${handle}`,
      handle,
      'x.com'
    );
  }

  if (network === 'instagram') {
    const handle = instagramHandle(asUrl.pathname);
    if (!handle) return null;
    return buildNormalized(
      'instagram',
      raw,
      handle,
      `https://www.instagram.com/${handle}`,
      handle,
      'instagram.com'
    );
  }

  if (network === 'facebook') {
    const handle = facebookHandle(asUrl);
    if (!handle) return null;
    const canonical = `https://www.facebook.com/${handle}`;
    return buildNormalized(
      'facebook',
      raw,
      handle,
      canonical,
      handle,
      'facebook.com'
    );
  }

  if (network === 'discord') {
    const handle = discordHandle(asUrl.pathname);
    if (!handle) return null;
    return buildNormalized(
      'discord',
      raw,
      handle,
      `https://discord.com/users/${handle}`,
      handle,
      'discord.com'
    );
  }

  // Generic website: https, strip tracking, prefer no trailing slash
  asUrl.protocol = 'https:';
  if (asUrl.pathname !== '/' && asUrl.pathname.endsWith('/')) {
    asUrl.pathname = asUrl.pathname.replace(/\/+$/, '');
  }
  let canonicalUrl = asUrl.toString();
  if (canonicalUrl.endsWith('/') && (asUrl.pathname === '/' || asUrl.pathname === '')) {
    canonicalUrl = canonicalUrl.slice(0, -1);
  } else if (canonicalUrl.endsWith('/') && !asUrl.search) {
    canonicalUrl = canonicalUrl.slice(0, -1);
  }
  return buildNormalized('website', raw, '', canonicalUrl, asUrl.pathname.replace(/^\//, ''), bareDomain);
}

function inferOutputFormat(hints: LinkTargetHints, network: LinkNetwork): LinkOutputFormat {
  const blob = `${hints.inputType ?? ''} ${hints.name ?? ''} ${hints.label ?? ''} ${hints.placeholder ?? ''}`.toLowerCase();
  const max = hints.maxLength ?? Infinity;

  if (hints.inputType === 'url' || blob.includes('http') || (blob.includes('url') && !blob.includes('username'))) {
    if (max < 40 && network !== 'website') {
      return network === 'linkedin' && max >= 12 ? 'pathForm' : 'handle';
    }
    return 'canonicalUrl';
  }

  // Prefer explicit path placeholders like in/username before generic "username/handle"
  if (network === 'linkedin' && (blob.includes('in/') || blob.includes('path'))) {
    return 'pathForm';
  }

  if (blob.includes('@') || blob.includes('handle') || blob.includes('username')) {
    if (network === 'twitter' || (network === 'instagram' && blob.includes('@'))) {
      return 'handleWithAt';
    }
    return 'handle';
  }

  if (max <= 20) {
    if (network === 'twitter') return 'handleWithAt';
    if (network === 'linkedin') return max >= 12 ? 'pathForm' : 'handle';
    return 'handle';
  }

  if (max <= 32 && network !== 'website') {
    return network === 'linkedin' ? 'pathForm' : 'handle';
  }

  return 'canonicalUrl';
}

/**
 * Pick the best string form of a normalized link for a destination field.
 * Respects maxlength by falling back through path → handle → truncated handle.
 */
export function formatLinkForTarget(normalized: NormalizedLink, hints: LinkTargetHints = {}): string {
  const format = inferOutputFormat(hints, normalized.network);
  let result: string;
  switch (format) {
    case 'handle':
      result = normalized.handle;
      break;
    case 'handleWithAt':
      result = normalized.handleWithAt || `@${normalized.handle}`;
      break;
    case 'pathForm':
      result = normalized.pathForm;
      break;
    case 'bareDomain':
      result = normalized.bareDomain;
      break;
    case 'canonicalUrl':
    default:
      result = normalized.canonicalUrl;
      break;
  }

  const max = hints.maxLength;
  if (max && max > 0 && result.length > max) {
    if (normalized.pathForm && normalized.pathForm.length <= max) return normalized.pathForm;
    if (normalized.handle && normalized.handle.length <= max) return normalized.handle;
    if (normalized.handleWithAt && normalized.handleWithAt.length <= max) {
      return normalized.handleWithAt;
    }
    if (normalized.handle) return normalized.handle.slice(0, max);
    return result.slice(0, max);
  }
  return result;
}

export interface ParsedIsoDate {
  year: number;
  month: number;
  day: number;
  iso: string;
}

export interface DateTargetHints {
  inputType?: string;
  name?: string;
  label?: string;
  placeholder?: string;
  pattern?: string;
  part?: 'full' | 'day' | 'month' | 'year';
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function buildParsedDate(year: number, month: number, day: number): ParsedIsoDate | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  return {
    year,
    month,
    day,
    iso: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

export function detectDateOrderFromHints(
  hints?: DateTargetHints
): 'ymd' | 'dmy' | 'mdy' | null {
  if (!hints) return null;
  if (hints.inputType === 'date') return 'ymd';
  const blob = `${hints.placeholder ?? ''} ${hints.label ?? ''} ${hints.pattern ?? ''} ${hints.name ?? ''}`.toLowerCase();
  if (/yyyy\s*[-/.]\s*mm\s*[-/.]\s*dd/.test(blob)) return 'ymd';
  if (/mm\s*[-/.]\s*dd\s*[-/.]\s*yyyy|\bm\/d\/yyyy\b|\bm-d-yyyy\b/.test(blob)) return 'mdy';
  if (/dd\s*[-/.]\s*mm\s*[-/.]\s*yyyy|\bd\/m\/yyyy\b|\bd-m-yyyy\b/.test(blob)) return 'dmy';
  return null;
}

/**
 * Parse a Date of Birth from ISO (YYYY-MM-DD), DD/MM/YYYY, MM/DD/YYYY, DD-MM-YYYY,
 * DD.MM.YYYY, or written month strings ("May 14, 1999", "14 May 1999").
 *
 * Smart Capture Gate 6: If a numeric date like 03/04/2001 is ambiguous (both parts <= 12
 * and unequal) and the page provides no format clue, return null instead of guessing.
 */
export function parseDateOfBirth(raw: string, hints?: DateTargetHints): ParsedIsoDate | null {
  const clean = trimValue(raw);
  if (!clean) return null;

  // 1. YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  const isoMatch = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    return buildParsedDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
  }

  // 2. DD/MM/YYYY, MM/DD/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const dmyOrMdy = clean.match(/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/);
  if (dmyOrMdy) {
    const first = Number(dmyOrMdy[1]);
    const second = Number(dmyOrMdy[3]);
    const year = Number(dmyOrMdy[4]);
    if (first > 12 && second <= 12) {
      return buildParsedDate(year, second, first);
    }
    if (second > 12 && first <= 12) {
      return buildParsedDate(year, first, second);
    }
    if (first === second && first >= 1 && first <= 12) {
      return buildParsedDate(year, first, second);
    }
    // Ambiguous (both <= 12 and unequal, e.g. 03/04/2001): require an explicit page clue!
    const order = detectDateOrderFromHints(hints);
    if (order === 'dmy') return buildParsedDate(year, second, first);
    if (order === 'mdy') return buildParsedDate(year, first, second);
    return null;
  }

  // 3. Written month first: "May 14, 1999" or "May 14 1999"
  const monthFirst = clean.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
  if (monthFirst) {
    const month = MONTH_NAME_TO_NUMBER[monthFirst[1]!.toLowerCase()];
    if (month) {
      return buildParsedDate(Number(monthFirst[3]), month, Number(monthFirst[2]));
    }
  }

  // 4. Day first with written month: "14 May 1999", "14-May-1999"
  const dayFirst = clean.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?[\s,-]+(\d{4})$/i);
  if (dayFirst) {
    const month = MONTH_NAME_TO_NUMBER[dayFirst[2]!.toLowerCase()];
    if (month) {
      return buildParsedDate(Number(dayFirst[3]), month, Number(dayFirst[1]));
    }
  }

  return null;
}

export function normalizeDateOfBirth(raw: string, hints?: DateTargetHints): string | null {
  return parseDateOfBirth(raw, hints)?.iso ?? null;
}

/**
 * Dynamically format a stored ISO Date of Birth for any destination field:
 * - `<input type="date">` -> `YYYY-MM-DD` (updates native browser calendar picker)
 * - Formatted text fields (`MM/DD/YYYY`, `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, `Month DD, YYYY`)
 * - Split Day / Month / Year inputs or dropdowns (`part: 'day' | 'month' | 'year'`)
 * - Plain text input with NO format clue and an ambiguous day/month (both <=12, unequal): returns '' so we ask instead of guessing.
 */
export function formatDateForTarget(rawValue: string, hints: DateTargetHints = {}): string {
  const parsed = parseDateOfBirth(rawValue, hints);
  if (!parsed) return '';

  const dd = pad2(parsed.day);
  const mm = pad2(parsed.month);
  const yyyy = String(parsed.year);
  const monthName = MONTH_NAMES[parsed.month - 1] ?? mm;

  if (hints.part === 'day') return dd;
  if (hints.part === 'month') return mm;
  if (hints.part === 'year') return yyyy;

  // Native HTML5 date input strictly requires ISO YYYY-MM-DD
  if (hints.inputType === 'date') {
    return parsed.iso;
  }

  const blob = `${hints.placeholder ?? ''} ${hints.label ?? ''} ${hints.pattern ?? ''} ${hints.name ?? ''}`.toLowerCase();

  if (/yyyy\s*-\s*mm\s*-\s*dd/.test(blob)) return `${yyyy}-${mm}-${dd}`;
  if (/yyyy\s*\/\s*mm\s*\/\s*dd/.test(blob)) return `${yyyy}/${mm}/${dd}`;
  if (/yyyy\s*\.\s*mm\s*\.\s*dd/.test(blob)) return `${yyyy}.${mm}.${dd}`;

  if (/mm\s*\/\s*dd\s*\/\s*yyyy/.test(blob) || /\bm\/d\/yyyy\b/.test(blob)) return `${mm}/${dd}/${yyyy}`;
  if (/mm\s*-\s*dd\s*-\s*yyyy/.test(blob)) return `${mm}-${dd}-${yyyy}`;
  if (/mm\s*\.\s*dd\s*\.\s*yyyy/.test(blob)) return `${mm}.${dd}.${yyyy}`;

  if (/dd\s*-\s*mm\s*-\s*yyyy/.test(blob)) return `${dd}-${mm}-${yyyy}`;
  if (/dd\s*\.\s*mm\s*\.\s*yyyy/.test(blob)) return `${dd}.${mm}.${yyyy}`;
  if (/dd\s*\/\s*mm\s*\/\s*yyyy/.test(blob) || /\bd\/m\/yyyy\b/.test(blob)) return `${dd}/${mm}/${yyyy}`;

  if (/month\s+dd|mmm\s+dd|mmmm\s+dd/.test(blob)) return `${monthName} ${parsed.day}, ${yyyy}`;
  if (/dd\s+mmm|dd\s+month/.test(blob)) return `${parsed.day} ${monthName} ${yyyy}`;

  // No format clue on a plain text field: if day and month could be confused (both <= 12 and unequal), do not guess!
  if (parsed.day <= 12 && parsed.month <= 12 && parsed.day !== parsed.month) {
    return '';
  }

  return `${dd}/${mm}/${yyyy}`;
}

/** Lowercase + trim emails; collapse internal whitespace for other scalars. */
export function normalizeEmail(value: string): string {
  return trimValue(value).toLowerCase();
}

/** Keep leading +, strip separators; preserve dial intent. */
export function normalizePhone(value: string): string {
  const trimmed = trimValue(value);
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Field-aware value normalization used by future learn/autofill pipelines.
 * Unknown keys are trimmed only.
 */
export function normalizeProfileValue(fieldKey: string, value: string): string {
  const trimmed = trimValue(value);
  if (!trimmed) return '';

  const key = fieldKey.toLowerCase();
  if (key === 'email' || key.endsWith(':email')) {
    return normalizeEmail(trimmed);
  }
  if (key === 'phone' || key.endsWith(':phone')) {
    return normalizePhone(trimmed);
  }
  if (key === 'dateofbirth' || key === 'dob' || key.endsWith(':dateofbirth')) {
    return normalizeDateOfBirth(trimmed) ?? trimmed;
  }
  if (
    key === 'linkedin' ||
    key === 'github' ||
    key === 'twitter' ||
    key === 'instagram' ||
    key === 'facebook' ||
    key === 'discord' ||
    key === 'website' ||
    key.includes('linkedin') ||
    key.includes('github') ||
    key.includes('twitter') ||
    key.includes('instagram') ||
    key.includes('facebook') ||
    key.includes('discord') ||
    key.includes('website') ||
    key.includes('portfolio')
  ) {
    const link = normalizeLink(fieldKey, trimmed);
    return link?.canonicalUrl ?? trimmed;
  }
  return trimmed;
}
