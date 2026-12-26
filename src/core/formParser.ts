import {
  collectTrackableElements,
  extractGroupLabelText,
  extractLabelText,
} from './fingerprint';
import {
  classifyElement,
  tokenizeSignal,
  type FieldClassification,
} from './semanticClassifier';
import { checkSensitiveField } from './sensitiveGuard';
import type { ExclusionRules } from './types';

const MONTH_NAME_RE =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;

const DOB_GROUP_LABEL_RE = /\b(date\s+of\s+birth|birth\s*date|birthday|dob|born\s+on)\b/i;

const NON_DOB_DATE_CONTEXT_RE =
  /\b(card|credit|debit|cc|ccexp|expir(?:y|ation)|valid\s+thru|cvv|cvc|grad(?:uation)?|start\s+date|end\s+date|from\s+date|to\s+date|check[\s-]?in|check[\s-]?out|departure|return|arrival|appointment|schedule|hire)\b/i;

type DatePartKind = 'month' | 'day' | 'year';

interface SelectDateDetection {
  part: DatePartKind;
  isStrongBirthYearRange?: boolean;
}

function detectSelectDatePart(select: HTMLSelectElement): SelectDateDetection | null {
  const options = Array.from(select.options);
  if (options.length < 10) return null;

  const firstText = (options[0]?.textContent ?? '').trim().toLowerCase();
  const firstVal = (options[0]?.value ?? '').trim();
  const hasPlaceholderFirst =
    firstVal === '' ||
    firstVal === '0' ||
    /^(?:select|choose|month|day|year|mm|dd|yy|yyyy|-+)$/i.test(firstText);

  const dataOpts = hasPlaceholderFirst ? options.slice(1) : options;
  if (dataOpts.length < 10) return null;

  const texts = dataOpts.map((o) => (o.textContent ?? '').trim());
  const values = dataOpts.map((o) => o.value.trim());

  // 1. Month <select>: 12 options matching month names OR 1..12
  if (dataOpts.length === 12) {
    const monthNameHits = texts.filter((t) => MONTH_NAME_RE.test(t.replace(/^\d+\s*[-–.)]\s*/, ''))).length;
    const nums = values.map((v) => Number.parseInt(v, 10)).filter((n) => Number.isFinite(n));
    const textNums = texts.map((t) => Number.parseInt(t, 10)).filter((n) => Number.isFinite(n));
    const looks1to12 =
      (nums.length === 12 && Math.min(...nums) === 1 && Math.max(...nums) === 12) ||
      (textNums.length === 12 && Math.min(...textNums) === 1 && Math.max(...textNums) === 12);

    if (monthNameHits >= 6 || (looks1to12 && !/\bday\b|\byear\b/.test(firstText))) {
      return { part: 'month' };
    }
  }

  // 2. Day <select>: 28..31 numeric options spanning 1..28..31
  if (dataOpts.length >= 28 && dataOpts.length <= 31) {
    const dayNums = texts
      .map((t, idx) => {
        const parsedT = /^\d{1,2}$/.test(t) ? Number.parseInt(t, 10) : Number.NaN;
        if (Number.isFinite(parsedT)) return parsedT;
        const v = values[idx] ?? '';
        return /^\d{1,2}$/.test(v) ? Number.parseInt(v, 10) : Number.NaN;
      })
      .filter((n) => Number.isFinite(n));

    if (dayNums.length >= 28 && Math.min(...dayNums) === 1 && Math.max(...dayNums) >= 28 && Math.max(...dayNums) <= 31) {
      return { part: 'day' };
    }
  }

  // 3. Birth-Year <select>: >= 25 four-digit years reaching into the past (rejects short future card-expiry lists!)
  if (dataOpts.length >= 25) {
    const years = texts
      .map((t, idx) => {
        const matchT = /^\d{4}$/.test(t) ? Number.parseInt(t, 10) : Number.NaN;
        if (Number.isFinite(matchT)) return matchT;
        const v = values[idx] ?? '';
        return /^\d{4}$/.test(v) ? Number.parseInt(v, 10) : Number.NaN;
      })
      .filter((y) => y >= 1900 && y <= 2100);

    if (years.length >= 25) {
      const minYear = Math.min(...years);
      const maxYear = Math.max(...years);
      // Must include historical birth years (not just future credit-card expiry years like 2024..2037)
      if (minYear <= 2005 && maxYear - minYear >= 24) {
        return {
          part: 'year',
          isStrongBirthYearRange: minYear <= 1995 && maxYear - minYear >= 35,
        };
      }
    }
  }

  return null;
}

function detectInputDatePart(input: HTMLInputElement): DatePartKind | null {
  const signal = [
    extractLabelText(input),
    input.getAttribute('name') || '',
    input.getAttribute('id') || '',
    input.getAttribute('placeholder') || '',
    input.getAttribute('aria-label') || '',
  ]
    .join(' ')
    .toLowerCase();

  if (/\b(?:yyyy|yy|year|yr)\b/.test(signal)) return 'year';
  if (/\b(?:mm|month|mon)\b/.test(signal)) return 'month';
  if (/\b(?:dd|day)\b/.test(signal)) return 'day';
  return null;
}

function makeDobClassification(part: DatePartKind): FieldClassification {
  if (part === 'day') {
    return {
      fieldKey: 'dobDay',
      label: 'Birth Day',
      category: 'identity',
      confidence: 0.96,
      isCustom: false,
      tokens: ['birth', 'day'],
    };
  }
  if (part === 'month') {
    return {
      fieldKey: 'dobMonth',
      label: 'Birth Month',
      category: 'identity',
      confidence: 0.96,
      isCustom: false,
      tokens: ['birth', 'month'],
    };
  }
  return {
    fieldKey: 'dobYear',
    label: 'Birth Year',
    category: 'identity',
    confidence: 0.96,
    isCustom: false,
    tokens: ['birth', 'year'],
  };
}

function scorePhonePriority(element: Element): number {
  const raw = [
    extractLabelText(element),
    element.getAttribute('name') || '',
    element.getAttribute('id') || '',
    element.getAttribute('placeholder') || '',
  ].join(' ');
  const tokens = new Set(tokenizeSignal(raw));

  if (
    tokens.has('cell') ||
    tokens.has('cellphone') ||
    tokens.has('mobile') ||
    tokens.has('whatsapp')
  ) {
    return 3;
  }
  if (tokens.has('work') || tokens.has('business') || tokens.has('office')) {
    return 0;
  }
  if (tokens.has('home') || tokens.has('landline') || tokens.has('residence')) {
    return 1;
  }
  return 2;
}

function getFormScopeKey(element: Element): Element | Document {
  return element.closest('form') ?? element.ownerDocument;
}

function isDocumentNode(node: Document | Element): node is Document {
  return node.nodeType === 9;
}

function collectElementsInScope(root: Document | Element): Element[] {
  if (isDocumentNode(root)) {
    return collectTrackableElements(root);
  }
  const doc = root.ownerDocument;
  if (!doc) return [];
  return collectTrackableElements(doc).filter((el) => root.contains(el));
}

/**
 * Holistic 4-Pass Form Field Parser (Autofill Engine v2).
 *
 * Unlike single-field classification, `parseFormFields` analyzes the full form at once:
 *  - Pass 1: Collects all trackable controls in document order.
 *  - Pass 2: Hard-vetoes sensitive/payment controls via label-aware `checkSensitiveField`.
 *  - Pass 3: Detects split 3-control Date of Birth clusters (<select> and <input>) using
 *            group labels + option-set distributions while rejecting Card Expiration selects.
 *  - Pass 4: Classifies remaining controls and resolves multi-phone priority (preferring
 *            Cell/Mobile over Home/Work when multiple phone fields appear in the same form).
 */
export function parseFormFields(
  root: Document | Element,
  options?: {
    rules?: Partial<ExclusionRules>;
    allowCustom?: boolean;
    allowManualOnly?: boolean;
  }
): Map<Element, FieldClassification> {
  const elements = collectElementsInScope(root);
  const result = new Map<Element, FieldClassification>();
  const blocked = new Set<Element>();

  // Pass 2: Security boundary veto
  for (const el of elements) {
    if (checkSensitiveField(el, options?.rules).blocked) {
      blocked.add(el);
    }
  }

  // Pass 3: Split Date-of-Birth 3-control cluster solver (grouped by immediate parent container)
  const byParent = new Map<Element, Element[]>();
  for (const el of elements) {
    if (blocked.has(el)) continue;
    const parent = el.parentElement;
    if (!parent) continue;
    const list = byParent.get(parent);
    if (list) list.push(el);
    else byParent.set(parent, [el]);
  }

  for (const group of byParent.values()) {
    if (group.length < 2 || group.length > 4) continue;

    const groupLabel = extractGroupLabelText(group[0]!);
    const groupAttrs = group
      .map(
        (el) =>
          `${el.getAttribute('name') || ''} ${el.getAttribute('id') || ''} ${extractLabelText(el)}`
      )
      .join(' ');
    const combinedContext = `${groupLabel} ${groupAttrs}`;

    if (NON_DOB_DATE_CONTEXT_RE.test(combinedContext)) {
      continue;
    }

    const selects = group.filter((el): el is HTMLSelectElement => el instanceof HTMLSelectElement);
    if (selects.length === 3) {
      const detections = selects.map((sel) => ({ sel, det: detectSelectDatePart(sel) }));
      const parts = new Set(detections.map((d) => d.det?.part).filter(Boolean));
      const hasStrongYear = detections.some((d) => d.det?.isStrongBirthYearRange === true);
      const hasDobContext = DOB_GROUP_LABEL_RE.test(combinedContext);

      if (parts.size === 3 && (hasDobContext || hasStrongYear)) {
        for (const { sel, det } of detections) {
          if (det) {
            result.set(sel, makeDobClassification(det.part));
          }
        }
        continue;
      }
    }

    const textInputs = group.filter(
      (el): el is HTMLInputElement =>
        el instanceof HTMLInputElement &&
        ['text', 'number', 'tel'].includes(
          (el.getAttribute('type') || el.type || 'text').toLowerCase()
        )
    );
    if (textInputs.length === 3 && DOB_GROUP_LABEL_RE.test(combinedContext)) {
      const detections = textInputs.map((inp) => ({ inp, part: detectInputDatePart(inp) }));
      const parts = new Set(detections.map((d) => d.part).filter(Boolean));
      if (parts.size === 3) {
        for (const { inp, part } of detections) {
          if (part) {
            result.set(inp, makeDobClassification(part));
          }
        }
      }
    }
  }

  // Pass 4A: Classify remaining fields
  for (const el of elements) {
    if (blocked.has(el) || result.has(el)) continue;
    const cls = classifyElement(el, options);
    if (cls) {
      result.set(el, cls);
    }
  }

  // Pass 4B: Multi-phone prioritization per form (Cell/Mobile wins; avoid duplicating into Home/Work)
  const phoneByForm = new Map<Element | Document, Element[]>();
  for (const [el, cls] of result.entries()) {
    if (cls.fieldKey !== 'phone') continue;
    const scope = getFormScopeKey(el);
    const list = phoneByForm.get(scope);
    if (list) list.push(el);
    else phoneByForm.set(scope, [el]);
  }

  for (const phones of phoneByForm.values()) {
    if (phones.length <= 1) continue;
    const scored = phones.map((el) => ({ el, priority: scorePhonePriority(el) }));
    const maxPriority = Math.max(...scored.map((s) => s.priority));
    // Keep only the top-priority phone field (preferring Cell/Mobile over Home/Work)
    let keptOne = false;
    for (const item of scored) {
      if (item.priority === maxPriority && !keptOne) {
        keptOne = true;
      } else {
        result.delete(item.el);
      }
    }
  }

  return result;
}
