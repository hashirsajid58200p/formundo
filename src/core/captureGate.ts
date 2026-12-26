import { extractLabelText } from './fingerprint';
import {
  checkSensitiveField,
  isSensitiveUrl,
  type SensitiveBlockReason,
} from './sensitiveGuard';
import { isKnownApplicationPlatform, matchDefaultOffSite } from './siteLists';
import { hasDataConsent, isHostAllowedAlways, isHostInList } from './storage';
import type { VaultConfig } from './types';

export type CaptureIntent = 'draft' | 'profile';

export type CaptureDecisionReason =
  | 'allow-draft'
  | 'allow-profile'
  | 'reject-gate1-disabled'
  | 'reject-gate1-blocked-domain'
  | 'reject-gate1-paused-domain'
  | 'reject-gate1-default-off-site'
  | 'reject-gate2-search-control'
  | 'reject-gate2-chat-or-search-label'
  | 'reject-gate2-editor-widget'
  | 'reject-gate2-contenteditable-outside-form'
  | 'reject-gate2-lone-send-composer'
  | 'reject-gate2-enter-cleared-composer'
  | 'reject-gate3-sensitive-url'
  | 'reject-gate3-secret'
  | 'reject-gate3-otp'
  | 'reject-gate3-verification-step'
  | 'reject-gate3-national-id'
  | 'reject-gate3-payment'
  | 'reject-gate4-not-real-form'
  | 'reject-draft-not-long-answer-control'
  | 'reject-draft-not-application-question'
  | 'reject-draft-too-short';

export interface CaptureGateDecision {
  allowed: boolean;
  /** 0 when allowed; 1, 2, 3, or 4 indicating which gate rejected the field. */
  gate: 0 | 1 | 2 | 3 | 4;
  reason: CaptureDecisionReason;
  detail?: string;
}

export type SiteGateDecision =
  | {
      allowed: true;
      gate: 0;
      reason: 'allow-site';
      alwaysAllowed: boolean;
      detail?: string;
    }
  | {
      allowed: false;
      gate: 1 | 3;
      reason:
        | 'reject-gate1-disabled'
        | 'reject-gate1-blocked-domain'
        | 'reject-gate1-paused-domain'
        | 'reject-gate1-default-off-site'
        | 'reject-gate3-sensitive-url';
      alwaysAllowed: boolean;
      detail?: string;
    };

export interface CaptureGateInput {
  element: Element;
  doc?: Document;
  url: string;
  value?: string;
  config: VaultConfig;
  intent: CaptureIntent;
  /** Elements observed clearing immediately after an Enter keypress (Gate 2 chat heuristic). */
  enterClearedElements?: WeakSet<Element>;
}

const MIN_DRAFT_CHARS = 30;

const CHAT_OR_SEARCH_LABEL_RE =
  /(?:^|[^a-z0-9])(search(?:\s+(?:the\s+web|mail|messages|articles|help|images|region|products|or\s+start))?|find\s+(?:products|articles|messages|people|items|docs|files)|ask(?:\s+(?:ai|anything|a\s+(?:question|follow[- ]?up)|follow[- ]?up))?|talk\s+to\s+\w+|prompt(?:\s+(?:assistant|here|textarea))?|type\s+a\s+message|write\s+a\s+(?:message|comment|reply)|leave\s+a\s+comment|add\s+a\s+comment|post\s+(?:text|your\s+reply)|reply(?:\s+to\b)?|comment(?:_body)?|message\s+(?:body|chatgpt|claude|#\w+)|message)(?:$|[^a-z0-9])/i;

const SEND_BUTTON_RE = /^(?:send|send\s+(?:message|prompt|chat)|ask|reply|post\s+comment)$/i;

const EDITOR_WIDGET_SELECTOR =
  '.ProseMirror, [data-lexical-editor], .monaco-editor, .cm-editor, .CodeMirror, .ql-editor';

const VERIFICATION_STEP_TEXT_RE =
  /\b(two[-_\s]?(?:step|factor)\s+verif(?:ication|y)|verif(?:y|ication)\s+(?:your\s+)?(?:email|phone|account|identity)|enter\s+(?:the\s+)?(?:verification|security|one[-_\s]?time)\s+code|code\s+sent\s+to|confirm\s+it'?s\s+you|identity\s+verification|sms\s+verification|security\s+check|emailed\s+a\s+one[-_\s]?time\s+code|sent\s+a\s+\d[-_\s]?digit\s+code)\b/i;

const PERSONAL_AUTOCOMPLETE_EXACT = new Set([
  'name',
  'given-name',
  'additional-name',
  'family-name',
  'email',
  'tel',
  'tel-national',
  'bday',
  'bday-day',
  'bday-month',
  'bday-year',
]);

const UNMISTAKABLE_SINGLE_PROFILE_RE =
  /\b(linkedin(?:\s+(?:profile|url|link|username|handle))?|github(?:\s+(?:profile|url|link|username|handle))?|instagram(?:\s+(?:profile|url|handle))?|facebook(?:\s+(?:profile|url))?|discord(?:\s+(?:username|handle|tag))?|(?:x\s*\(twitter\)|twitter)(?:\s+(?:profile|url|handle))?|portfolio(?:\s+(?:website|url))?|personal\s+website|father(?:'s)?\s+(?:full\s+)?name|mother(?:'s)?\s+(?:full\s+)?name|date\s+of\s+birth)\b/i;

const PERSONAL_FIELD_SIGNAL_RE =
  /\b(full\s*name|first\s*name|given\s*name|middle\s*name|last\s*name|surname|family\s*name|applicant\s*name|candidate\s*name|student\s*name|father(?:'s)?(?:\s*\/\s*husband)?\s*(?:full\s*)?name|mother(?:'s)?\s*(?:full\s*)?name|date\s*of\s*birth|birth\s*date|dob|e[- ]?mail|phone|mobile|linkedin|github|instagram|facebook|discord|twitter|x\s*\(twitter\)|portfolio|personal\s*website)\b/i;

const APPLICATION_QUESTION_LABEL_RE =
  /\b(tell\s+us\s+about|why\s+(?:do\s+you|are\s+you|this|should|would|join|work|here|us|apply|interested|want)|describe\s+(?:a|your|how|what)|experience|cover\s*(?:letter|note)|statement\s+of\s+purpose|personal\s+(?:statement|essay)|essay|proposal|motivation|academic\s+goals|career\s+goals|leadership|technical\s+project|project\s+you\s+are\s+proud|challenge\s+you\s+overcame|strong\s+fit|complex\s+bug)\b/i;

function getCombinedFieldText(element: Element): string {
  const label = extractLabelText(element);
  const placeholder = element.getAttribute('placeholder') || '';
  const ariaLabel = element.getAttribute('aria-label') || '';
  const name = element.getAttribute('name') || '';
  const id = element.getAttribute('id') || '';
  return [label, ariaLabel, placeholder, name, id].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function getAutocompleteTokens(element: Element): string[] {
  const attr = (element.getAttribute('autocomplete') || '').toLowerCase().trim();
  const prop =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
      ? (element.autocomplete || '').toLowerCase().trim()
      : '';
  const raw = [attr, prop].filter(Boolean).join(' ');
  return raw ? raw.split(/\s+/).filter(Boolean) : [];
}

function isContentEditableElement(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return false;
  const ce = element.getAttribute('contenteditable');
  return ce === '' || ce === 'true' || ce === 'plaintext-only' || element.isContentEditable;
}

function isEditorWidget(element: Element): boolean {
  return Boolean(element.matches?.(EDITOR_WIDGET_SELECTOR) || element.closest?.(EDITOR_WIDGET_SELECTOR));
}

function isPersonalFieldCandidate(element: Element, exclusions: VaultConfig['exclusions']): boolean {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement)) {
    return false;
  }
  const type = (element.getAttribute('type') || element.type || 'text').toLowerCase();
  if (type === 'email' || type === 'tel' || type === 'date') {
    return !checkSensitiveField(element, exclusions).blocked;
  }
  const ac = getAutocompleteTokens(element);
  if (ac.some((t) => PERSONAL_AUTOCOMPLETE_EXACT.has(t))) {
    return !checkSensitiveField(element, exclusions).blocked;
  }
  const text = getCombinedFieldText(element);
  if (!PERSONAL_FIELD_SIGNAL_RE.test(text)) return false;
  return !checkSensitiveField(element, exclusions).blocked;
}

function countRecognizedPersonalFields(
  element: Element,
  doc: Document,
  exclusions: VaultConfig['exclusions']
): number {
  const scope: Element | Document = element.closest('form') ?? doc;
  const candidates = scope.querySelectorAll('input, select');
  let count = 0;
  for (const el of Array.from(candidates)) {
    if (isPersonalFieldCandidate(el, exclusions)) {
      count += 1;
      if (count >= 2) return count;
    }
  }
  return count;
}

function hasNearbySendButton(element: Element): boolean {
  const containers = [element.parentElement, element.parentElement?.parentElement].filter(
    (c): c is HTMLElement =>
      Boolean(c && c !== element.ownerDocument.body && c !== element.ownerDocument.documentElement)
  );
  for (const container of containers) {
    const buttons = container.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]');
    for (const btn of Array.from(buttons)) {
      const label = (
        btn.getAttribute('aria-label') ||
        (btn instanceof HTMLInputElement ? btn.value : btn.textContent) ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (SEND_BUTTON_RE.test(label)) {
        return true;
      }
    }
  }
  return false;
}

function mapSensitiveReason(reason?: SensitiveBlockReason): CaptureDecisionReason {
  switch (reason) {
    case 'otp-pattern':
      return 'reject-gate3-otp';
    case 'payment-card-pattern':
    case 'sensitive-value-card':
    case 'sensitive-value-iban':
      return 'reject-gate3-payment';
    case 'sensitive-value-ssn':
    case 'sensitive-value-national-id':
    case 'banking-identity-pattern':
      return 'reject-gate3-national-id';
    case 'blocked-autocomplete':
      return 'reject-gate3-secret';
    default:
      return 'reject-gate3-secret';
  }
}

function isPaymentAutocomplete(element: Element): boolean {
  return getAutocompleteTokens(element).some((t) => t.startsWith('cc-'));
}

function isOtpAutocomplete(element: Element): boolean {
  return getAutocompleteTokens(element).includes('one-time-code');
}

/**
 * Gate 3 whole-step check: if a form/step is dedicated to OTP / identity verification,
 * reject EVERY field on that step so unmarked code boxes never slip through.
 */
export function isVerificationStep(
  element: Element,
  doc: Document,
  exclusions: VaultConfig['exclusions']
): boolean {
  const form = element.closest('form');
  const scope: Element = form ?? element.closest('main, section') ?? doc.body;
  if (!scope) return false;

  // Never misclassify a full registration/application form that happens to mention "verification"
  if (countRecognizedPersonalFields(element, doc, exclusions) >= 2) {
    return false;
  }

  const headingAndCopyNodes = scope.querySelectorAll('h1, h2, h3, legend, p');
  const parts: string[] = [doc.title || ''];
  for (const node of Array.from(headingAndCopyNodes)) {
    const t = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (t && t.length <= 220) parts.push(t);
  }
  if (form) {
    const parentHeadings = form.parentElement?.querySelectorAll(':scope > h1, :scope > h2, :scope > h3, :scope > p');
    if (parentHeadings) {
      for (const node of Array.from(parentHeadings)) {
        const t = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t.length <= 220) parts.push(t);
      }
    }
  }

  const stepText = parts.join(' ');
  if (!VERIFICATION_STEP_TEXT_RE.test(stepText)) {
    return false;
  }

  // Verification steps have compact input counts (1–8 boxes, e.g. 6 split digits or 1-4 code inputs)
  const visibleInputs = scope.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"])');
  return visibleInputs.length > 0 && visibleInputs.length <= 8;
}

export function isApplicationQuestionLabel(element: Element): boolean {
  const text = getCombinedFieldText(element).replace(/[_-]+/g, ' ');
  return APPLICATION_QUESTION_LABEL_RE.test(text);
}

/**
 * Gate 1 (+ Gate 3 sensitive URL boundary) page-level check.
 * "Always help on this site" overrides Gate 1 default-off sites, NEVER Gate 3 sensitive URLs.
 */
export function evaluateSiteGate(url: string, config: VaultConfig): SiteGateDecision {
  if (!config.enabled || !hasDataConsent(config)) {
    return { allowed: false, gate: 1, reason: 'reject-gate1-disabled', alwaysAllowed: false };
  }

  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    return {
      allowed: false,
      gate: 3,
      reason: 'reject-gate3-sensitive-url',
      alwaysAllowed: false,
      detail: 'invalid-url',
    };
  }

  if (isHostInList(hostname, config.exclusions.blockedDomains)) {
    return {
      allowed: false,
      gate: 1,
      reason: 'reject-gate1-blocked-domain',
      alwaysAllowed: false,
      detail: hostname,
    };
  }

  if (isHostInList(hostname, config.exclusions.pausedDomains)) {
    return {
      allowed: false,
      gate: 1,
      reason: 'reject-gate1-paused-domain',
      alwaysAllowed: false,
      detail: hostname,
    };
  }

  const alwaysAllowed = isHostAllowedAlways(hostname, config);

  // Gate 3 safety boundary: sensitive auth/checkout URLs can NEVER be overridden by "Always help"
  if (isSensitiveUrl(url)) {
    return {
      allowed: false,
      gate: 3,
      reason: 'reject-gate3-sensitive-url',
      alwaysAllowed,
      detail: hostname,
    };
  }

  const defaultOff = matchDefaultOffSite(url);
  if (defaultOff && !alwaysAllowed) {
    return {
      allowed: false,
      gate: 1,
      reason: 'reject-gate1-default-off-site',
      alwaysAllowed: false,
      detail: `${defaultOff.category}:${defaultOff.rule}`,
    };
  }

  return { allowed: true, gate: 0, reason: 'allow-site', alwaysAllowed };
}

/**
 * Smart Capture — Single Decision Function for Gates 1 to 4 + Long Answers.
 * Both Draft capture and Profile learning call this function before writing anything.
 */
export function evaluateCaptureGate(input: CaptureGateInput): CaptureGateDecision {
  const { element, url, value, config, intent, enterClearedElements } = input;
  const doc = input.doc ?? element.ownerDocument;

  // -------------------------------------------------------------------------
  // GATE 1: Site (+ Gate 3 sensitive URL)
  // -------------------------------------------------------------------------
  const site = evaluateSiteGate(url, config);
  if (!site.allowed) {
    return {
      allowed: false,
      gate: site.gate,
      reason: site.reason,
      detail: site.detail,
    };
  }

  // -------------------------------------------------------------------------
  // GATE 3 (Early Check): Secrets, OTPs, National IDs, Payments
  // Checked BEFORE Gate 2 & NEVER overridden by "Always help on this site".
  // -------------------------------------------------------------------------
  const sensitive = checkSensitiveField(element, config.exclusions, value);
  if (sensitive.blocked) {
    if (sensitive.reason === 'search-input') {
      return {
        allowed: false,
        gate: 2,
        reason: 'reject-gate2-search-control',
        detail: sensitive.reason,
      };
    }
    if (sensitive.reason === 'blocked-autocomplete') {
      if (isOtpAutocomplete(element)) {
        return { allowed: false, gate: 3, reason: 'reject-gate3-otp', detail: 'autocomplete=one-time-code' };
      }
      if (isPaymentAutocomplete(element)) {
        return { allowed: false, gate: 3, reason: 'reject-gate3-payment', detail: 'autocomplete=cc-*' };
      }
      return { allowed: false, gate: 3, reason: 'reject-gate3-secret', detail: 'blocked-autocomplete' };
    }
    return {
      allowed: false,
      gate: 3,
      reason: mapSensitiveReason(sensitive.reason),
      detail: sensitive.reason,
    };
  }

  if (isVerificationStep(element, doc, config.exclusions)) {
    return {
      allowed: false,
      gate: 3,
      reason: 'reject-gate3-verification-step',
      detail: 'verification-step',
    };
  }

  // -------------------------------------------------------------------------
  // GATE 2: Chat and search
  // -------------------------------------------------------------------------
  if (enterClearedElements?.has(element)) {
    return {
      allowed: false,
      gate: 2,
      reason: 'reject-gate2-enter-cleared-composer',
      detail: 'emptied-after-enter',
    };
  }

  if (element instanceof HTMLInputElement) {
    const rawType = (element.getAttribute('type') || element.type || 'text').toLowerCase();
    if (rawType === 'search') {
      return { allowed: false, gate: 2, reason: 'reject-gate2-search-control', detail: 'type=search' };
    }
  }

  const role = (element.getAttribute('role') || '').toLowerCase();
  if (role === 'searchbox' || role === 'combobox') {
    return { allowed: false, gate: 2, reason: 'reject-gate2-search-control', detail: `role=${role}` };
  }

  if (isEditorWidget(element)) {
    return { allowed: false, gate: 2, reason: 'reject-gate2-editor-widget', detail: 'editor-widget' };
  }

  if (isContentEditableElement(element) && !element.closest('form')) {
    return {
      allowed: false,
      gate: 2,
      reason: 'reject-gate2-contenteditable-outside-form',
      detail: 'contenteditable-outside-form',
    };
  }

  const combinedText = getCombinedFieldText(element);
  if (CHAT_OR_SEARCH_LABEL_RE.test(combinedText) && !isApplicationQuestionLabel(element)) {
    return {
      allowed: false,
      gate: 2,
      reason: 'reject-gate2-chat-or-search-label',
      detail: combinedText.slice(0, 80),
    };
  }

  const personalCount = countRecognizedPersonalFields(element, doc, config.exclusions);
  if (!element.closest('form') && personalCount < 2 && hasNearbySendButton(element)) {
    return {
      allowed: false,
      gate: 2,
      reason: 'reject-gate2-lone-send-composer',
      detail: 'lone-textbox-with-send-button',
    };
  }

  // -------------------------------------------------------------------------
  // GATE 4: Is this a real form?
  // -------------------------------------------------------------------------
  const knownAppPlatform = isKnownApplicationPlatform(url);
  const exactProfileAc = getAutocompleteTokens(element).some((t) =>
    PERSONAL_AUTOCOMPLETE_EXACT.has(t)
  );
  const unmistakableProfileLabel = UNMISTAKABLE_SINGLE_PROFILE_RE.test(combinedText);
  const appQuestionLabel = isApplicationQuestionLabel(element);

  const isRealForm =
    site.alwaysAllowed ||
    knownAppPlatform ||
    exactProfileAc ||
    unmistakableProfileLabel ||
    personalCount >= 2 ||
    (intent === 'draft' && appQuestionLabel);

  if (!isRealForm) {
    return {
      allowed: false,
      gate: 4,
      reason: 'reject-gate4-not-real-form',
      detail: `personalFields=${personalCount}`,
    };
  }

  // -------------------------------------------------------------------------
  // LONG ANSWER DRAFT QUALIFICATION (when intent === 'draft')
  // -------------------------------------------------------------------------
  if (intent === 'draft') {
    const isTextarea = element instanceof HTMLTextAreaElement;
    const isInFormRichEditor = isContentEditableElement(element) && Boolean(element.closest('form'));
    if (!isTextarea && !isInFormRichEditor) {
      return {
        allowed: false,
        gate: 4,
        reason: 'reject-draft-not-long-answer-control',
        detail: element.tagName.toLowerCase(),
      };
    }

    if (!appQuestionLabel && !knownAppPlatform && !site.alwaysAllowed) {
      return {
        allowed: false,
        gate: 4,
        reason: 'reject-draft-not-application-question',
        detail: combinedText.slice(0, 80) || 'no-question-label',
      };
    }

    const trimmedValue = (value ?? '').trim();
    if (trimmedValue.length < MIN_DRAFT_CHARS) {
      return {
        allowed: false,
        gate: 4,
        reason: 'reject-draft-too-short',
        detail: `length=${trimmedValue.length}<${MIN_DRAFT_CHARS}`,
      };
    }

    return { allowed: true, gate: 0, reason: 'allow-draft' };
  }

  // -------------------------------------------------------------------------
  // PROFILE QUALIFICATION (Gates 1-4 passed; Gates 5-6 evaluate next)
  // -------------------------------------------------------------------------
  return { allowed: true, gate: 0, reason: 'allow-profile' };
}
