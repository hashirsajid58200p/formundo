import { extractLabelText, collectTrackableElements, findMatchingElement } from './fingerprint';
import { parseFormFields } from './formParser';
import { formatDateForTarget, formatLinkForTarget, normalizeLink } from './normalizer';
import {
  MANUAL_ONLY_FIELD_KEYS,
  isMiddleInitialField,
  matchSelectOptionValue,
  resolveProfileSuggestionsForElement,
} from './semanticClassifier';
import { checkSensitiveField, isAriaCombobox } from './sensitiveGuard';
import type { ExclusionRules, FieldSnapshot, ProfileFieldEntry } from './types';

function isLinkProfileField(fieldKey: string): boolean {
  const key = fieldKey.toLowerCase();
  return (
    key === 'linkedin' ||
    key === 'github' ||
    key === 'twitter' ||
    key === 'instagram' ||
    key === 'facebook' ||
    key === 'website' ||
    key.includes('linkedin') ||
    key.includes('github') ||
    key.includes('twitter') ||
    key.includes('instagram') ||
    key.includes('facebook') ||
    key.includes('website') ||
    key.includes('portfolio')
  );
}

function formatProfileValueForElement(fieldKey: string, value: string, element: Element): string {
  const inputType =
    element instanceof HTMLInputElement
      ? (element.getAttribute('type') || element.type || 'text').toLowerCase()
      : element.tagName.toLowerCase();

  if (fieldKey === 'middleName' && isMiddleInitialField(element)) {
    return value.trim().charAt(0).toUpperCase();
  }

  if (fieldKey === 'dateOfBirth') {
    return formatDateForTarget(value, {
      inputType,
      name: (element.getAttribute('name') || '').trim(),
      label: extractLabelText(element),
      placeholder: (element.getAttribute('placeholder') || '').trim(),
      pattern: (element.getAttribute('pattern') || '').trim(),
    });
  }

  if (!isLinkProfileField(fieldKey)) return value;
  const link = normalizeLink(fieldKey, value);
  if (!link) return value;

  const maxLength =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.maxLength > 0
        ? element.maxLength
        : undefined
      : undefined;

  return formatLinkForTarget(link, {
    inputType,
    name: (element.getAttribute('name') || '').trim(),
    label: extractLabelText(element),
    placeholder: (element.getAttribute('placeholder') || '').trim(),
    maxLength,
  });
}

export type RestoreMethod =
  | 'native-setter'
  | 'clipboard-paste'
  | 'exec-command'
  | 'direct-text'
  | 'skipped'
  | 'not-found';

export interface RestoreFieldResult {
  fieldKey: string;
  label: string;
  restored: boolean;
  method: RestoreMethod;
  reason?: string;
}

export interface RestoreFormResult {
  restoredCount: number;
  skippedCount: number;
  failedCount: number;
  details: RestoreFieldResult[];
}

interface ReactTrackableElement extends Element {
  _valueTracker?: {
    setValue(value: string): void;
  };
}

function getNativeValueSetter(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
): ((this: HTMLElement, value: string) => void) | undefined {
  if (element instanceof HTMLInputElement) {
    return Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  }
  if (element instanceof HTMLTextAreaElement) {
    return Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  }
  return Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
}

function dispatchValueEvents(element: Element, value: string): void {
  let inputEvent: Event;
  if (typeof InputEvent === 'function') {
    try {
      inputEvent = new InputEvent('input', {
        bubbles: true,
        composed: true,
        inputType: 'insertReplacementText',
        data: value,
      });
    } catch {
      inputEvent = new Event('input', { bubbles: true, composed: true });
    }
  } else {
    inputEvent = new Event('input', { bubbles: true, composed: true });
  }

  element.dispatchEvent(inputEvent);
  element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}

function flashRestoredOutline(element: Element): void {
  if (!(element instanceof HTMLElement)) return;
  const prevTransition = element.style.transition;
  const prevOutline = element.style.outline;
  const prevOutlineOffset = element.style.outlineOffset;

  element.style.transition = 'outline-color 300ms ease';
  element.style.outline = '2px solid #F95C4B';
  element.style.outlineOffset = '2px';

  setTimeout(() => {
    element.style.outline = prevOutline;
    element.style.outlineOffset = prevOutlineOffset;
    element.style.transition = prevTransition;
  }, 900);
}

function restoreStandardControl(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
  selectionStart?: number,
  selectionEnd?: number
): RestoreMethod {
  const prevValue = element.value;
  const setter = getNativeValueSetter(element);
  if (setter) {
    setter.call(element, value);
  } else {
    element.value = value;
  }

  // Ensure React's internal value tracker detects the mutation
  const tracker = (element as ReactTrackableElement)._valueTracker;
  if (tracker && typeof tracker.setValue === 'function') {
    tracker.setValue(prevValue);
  }

  dispatchValueEvents(element, value);

  if (
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    typeof selectionStart === 'number' &&
    typeof selectionEnd === 'number'
  ) {
    try {
      element.setSelectionRange(selectionStart, selectionEnd);
    } catch {
      // Ignore input types that reject setSelectionRange
    }
  }

  return 'native-setter';
}

function restoreAriaCombobox(element: HTMLElement, value: string): RestoreMethod {
  const desired = value.trim();
  if (!desired) return 'skipped';

  const listId = element.getAttribute('aria-controls');
  const list = listId ? element.ownerDocument.getElementById(listId) : null;
  const options = list
    ? Array.from(list.querySelectorAll('[role="option"]'))
    : Array.from(
        (element.parentElement ?? element).querySelectorAll('[role="option"]')
      );

  for (const opt of options) {
    const optVal = (opt.getAttribute('data-value') || opt.textContent || '').trim();
    if (optVal.toLowerCase() === desired.toLowerCase()) {
      if (typeof (opt as HTMLElement).click === 'function') {
        (opt as HTMLElement).click();
      }
      // Ensure visible label even if click was a no-op
      if ((element.innerText || element.textContent || '').trim() !== optVal) {
        element.textContent = optVal;
      }
      dispatchValueEvents(element, optVal);
      return 'native-setter';
    }
  }

  element.textContent = desired;
  dispatchValueEvents(element, desired);
  return 'direct-text';
}

function restoreContentEditable(
  element: HTMLElement,
  value: string,
  htmlValue?: string
): RestoreMethod {
  const doc = element.ownerDocument;
  const win = doc.defaultView;

  element.focus();

  const selection = win?.getSelection?.();
  if (selection && typeof doc.createRange === 'function') {
    const range = doc.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // Strategy 1: Synthetic ClipboardEvent("paste") for Lexical / ProseMirror / TipTap / Slate ASTs
  if (typeof DataTransfer === 'function' && typeof ClipboardEvent === 'function') {
    try {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', value);
      if (htmlValue) {
        clipboardData.setData('text/html', htmlValue);
      }

      const pasteEvent = new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
        composed: true,
      });

      element.dispatchEvent(pasteEvent);

      const normalizedAfter = (element.innerText || element.textContent || '').trim();
      if (pasteEvent.defaultPrevented || normalizedAfter === value.trim()) {
        return 'clipboard-paste';
      }
    } catch {
      // Fall through to execCommand fallback
    }
  }

  // Strategy 2: execCommand('insertText') preserves native undo stack in plain contenteditable
  if (typeof doc.execCommand === 'function') {
    try {
      const executed = doc.execCommand('insertText', false, value);
      const normalizedAfter = (element.innerText || element.textContent || '').trim();
      if (executed && normalizedAfter === value.trim()) {
        dispatchValueEvents(element, value);
        return 'exec-command';
      }
    } catch {
      // Fall through to direct text assignment
    }
  }

  // Strategy 3: Safe textContent fallback (never injects unsanitized innerHTML)
  element.textContent = value;
  dispatchValueEvents(element, value);
  return 'direct-text';
}

export function isElementVisibleForFill(element: Element): boolean {
  if (!element.isConnected) return false;

  if (element instanceof HTMLInputElement) {
    const type = (element.getAttribute('type') || element.type || 'text').toLowerCase();
    if (type === 'hidden' || element.disabled || element.readOnly) return false;
  } else if (element instanceof HTMLTextAreaElement) {
    if (element.disabled || element.readOnly) return false;
  } else if (element instanceof HTMLSelectElement) {
    if (element.disabled) return false;
  }

  const doc = element.ownerDocument;
  const win = doc?.defaultView;

  let isFixed = false;
  let current: Element | null = element;
  while (current) {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true'
    ) {
      return false;
    }

    if (win && typeof win.getComputedStyle === 'function') {
      const style = win.getComputedStyle(current);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      ) {
        return false;
      }
      const opacity = Number.parseFloat(style.opacity);
      if (!Number.isNaN(opacity) && opacity <= 0.01) {
        return false;
      }
      if (current === element && style.pointerEvents === 'none') {
        return false;
      }
      if (style.position === 'fixed') {
        isFixed = true;
      }
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') {
        return false;
      }
    }

    if (current.parentElement) {
      current = current.parentElement;
    } else {
      const root = current.getRootNode();
      current = root instanceof ShadowRoot ? root.host : null;
    }
  }

  // Layout-based checks run only in environments with a real layout engine
  // (e.g. Chromium/Firefox). Unit test DOMs like happy-dom report 0x0 for documentElement.
  const docRect = doc?.documentElement?.getBoundingClientRect?.();
  const hasLayout = Boolean(docRect && (docRect.width > 0 || docRect.height > 0));
  if (hasLayout && win && typeof element.getBoundingClientRect === 'function') {
    const rect = element.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) {
      return false;
    }

    if (isFixed) {
      if (
        rect.right <= 0 ||
        rect.bottom <= 0 ||
        rect.left >= win.innerWidth ||
        rect.top >= win.innerHeight
      ) {
        return false;
      }
    } else {
      const absRight = rect.right + (win.scrollX || 0);
      const absBottom = rect.bottom + (win.scrollY || 0);
      if (absRight <= 0 || absBottom <= 0) {
        return false;
      }
    }

    // Check ancestor overflow-hidden/clip containers with collapsed dimensions (sr-only / 1px traps)
    let parent: Element | null = element.parentElement;
    while (parent && parent !== doc.body && parent !== doc.documentElement) {
      const pStyle = win.getComputedStyle(parent);
      if (
        pStyle.overflow === 'hidden' ||
        pStyle.overflow === 'clip' ||
        pStyle.overflowX === 'hidden' ||
        pStyle.overflowY === 'hidden'
      ) {
        const pRect = parent.getBoundingClientRect();
        if (pRect.width < 4 || pRect.height < 4) {
          return false;
        }
      }
      parent = parent.parentElement;
    }
  }

  return true;
}

export function restoreElementSnapshot(
  element: Element,
  snapshot: FieldSnapshot,
  rules?: Partial<ExclusionRules>,
  options?: { highlight?: boolean }
): RestoreFieldResult {
  const label = snapshot.payload.label || snapshot.payload.name || snapshot.fieldKey;
  if (!isElementVisibleForFill(element)) {
    return {
      fieldKey: snapshot.fieldKey,
      label,
      restored: false,
      method: 'skipped',
      reason: 'element-not-visible',
    };
  }
  const guard = checkSensitiveField(element, rules, snapshot.payload.value);
  if (guard.blocked) {
    return {
      fieldKey: snapshot.fieldKey,
      label,
      restored: false,
      method: 'skipped',
      reason: guard.reason,
    };
  }

  let method: RestoreMethod;
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    method = restoreStandardControl(
      element,
      snapshot.payload.value,
      snapshot.payload.selectionStart,
      snapshot.payload.selectionEnd
    );
  } else if (element instanceof HTMLElement && isAriaCombobox(element)) {
    method = restoreAriaCombobox(element, snapshot.payload.value);
  } else if (element instanceof HTMLElement) {
    method = restoreContentEditable(
      element,
      snapshot.payload.value,
      snapshot.payload.htmlValue
    );
  } else {
    return {
      fieldKey: snapshot.fieldKey,
      label,
      restored: false,
      method: 'skipped',
      reason: 'unsupported-element',
    };
  }

  if (options?.highlight !== false) {
    flashRestoredOutline(element);
  }

  return {
    fieldKey: snapshot.fieldKey,
    label,
    restored: true,
    method,
  };
}

export async function restoreFormSnapshots(
  snapshots: FieldSnapshot[],
  doc: Document,
  rawUrl: string,
  options?: {
    rules?: Partial<ExclusionRules>;
    highlight?: boolean;
    batchWithRaf?: boolean;
  }
): Promise<RestoreFormResult> {
  const elements = collectTrackableElements(doc);
  const details: RestoreFieldResult[] = [];
  let restoredCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  const applyOne = (snap: FieldSnapshot): void => {
    const target = findMatchingElement(snap, doc, rawUrl, elements);
    const label = snap.payload.label || snap.payload.name || snap.fieldKey;

    if (!target) {
      failedCount += 1;
      details.push({
        fieldKey: snap.fieldKey,
        label,
        restored: false,
        method: 'not-found',
        reason: 'element-not-found',
      });
      return;
    }

    const result = restoreElementSnapshot(target, snap, options?.rules, {
      highlight: options?.highlight,
    });
    details.push(result);
    if (result.restored) {
      restoredCount += 1;
    } else {
      skippedCount += 1;
    }
  };

  const useRaf =
    options?.batchWithRaf === true && typeof globalThis.requestAnimationFrame === 'function';

  if (!useRaf) {
    for (const snap of snapshots) {
      applyOne(snap);
    }
  } else {
    const BATCH_SIZE = 15;
    for (let i = 0; i < snapshots.length; i += BATCH_SIZE) {
      const batch = snapshots.slice(i, i + BATCH_SIZE);
      await new Promise<void>((resolve) => {
        globalThis.requestAnimationFrame(() => {
          for (const snap of batch) applyOne(snap);
          resolve();
        });
      });
    }
  }

  return {
    restoredCount,
    skippedCount,
    failedCount,
    details,
  };
}

export function fillElementValue(
  element: Element,
  value: string,
  rules?: Partial<ExclusionRules>,
  options?: { highlight?: boolean }
): { filled: boolean; method: RestoreMethod; reason?: string } {
  if (!isElementVisibleForFill(element)) {
    return { filled: false, method: 'skipped', reason: 'element-not-visible' };
  }
  const guard = checkSensitiveField(element, rules, value);
  if (guard.blocked) {
    return { filled: false, method: 'skipped', reason: guard.reason };
  }

  let method: RestoreMethod;
  if (element instanceof HTMLSelectElement) {
    const matchedVal = matchSelectOptionValue(element, value);
    if (matchedVal === null) {
      return { filled: false, method: 'skipped', reason: 'no-matching-option' };
    }
    method = restoreStandardControl(element, matchedVal);
  } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    method = restoreStandardControl(element, value);
  } else if (element instanceof HTMLElement) {
    method = restoreContentEditable(element, value);
  } else {
    return { filled: false, method: 'skipped', reason: 'unsupported-element' };
  }

  if (options?.highlight !== false) {
    flashRestoredOutline(element);
  }

  return { filled: true, method };
}

function isElementFillableForAutofill(element: Element, targetValue: string): boolean {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.value.trim() === '';
  }
  if (element instanceof HTMLSelectElement) {
    const matchedVal = matchSelectOptionValue(element, targetValue);
    if (matchedVal === null) return false;
    // Only fill select if it currently sits on an empty/default first option and differs from target
    const isDefaultOrEmpty = element.value.trim() === '' || element.selectedIndex <= 0;
    return isDefaultOrEmpty && element.value !== matchedVal;
  }
  if (element instanceof HTMLElement) {
    const text = (element.innerText || element.textContent || '').trim();
    return text === '';
  }
  return false;
}

export function findAutofillTargets(
  profileFields: readonly ProfileFieldEntry[],
  doc: Document,
  rules?: Partial<ExclusionRules>
): Array<{ element: Element; value: string; fieldKey: string; label: string }> {
  if (profileFields.length === 0) return [];
  const hasSavedCustom = profileFields.some((f) => f.isCustom);
  const hasSavedManualOnly = profileFields.some((f) => MANUAL_ONLY_FIELD_KEYS.has(f.fieldKey));
  const parsed = parseFormFields(doc, {
    rules,
    allowCustom: hasSavedCustom,
    allowManualOnly: hasSavedManualOnly,
  });
  const targets: Array<{ element: Element; value: string; fieldKey: string; label: string }> = [];

  for (const [el, cls] of parsed.entries()) {
    if (!isElementVisibleForFill(el)) continue;
    const resolved = resolveProfileSuggestionsForElement(el, profileFields, rules, cls);
    if (!resolved || resolved.suggestions.length === 0) continue;
    const primary = resolved.suggestions[0]!;
    const formatted = formatProfileValueForElement(primary.fieldKey, primary.value, el);
    if (!isElementFillableForAutofill(el, formatted)) continue;
    targets.push({
      element: el,
      value: formatted,
      fieldKey: primary.fieldKey,
      label: primary.label,
    });
  }

  return targets;
}

export async function autofillFromProfile(
  profileFields: readonly ProfileFieldEntry[],
  doc: Document,
  options?: {
    rules?: Partial<ExclusionRules>;
    highlight?: boolean;
    batchWithRaf?: boolean;
  }
): Promise<{ filledCount: number; skippedCount: number }> {
  const targets = findAutofillTargets(profileFields, doc, options?.rules);
  let filledCount = 0;
  let skippedCount = 0;

  const applyOne = (item: (typeof targets)[number]) => {
    const res = fillElementValue(item.element, item.value, options?.rules, {
      highlight: options?.highlight,
    });
    if (res.filled) {
      filledCount += 1;
    } else {
      skippedCount += 1;
    }
  };

  const useRaf =
    options?.batchWithRaf === true && typeof globalThis.requestAnimationFrame === 'function';

  if (!useRaf) {
    for (const item of targets) applyOne(item);
  } else {
    const BATCH_SIZE = 15;
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      const batch = targets.slice(i, i + BATCH_SIZE);
      await new Promise<void>((resolve) => {
        globalThis.requestAnimationFrame(() => {
          for (const item of batch) applyOne(item);
          resolve();
        });
      });
    }
  }

  return { filledCount, skippedCount };
}
