import { collectTrackableElements, findMatchingElement } from './fingerprint';
import { checkSensitiveField } from './sensitiveGuard';
import type { ExclusionRules, FieldSnapshot } from './types';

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
  element.style.outline = '2px solid #3d87ff';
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

export function restoreElementSnapshot(
  element: Element,
  snapshot: FieldSnapshot,
  rules?: Partial<ExclusionRules>,
  options?: { highlight?: boolean }
): RestoreFieldResult {
  const label = snapshot.payload.label || snapshot.payload.name || snapshot.fieldKey;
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
