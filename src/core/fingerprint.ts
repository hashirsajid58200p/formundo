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

export function extractLabelText(element: Element): string {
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

  // Common SPA / Shadow DOM pattern: preceding <label> sibling inside wrapper container
  const prev = element.previousElementSibling;
  if (prev && prev.tagName.toLowerCase() === 'label' && prev.textContent?.trim()) {
    return prev.textContent.replace(/\s+/g, ' ').trim();
  }

  return '';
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
