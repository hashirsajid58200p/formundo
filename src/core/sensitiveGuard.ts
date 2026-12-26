import type { ExclusionRules } from './types';

export type SensitiveBlockReason =
  | 'unsupported-element'
  | 'blocked-input-type'
  | 'explicit-ignore-attribute'
  | 'blocked-autocomplete'
  | 'search-input'
  | 'password-pattern'
  | 'otp-pattern'
  | 'payment-card-pattern'
  | 'banking-identity-pattern'
  | 'custom-pattern'
  | 'sensitive-value-card'
  | 'sensitive-value-ssn'
  | 'sensitive-value-national-id'
  | 'sensitive-value-iban'
  | 'sensitive-value-secret';

export interface SensitiveCheckResult {
  blocked: boolean;
  reason?: SensitiveBlockReason;
}

const BLOCKED_INPUT_TYPES = new Set([
  'password',
  'hidden',
  'file',
  'checkbox',
  'radio',
  'submit',
  'button',
  'reset',
  'image',
  'color',
  'range',
]);

const BLOCKED_AUTOCOMPLETE_EXACT = new Set([
  'current-password',
  'new-password',
  'one-time-code',
  'webauthn',
]);

const EXPLICIT_IGNORE_ATTRIBUTES = [
  'data-formundo-ignore',
  'data-sensitive',
  'data-private',
  'data-1p-ignore',
  'data-lpignore',
  'data-bwignore',
];

const SENSITIVE_URL_ORIGIN_PATTERN =
  /(^|\.)(accounts\.google\.com|login\.microsoftonline\.com|auth0\.com|okta\.com|checkout\.stripe\.com|pay\.google\.com|paypal\.com)$/i;

const SENSITIVE_URL_PATH_PATTERN =
  /\/(login|signin|sign-in|reset-password|forgot-password|two-factor|2fa|mfa|oauth|authorize|checkout|billing\/card)(\/|$)/i;

const PASSWORD_PATTERN =
  /(?:^|[^a-z0-9])(pass(?:word|phrase|code)?|pwd|passwd|secret|pin(?:[_-]?code)?|api[_-]?key|access[_-]?token|private[_-]?key|seed[_-]?phrase|mnemonic|recovery[_-]?key|master[_-]?key)(?:$|[^a-z0-9])/i;

const OTP_PATTERN =
  /(?:^|[^a-z0-9])(otp\d*|2fa|mfa|totp|passcode|2[-_\s]?step|two[-_\s]?(?:step|factor)|auth(?:enticator)?[-_\s]?code|verif(?:y|ication)(?:[-_\s]+code)?|code[-_\s]+sent|security[-_\s]?code|sms[-_\s]?(?:code|otp)|email[-_\s]?(?:code|otp|challenge)|phone[-_\s]?challenge|login[-_\s]?code|sign[-_\s]?in[-_\s]?code|confirm(?:ation)?[-_\s]?code|one[-_\s]?time(?:[-_\s]?(?:code|pass(?:word)?))?|mfa[-_\s]?token|[46][-_\s]?digit(?:[-_\s]?code)?|(?:otp|code|digit|pin|token)[-_\s]?\d+)(?:$|[^a-z0-9])/i;

const OTP_CONTAINER_PATTERN =
  /\b(otp|one[-_\s]time(?:\s+(?:code|passcode|password))?|verif(?:y|ication)(?:[-_\s]+code)?|code\s+sent\s+to|2fa|two[-_\s]?(?:step|factor)|authenticator|passcode|security[-_\s]?code|enter\s+(?:the\s+)?\d[-_\s]?digit|verify\s+your\s+(?:email|phone|account|identity))\b/i;

const CARD_PATTERN =
  /(?:^|[^a-z0-9])(card[_-\s]?num(?:ber)?|cc[_-]?(?:num|number|exp(?:[_-]?(?:mm|yy|month|year))?|csc|cvv|cvc|name|uname|type|issuer|cstsvc)|cvv2?|cvc2?|security[_-\s]?digits?|expir(?:y|ation)[_-\s]?date|credit[_-\s]?card|debit[_-\s]?card|cardholder|card[_-\s]+(?:user[_-\s]+name|issuing[_-\s]+bank|customer[_-\s]+service|verification[_-\s]+code|type|expir(?:y|ation)))(?:$|[^a-z0-9])/i;

const BANKING_ID_PATTERN =
  /(?:^|[^a-z0-9])(ssn|social[_-\s]?security|tin|ein|iban|swift[_-\s]?code|bic|routing[_-\s]?num(?:ber)?|account[_-\s]?num(?:ber)?|sort[_-\s]?code|bsb|bank[_-\s]?account|tax[_-\s]?id|passport(?:[_-\s]?num(?:ber)?)?|driv(?:er)?[_-\s]?lic(?:en[cs]e)?|national[_-\s]?id(?:entity)?|identity[_-\s]?num(?:ber)?|id[_-\s]?card[_-\s]?num(?:ber)?|cnic(?:[_-\s]?no|[_-\s]?num(?:ber)?)?|b[_-\s]?form(?:[_-\s]?num(?:ber)?)?|nadra|nicop)(?:$|[^a-z0-9])/i;

const SEARCH_NAME_PATTERN = /^(q|query|search|search[_-]?query|keyword|filter)$/i;

const SSN_VALUE_PATTERN = /^\s*\d{3}-\d{2}-\d{4}\s*$/;
const CNIC_VALUE_PATTERN = /^\s*\d{5}-\d{7}-\d\s*$/;
const IBAN_VALUE_PATTERN = /^\s*[A-Z]{2}\d{2}[A-Z0-9]{11,30}\s*$/;
const PRIVATE_KEY_PATTERN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const SECRET_TOKEN_PATTERN =
  /\b(sk_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/;

export function isValidLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;

  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (Number.isNaN(digit)) return false;

    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}

export function isSensitiveValue(value: string): SensitiveCheckResult {
  const trimmed = value.trim();
  if (!trimmed) return { blocked: false };

  if (PRIVATE_KEY_PATTERN.test(trimmed) || SECRET_TOKEN_PATTERN.test(trimmed)) {
    return { blocked: true, reason: 'sensitive-value-secret' };
  }

  if (SSN_VALUE_PATTERN.test(trimmed)) {
    return { blocked: true, reason: 'sensitive-value-ssn' };
  }

  if (CNIC_VALUE_PATTERN.test(trimmed)) {
    return { blocked: true, reason: 'sensitive-value-national-id' };
  }

  const compactUpper = trimmed.replace(/\s+/g, '').toUpperCase();
  if (IBAN_VALUE_PATTERN.test(compactUpper)) {
    return { blocked: true, reason: 'sensitive-value-iban' };
  }

  // Check standalone or embedded payment card sequences (13–19 digits with optional spaces/dashes)
  const cardMatches = trimmed.match(/(?:\d[ -]?){13,19}/g);
  if (cardMatches) {
    for (const candidate of cardMatches) {
      const digitsOnly = candidate.replace(/\D/g, '');
      if (digitsOnly.length >= 13 && digitsOnly.length <= 19 && isValidLuhn(digitsOnly)) {
        return { blocked: true, reason: 'sensitive-value-card' };
      }
    }
  }

  return { blocked: false };
}

const GUARD_LABEL_CACHE_TTL_MS = 500;
const guardLabelCache = new WeakMap<Element, { value: string; ts: number }>();

function getAssociatedLabelText(element: Element): string {
  const now = Date.now();
  const cached = guardLabelCache.get(element);
  if (cached && now - cached.ts < GUARD_LABEL_CACHE_TTL_MS) {
    return cached.value;
  }
  const parts: string[] = [];

  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel) parts.push(ariaLabel);

  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy && element.ownerDocument) {
    const root = element.getRootNode() as Document | ShadowRoot;
    for (const id of labelledBy.split(/\s+/)) {
      const ref = root.getElementById?.(id) ?? element.ownerDocument.getElementById(id);
      if (ref?.textContent) parts.push(ref.textContent);
    }
  }

  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    if (element.labels) {
      for (const label of Array.from(element.labels)) {
        if (label.textContent) parts.push(label.textContent);
      }
    }
  }

  const parentLabel = element.closest('label');
  if (parentLabel?.textContent) {
    parts.push(parentLabel.textContent);
  }

  // Only walk structural row / table / div-grid siblings when explicit ARIA / <label> is absent
  if (parts.length === 0) {
    const prevSib = element.previousElementSibling;
    if (
      prevSib &&
      !prevSib.querySelector('input, select, textarea') &&
      prevSib.textContent?.trim() &&
      prevSib.textContent.trim().length <= 80
    ) {
      parts.push(prevSib.textContent.trim());
    } else {
      let wrapper: Element | null = element.parentElement;
      for (let depth = 0; depth < 2 && wrapper; depth += 1) {
        const tag = wrapper.tagName.toLowerCase();
        if (tag === 'form' || tag === 'body' || tag === 'html' || tag === 'main' || tag === 'section') {
          break;
        }
        const rowParent = wrapper.parentElement;
        if (rowParent && rowParent.children.length <= 3 && rowParent.tagName.toLowerCase() !== 'body') {
          const prevWrapper = wrapper.previousElementSibling;
          if (
            prevWrapper &&
            !prevWrapper.querySelector('input, select, textarea') &&
            prevWrapper.textContent?.trim() &&
            prevWrapper.textContent.trim().length <= 80
          ) {
            const controlCount = wrapper.querySelectorAll(
              'input:not([type="hidden"]), select, textarea'
            ).length;
            if (controlCount <= 4) {
              parts.push(prevWrapper.textContent.trim());
              break;
            }
          }
        }
        wrapper = wrapper.parentElement;
      }
    }
  }

  const result = parts.join(' ').replace(/\s+/g, ' ').trim();
  guardLabelCache.set(element, { value: result, ts: now });
  return result;
}

export function isSensitiveUrl(urlString: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return true;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return true;
  }
  if (SENSITIVE_URL_ORIGIN_PATTERN.test(parsed.hostname)) {
    return true;
  }
  if (SENSITIVE_URL_PATH_PATTERN.test(parsed.pathname)) {
    return true;
  }
  return false;
}

/** Custom ARIA dropdown trigger (Phase 7 / baseline B7). */
export function isAriaCombobox(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return false;
  const role = (element.getAttribute('role') || '').toLowerCase();
  return role === 'combobox';
}

export function isTrackableElement(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    return !element.disabled && !element.readOnly;
  }

  if (element instanceof HTMLSelectElement) {
    return !element.disabled;
  }

  if (element instanceof HTMLElement) {
    if (isAriaCombobox(element)) {
      return !(element instanceof HTMLButtonElement && element.disabled);
    }
    const ce = element.getAttribute('contenteditable');
    if (ce === '' || ce === 'true' || ce === 'plaintext-only' || element.isContentEditable) {
      return true;
    }
  }

  return false;
}

function getExplicitMaxLength(input: HTMLInputElement): number | null {
  const attr = input.getAttribute('maxlength');
  if (attr !== null) {
    const parsed = Number.parseInt(attr, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return input.maxLength > 0 ? input.maxLength : null;
}

function isLikelySplitOrContainerOtp(element: Element): boolean {
  if (!(element instanceof HTMLInputElement)) return false;

  const rawType = (element.getAttribute('type') || element.type || 'text').toLowerCase();
  if (rawType === 'date' || rawType === 'month' || rawType === 'week' || rawType === 'time' || rawType === 'email' || rawType === 'url') {
    return false;
  }

  const maxLen = getExplicitMaxLength(element);

  // 1. Any single-character text/tel/number box (maxlength="1") is virtually always a split OTP / PIN cell.
  if (maxLen === 1) {
    return true;
  }

  // 2. A cluster of 3+ sibling short boxes (maxlength <= 2) inside the same field group (e.g. 4- or 6-box code).
  if (maxLen !== null && maxLen <= 2) {
    const containers = [element.parentElement, element.parentElement?.parentElement].filter(
      (c): c is HTMLElement => Boolean(c && c !== element.ownerDocument.body && c !== element.ownerDocument.documentElement)
    );
    for (const container of containers) {
      const shortInputs = Array.from(container.querySelectorAll('input')).filter((inp) => {
        const t = (inp.getAttribute('type') || inp.type || 'text').toLowerCase();
        if (BLOCKED_INPUT_TYPES.has(t)) return false;
        const ml = getExplicitMaxLength(inp);
        return ml !== null && ml <= 2;
      });
      if (shortInputs.length >= 3) {
        return true;
      }
    }
  }

  // 3. Short/numeric input sitting inside an immediate container whose text explicitly asks for an OTP / verification code.
  const inputMode = (element.getAttribute('inputmode') || '').toLowerCase().trim();
  const pattern = (element.getAttribute('pattern') || '').trim();
  const looksShortOrNumeric =
    (maxLen !== null && maxLen <= 8) ||
    inputMode === 'numeric' ||
    inputMode === 'one-time-code' ||
    rawType === 'number' ||
    /^\[0-9\]|\\d/.test(pattern);

  if (looksShortOrNumeric) {
    const groupCandidates = [
      element.parentElement,
      element.parentElement?.parentElement,
      element.closest('fieldset'),
    ].filter(
      (c): c is HTMLElement =>
        Boolean(c && c !== element.ownerDocument.body && c !== element.ownerDocument.documentElement)
    );

    for (const container of groupCandidates) {
      const text = (container.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length > 0 && text.length <= 280 && OTP_CONTAINER_PATTERN.test(text)) {
        return true;
      }
    }
  }

  return false;
}

export function checkSensitiveField(
  element: Element,
  rules?: Partial<ExclusionRules>,
  valueToCheck?: string
): SensitiveCheckResult {
  if (!isTrackableElement(element)) {
    return { blocked: true, reason: 'unsupported-element' };
  }

  for (const attr of EXPLICIT_IGNORE_ATTRIBUTES) {
    const val = element.getAttribute(attr);
    if (val !== null && val.toLowerCase() !== 'false') {
      return { blocked: true, reason: 'explicit-ignore-attribute' };
    }
  }

  const excludeSearch = rules?.excludeSearchInputs ?? true;

  if (element instanceof HTMLInputElement) {
    const rawType = (element.getAttribute('type') || element.type || 'text').toLowerCase();
    if (BLOCKED_INPUT_TYPES.has(rawType)) {
      return { blocked: true, reason: 'blocked-input-type' };
    }
    if (excludeSearch && rawType === 'search') {
      return { blocked: true, reason: 'search-input' };
    }
  }

  const role = (element.getAttribute('role') || '').toLowerCase();
  if (excludeSearch && role === 'searchbox') {
    return { blocked: true, reason: 'search-input' };
  }

  const autocomplete = (
    element.getAttribute('autocomplete') ||
    ((element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement)
      ? element.autocomplete || ''
      : '')
  )
    .toLowerCase()
    .trim();
  if (autocomplete) {
    const tokens = autocomplete.split(/\s+/);
    for (const token of tokens) {
      if (BLOCKED_AUTOCOMPLETE_EXACT.has(token) || token.startsWith('cc-')) {
        return { blocked: true, reason: 'blocked-autocomplete' };
      }
    }
  }

  const name = element.getAttribute('name') || '';
  const id = element.getAttribute('id') || '';
  const placeholder = element.getAttribute('placeholder') || '';
  const labelText = getAssociatedLabelText(element);

  if (excludeSearch && (SEARCH_NAME_PATTERN.test(name.trim()) || SEARCH_NAME_PATTERN.test(id.trim()))) {
    return { blocked: true, reason: 'search-input' };
  }

  const splitDigitBoundaries = (raw: string) =>
    raw
      .replace(/^\d{1,3}[_-]*(?=[a-zA-Z])/, '')
      .replace(/([a-zA-Z])(\d)/g, '$1 $2')
      .replace(/(\d)([a-zA-Z])/g, '$1 $2');

  const metadataText = [
    name,
    splitDigitBoundaries(name),
    id,
    splitDigitBoundaries(id),
    placeholder,
    labelText,
  ]
    .filter(Boolean)
    .join(' ');

  if (PASSWORD_PATTERN.test(metadataText)) {
    return { blocked: true, reason: 'password-pattern' };
  }

  if (OTP_PATTERN.test(metadataText) || isLikelySplitOrContainerOtp(element)) {
    return { blocked: true, reason: 'otp-pattern' };
  }

  if (CARD_PATTERN.test(metadataText)) {
    return { blocked: true, reason: 'payment-card-pattern' };
  }

  if (BANKING_ID_PATTERN.test(metadataText)) {
    return { blocked: true, reason: 'banking-identity-pattern' };
  }

  if (rules?.customFieldPatterns?.length) {
    for (const pattern of rules.customFieldPatterns) {
      const trimmed = pattern.trim();
      if (!trimmed) continue;
      try {
        const regex = new RegExp(trimmed, 'i');
        if (regex.test(metadataText)) {
          return { blocked: true, reason: 'custom-pattern' };
        }
      } catch {
        if (metadataText.toLowerCase().includes(trimmed.toLowerCase())) {
          return { blocked: true, reason: 'custom-pattern' };
        }
      }
    }
  }

  if (valueToCheck !== undefined) {
    const valueCheck = isSensitiveValue(valueToCheck);
    if (valueCheck.blocked) {
      return valueCheck;
    }
  }

  return { blocked: false };
}
