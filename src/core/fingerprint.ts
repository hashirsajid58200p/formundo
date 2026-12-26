import { isAriaCombobox, isTrackableElement } from './sensitiveGuard';
import type { FieldFingerprint, FieldKind, FieldSnapshot } from './types';

const DYNAMIC_ID_PATTERNS: RegExp[] = [
  /^:r[0-9a-z]+:$/i, // React useId()
  /^radix-:r[0-9a-z]+:/i,
  /^(?:input|field|textarea|select|el|ember|mui|downshift|headlessui|react-select)[-_]?\d{2,}/i,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, // UUID
  /[0-9a-f]{12,}/i, // long hex hash
  /\d{4,}$/, // trailing random digits (e.g. work-field-94821)
];

export function getCanonicalUrl(rawUrl: string): {
  canonicalUrl: string;
  origin: string;
  pathname: string;
} {
  try {
    const parsed = new URL(rawUrl);
    const normalizedPath =
      parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
    const origin = parsed.origin === 'null' ? `${parsed.protocol}//local` : parsed.origin;
    return {
      canonicalUrl: `${origin}${normalizedPath}`,
      origin,
      pathname: normalizedPath,
    };
  } catch {
    return {
      canonicalUrl: rawUrl,
      origin: 'unknown',
      pathname: '/',
    };
  }
}

export function isLikelyDynamicId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed) return true;
  return DYNAMIC_ID_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function getFieldKind(element: Element): FieldKind {
  if (element instanceof HTMLTextAreaElement) return 'textarea';
  if (element instanceof HTMLSelectElement) return 'select';
  if (element instanceof HTMLInputElement) return 'input';
  // ARIA comboboxes behave like selects for matching/restore.
  if (isAriaCombobox(element)) return 'select';
  return 'contenteditable';
}

export function getShadowHostPath(element: Element): {
  inShadowDom: boolean;
  shadowHostTags: string[];
} {
  const hostTags: string[] = [];
  let root = element.getRootNode();

  while (root instanceof ShadowRoot) {
    const host = root.host;
    hostTags.unshift(host.tagName.toLowerCase());
    root = host.getRootNode();
  }

  return {
    inShadowDom: hostTags.length > 0,
    shadowHostTags: hostTags,
  };
}

const NON_LABEL_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'img',
  'button',
  'a',
  'nav',
  'header',
  'footer',
  'ul',
  'ol',
  'h1',
  'h2',
  'input',
  'select',
  'textarea',
  'form',
  'table',
  'hr',
  'br',
]);

const FORM_CONTROL_SELECTOR =
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [contenteditable="true"], [role="combobox"]';

function cleanConciseLabel(raw: string | null | undefined, maxLen = 80): string {
  if (!raw) return '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > maxLen) return '';
  // Reject strings that are purely punctuation/symbols
  if (!/[a-zA-Z0-9\p{L}]/u.test(cleaned)) return '';
  return cleaned;
}

function getTextOnlyElementLabel(el: Element | null, maxLen = 80): string {
  if (!el) return '';
  const tag = el.tagName.toLowerCase();
  if (NON_LABEL_TAGS.has(tag)) return '';
  if (el.querySelector(FORM_CONTROL_SELECTOR)) return '';
  return cleanConciseLabel(el.textContent, maxLen);
}

function findStructuralRowLabel(element: Element, maxControlsInWrapper: number): string {
  // 1. Table cell layout: <tr><td>First Name</td><td><input /></td></tr>
  const td = element.closest('td');
  if (td && td.querySelectorAll(FORM_CONTROL_SELECTOR).length <= maxControlsInWrapper) {
    const prevCell = td.previousElementSibling;
    const prevCellLabel = getTextOnlyElementLabel(prevCell);
    if (prevCellLabel) return prevCellLabel;

    // Stacked header table: <thead><tr><th>Email</th></tr></thead><tbody><tr><td><input /></td></tr></tbody>
    const tr = td.parentElement;
    if (tr && tr.tagName.toLowerCase() === 'tr') {
      const colIndex = Array.from(tr.children).indexOf(td);
      const table = td.closest('table');
      if (colIndex >= 0 && table) {
        const headerRow =
          tr.previousElementSibling?.tagName.toLowerCase() === 'tr'
            ? tr.previousElementSibling
            : table.querySelector('thead tr');
        const headerCell = headerRow?.children[colIndex] ?? null;
        if (headerCell && headerCell.tagName.toLowerCase() === 'th') {
          const thLabel = getTextOnlyElementLabel(headerCell);
          if (thLabel) return thLabel;
        }
      }
    }
  }

  // 2. Definition list layout: <dl><dt>LinkedIn</dt><dd><input /></dd></dl>
  const dd = element.closest('dd');
  if (dd && dd.querySelectorAll(FORM_CONTROL_SELECTOR).length <= maxControlsInWrapper) {
    const prev = dd.previousElementSibling;
    if (prev && prev.tagName.toLowerCase() === 'dt') {
      const dtLabel = getTextOnlyElementLabel(prev);
      if (dtLabel) return dtLabel;
    }
  }

  // 3. Flex / Grid / Bootstrap row wrappers: <div class="row"><div class="col">Label</div><div class="col"><input></div></div>
  let wrapper: Element | null = element.parentElement;
  for (let depth = 0; depth < 2 && wrapper; depth += 1) {
    const wrapperTag = wrapper.tagName.toLowerCase();
    if (
      wrapperTag === 'form' ||
      wrapperTag === 'body' ||
      wrapperTag === 'html' ||
      wrapperTag === 'main' ||
      wrapperTag === 'section' ||
      wrapperTag === 'table' ||
      wrapperTag === 'tbody'
    ) {
      break;
    }

    const controlCount = wrapper.querySelectorAll(FORM_CONTROL_SELECTOR).length;
    if (controlCount > maxControlsInWrapper) {
      break;
    }

    const rowParent = wrapper.parentElement;
    if (rowParent) {
      const rowTag = rowParent.tagName.toLowerCase();
      if (rowTag !== 'body' && rowTag !== 'html') {
        const prevSib = wrapper.previousElementSibling;
        if (prevSib) {
          const isCompactRow = rowParent.children.length <= 3;
          const prevTag = prevSib.tagName.toLowerCase();
          const prevClass = (prevSib.getAttribute('class') || '').toLowerCase();
          const looksLikeLabelEl =
            prevTag === 'label' ||
            prevTag === 'dt' ||
            prevTag === 'th' ||
            /\b(label|caption|title|prompt|col-|field-label)\b/.test(prevClass);
          if (isCompactRow || looksLikeLabelEl) {
            const sibLabel = getTextOnlyElementLabel(prevSib);
            if (sibLabel) return sibLabel;
          }
        }
      }
    }

    wrapper = wrapper.parentElement;
  }

  return '';
}

function findVisualProximityLabel(element: Element): string {
  if (typeof element.getBoundingClientRect !== 'function') return '';
  const elRect = element.getBoundingClientRect();
  if (elRect.width <= 0 || elRect.height <= 0) return '';

  const scope =
    element.closest('form, [role="form"], fieldset') ??
    element.parentElement?.parentElement ??
    null;
  if (!scope) return '';

  const candidates = scope.querySelectorAll('label, span, div, p, td, th, dt, strong, b, h3, h4, h5, h6');
  let bestText = '';
  let bestDistance = Number.POSITIVE_INFINITY;
  const elCenterY = elRect.top + elRect.height / 2;

  for (const cand of Array.from(candidates)) {
    if (cand === element || cand.contains(element)) continue;
    // Skip container wrappers that have child elements with text (prefer leaf text nodes)
    if (cand.children.length > 2) continue;
    const text = getTextOnlyElementLabel(cand, 70);
    if (!text) continue;

    const r = cand.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.height > 64) continue;

    const candCenterY = r.top + r.height / 2;
    const verticalDelta = Math.abs(elCenterY - candCenterY);
    const horizontalGapLeft = elRect.left - r.right;
    const verticalGapAbove = elRect.top - r.bottom;
    const horizontalOverlap =
      Math.min(elRect.right, r.right) - Math.max(elRect.left, r.left);
    const leftAligned = Math.abs(elRect.left - r.left) <= 24;

    // Label to the left on the same horizontal row
    if (
      verticalDelta <= Math.max(elRect.height, 24) * 0.85 &&
      horizontalGapLeft >= -4 &&
      horizontalGapLeft <= 48
    ) {
      const dist = horizontalGapLeft + verticalDelta * 0.5;
      if (dist < bestDistance) {
        bestDistance = dist;
        bestText = text;
      }
      continue;
    }

    // Label directly above the input
    if (
      verticalGapAbove >= -4 &&
      verticalGapAbove <= 28 &&
      (leftAligned || horizontalOverlap > 12)
    ) {
      const dist = verticalGapAbove + Math.abs(elRect.left - r.left) * 0.4 + 10;
      if (dist < bestDistance) {
        bestDistance = dist;
        bestText = text;
      }
    }
  }

  return bestText;
}

/**
 * Extracts a shared group label for multi-control rows (e.g., "Date Of Birth"
 * above/beside 3 Month/Day/Year <select> elements, or "Card Expiration Date"
 * beside 2 expiry <select> elements).
 */
export function extractGroupLabelText(element: Element): string {
  const rowLabel = findStructuralRowLabel(element, 4);
  if (rowLabel) return rowLabel;

  const fieldset = element.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  const legendText = cleanConciseLabel(legend?.textContent);
  if (legendText) return legendText;

  // Check first text-only child inside the shared group container (e.g. <div><span>Date of Birth</span><select/><select/><select/></div>)
  const parent = element.parentElement;
  if (parent) {
    const controls = parent.querySelectorAll(FORM_CONTROL_SELECTOR).length;
    if (controls >= 2 && controls <= 4) {
      const firstChild = parent.firstElementChild;
      if (firstChild && firstChild !== element) {
        const firstLabel = getTextOnlyElementLabel(firstChild);
        if (firstLabel) return firstLabel;
      }
    }
  }

  return '';
}

const LABEL_CACHE_TTL_MS = 500;
const labelTextCache = new WeakMap<Element, { value: string; ts: number }>();

function computeLabelTextUncached(element: Element): string {
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel?.trim()) return ariaLabel.replace(/\s+/g, ' ').trim();

  const root = element.getRootNode() as Document | ShadowRoot;

  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const texts: string[] = [];
    for (const id of labelledBy.split(/\s+/)) {
      const target = root.getElementById?.(id) ?? element.ownerDocument?.getElementById(id);
      if (target?.textContent?.trim()) texts.push(target.textContent.trim());
    }
    if (texts.length > 0) return texts.join(' ').replace(/\s+/g, ' ').trim();
  }

  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    if (element.labels && element.labels.length > 0) {
      const text = Array.from(element.labels)
        .map((l) => l.textContent?.trim() ?? '')
        .filter(Boolean)
        .join(' ');
      if (text) return text.replace(/\s+/g, ' ').trim();
    }
  }

  const id = element.getAttribute('id');
  if (id) {
    const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
    const explicitLabel = root.querySelector?.(`label[for="${escapedId}"]`);
    if (explicitLabel?.textContent?.trim()) {
      return explicitLabel.textContent.replace(/\s+/g, ' ').trim();
    }
  }

  const parentLabel = element.closest('label');
  if (parentLabel) {
    const clone = parentLabel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input, textarea, select').forEach((n) => n.remove());
    const text = clone.textContent?.replace(/\s+/g, ' ').trim();
    if (text) return text;
  }

  // Common SPA / Shadow DOM pattern: preceding text-only label/span/div/p sibling
  const prev = element.previousElementSibling;
  const prevText = getTextOnlyElementLabel(prev);
  if (prevText) {
    return prevText;
  }

  // Structural single-control row layout (<table>, <dl>, Bootstrap/Tailwind flex/grid rows)
  const structural = findStructuralRowLabel(element, 1);
  if (structural) {
    return structural;
  }

  // Geometric visual proximity fallback (when running in real browser layout engine)
  const visual = findVisualProximityLabel(element);
  if (visual) {
    return visual;
  }

  return '';
}

export function extractLabelText(element: Element): string {
  const now = Date.now();
  const cached = labelTextCache.get(element);
  if (cached && now - cached.ts < LABEL_CACHE_TTL_MS) {
    return cached.value;
  }
  const value = computeLabelTextUncached(element);
  labelTextCache.set(element, { value, ts: now });
  return value;
}

function isInsideFormUndoUi(element: Element): boolean {
  if (element.closest('[data-formundo-ui="true"]')) return true;
  let root = element.getRootNode();
  while (root instanceof ShadowRoot) {
    if (root.host.getAttribute('data-formundo-ui') === 'true') return true;
    root = root.host.getRootNode();
  }
  return false;
}

export function resolveEditableRoot(target: EventTarget | null): Element | null {
  if (!(target instanceof Node)) return null;
  let el: Element | null = target instanceof Element ? target : target.parentElement;
  if (!el || isInsideFormUndoUi(el)) return null;

  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    return isTrackableElement(el) ? el : null;
  }

  // Walk up for ARIA combobox trigger
  let cursor: Element | null = el;
  while (cursor) {
    if (isAriaCombobox(cursor) && isTrackableElement(cursor)) {
      return cursor;
    }
    cursor = cursor.parentElement;
  }

  // Walk up to outermost contenteditable host within the same root
  let editableRoot: Element | null = null;
  cursor = el;
  while (cursor) {
    if (cursor instanceof HTMLElement) {
      const ce = cursor.getAttribute('contenteditable');
      if (ce === '' || ce === 'true' || ce === 'plaintext-only' || cursor.isContentEditable) {
        editableRoot = cursor;
      } else if (editableRoot) {
        break;
      }
    }
    cursor = cursor.parentElement;
  }

  return editableRoot && isTrackableElement(editableRoot) ? editableRoot : null;
}

export function collectTrackableElements(root: Document | ShadowRoot): Element[] {
  const results: Element[] = [];

  const walk = (container: Document | ShadowRoot | Element): void => {
    const children = container.children;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (!child) continue;

      if (child.getAttribute('data-formundo-ui') === 'true') {
        continue;
      }

      if (
        child instanceof HTMLInputElement ||
        child instanceof HTMLTextAreaElement ||
        child instanceof HTMLSelectElement
      ) {
        if (isTrackableElement(child)) {
          results.push(child);
        }
      } else if (child instanceof HTMLElement) {
        if (isAriaCombobox(child) && isTrackableElement(child)) {
          results.push(child);
        }
        const ce = child.getAttribute('contenteditable');
        const isEditableHost = ce === '' || ce === 'true' || ce === 'plaintext-only';
        if (isEditableHost) {
          results.push(child);
          // Do not descend into child nodes of a contenteditable editor
          continue;
        }
      }

      if (child.shadowRoot) {
        walk(child.shadowRoot);
      }

      if (child.children.length > 0) {
        walk(child);
      }
    }
  };

  walk(root);
  return results;
}

function computeSemanticSignature(element: Element): {
  baseSignature: string;
  kind: FieldKind;
  tagName: string;
  inputType: string;
  label: string;
  placeholder: string;
  name: string;
  autocomplete: string;
  id: string;
  inShadowDom: boolean;
  shadowHostTags: string[];
} {
  const kind = getFieldKind(element);
  const tagName = element.tagName.toLowerCase();
  const inputType =
    element instanceof HTMLInputElement
      ? (element.getAttribute('type') || element.type || 'text').toLowerCase()
      : kind;
  const label = extractLabelText(element);
  const placeholder = (element.getAttribute('placeholder') || '').trim();
  const name = (element.getAttribute('name') || '').trim();
  const autocomplete = (element.getAttribute('autocomplete') || '').trim().toLowerCase();
  const id = (element.getAttribute('id') || '').trim();
  const { inShadowDom, shadowHostTags } = getShadowHostPath(element);

  const stableId = !isLikelyDynamicId(id) ? normalizeToken(id) : '';
  const parts = [
    kind,
    tagName,
    inputType,
    shadowHostTags.join('>'),
    normalizeToken(label),
    normalizeToken(name),
    normalizeToken(placeholder),
    autocomplete,
    stableId,
  ];

  return {
    baseSignature: parts.join('|'),
    kind,
    tagName,
    inputType,
    label,
    placeholder,
    name,
    autocomplete,
    id,
    inShadowDom,
    shadowHostTags,
  };
}

export function fingerprintElement(
  element: Element,
  doc: Document,
  rawUrl: string,
  cachedElements?: Element[]
): FieldFingerprint {
  const { canonicalUrl, origin, pathname } = getCanonicalUrl(rawUrl);
  const allElements = cachedElements ?? collectTrackableElements(doc);
  const meta = computeSemanticSignature(element);

  const fieldIndex = Math.max(0, allElements.indexOf(element));

  // Count duplicate semantic signatures prior to this element so unlabeled repeated fields stay distinct
  let sameSignatureIndex = 0;
  for (const candidate of allElements) {
    if (candidate === element) break;
    if (computeSemanticSignature(candidate).baseSignature === meta.baseSignature) {
      sameSignatureIndex += 1;
    }
  }

  const keyInput = `${meta.baseSignature}#${sameSignatureIndex}`;
  const fieldKey = `fu_${fnv1aHash(keyInput)}_${sameSignatureIndex}`;

  return {
    fieldKey,
    canonicalUrl,
    origin,
    pathname,
    tagName: meta.tagName,
    inputType: meta.inputType,
    kind: meta.kind,
    label: meta.label,
    placeholder: meta.placeholder,
    name: meta.name,
    autocomplete: meta.autocomplete,
    id: meta.id,
    inShadowDom: meta.inShadowDom,
    shadowHostTags: meta.shadowHostTags,
    fieldIndex,
  };
}

export function findMatchingElement(
  snapshot: FieldSnapshot,
  doc: Document,
  rawUrl: string,
  cachedElements?: Element[]
): Element | null {
  const elements = cachedElements ?? collectTrackableElements(doc);
  if (elements.length === 0) return null;

  const fingerprinted = elements.map((el) => ({
    el,
    fp: fingerprintElement(el, doc, rawUrl, elements),
  }));

  // Tier 1: Exact semantic fieldKey match
  const exact = fingerprinted.find((item) => item.fp.fieldKey === snapshot.fieldKey);
  if (exact) return exact.el;

  // Tier 2: Weighted multi-signal semantic match (resilient to minor DOM edits)
  let bestEl: Element | null = null;
  let bestScore = 0;

  const targetLabel = normalizeToken(snapshot.payload.label);
  const targetName = normalizeToken(snapshot.payload.name);
  const targetPlaceholder = normalizeToken(snapshot.payload.placeholder);
  const targetHosts = snapshot.fingerprintMeta.shadowHostTags.join('>');

  for (const { el, fp } of fingerprinted) {
    if (fp.kind !== snapshot.kind) continue;

    let score = 0;
    if (targetLabel && normalizeToken(fp.label) === targetLabel) score += 45;
    if (targetName && normalizeToken(fp.name) === targetName) score += 40;
    if (targetPlaceholder && normalizeToken(fp.placeholder) === targetPlaceholder) score += 25;
    if (
      snapshot.fingerprintMeta.autocomplete &&
      fp.autocomplete === snapshot.fingerprintMeta.autocomplete
    ) {
      score += 15;
    }
    if (targetHosts && fp.shadowHostTags.join('>') === targetHosts) score += 15;
    if (fp.fieldIndex === snapshot.fingerprintMeta.fieldIndex) score += 10;

    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }

  return bestScore >= 40 ? bestEl : null;
}
