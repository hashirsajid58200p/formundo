import { evaluateCaptureGate } from '../core/captureGate';
import { fingerprintElement, resolveEditableRoot } from '../core/fingerprint';
import { checkSensitiveField, isAriaCombobox } from '../core/sensitiveGuard';
import { isHostAllowedAlways } from '../core/storage';
import { buildDraftSavedReason } from '../core/whySaved';
import type { FieldFingerprint, SaveSnapshotInput, SnapshotReason, VaultConfig } from '../core/types';

/** Cap continuous typing so a long uninterrupted session still snapshots (~Phase 7). */
const MAX_WAIT_MS = 2000;

const COMBOBOX_PLACEHOLDER_RE =
  /^(select|choose|pick|please\s+select|work\s+authorization)(\b|[.…])/i;

const SUBMIT_VERB_RE =
  /^(submit|apply|send|save|continue|next|finish|complete|register|sign\s*up|create\s*account|confirm|post|publish|request|book|place\s*order|send\s*message|submit\s*application)(\b|\s|$)/i;

const NON_SUBMIT_VERB_RE =
  /^(cancel|back|previous|prev|reset|clear|close|dismiss|delete|remove|discard|search|filter|toggle|show|hide|expand|collapse|copy|edit|undo|redo)(\b|\s|$)/i;

export interface ExtractedValue {
  value: string;
  htmlValue?: string;
  selectionStart?: number;
  selectionEnd?: number;
}

interface TrackedFieldState {
  lastKnownValue: string;
  lastKnownHtml?: string;
  lastSavedValue: string;
  lastFingerprint: FieldFingerprint | null;
  lastFullUrl: string;
  lastPageTitle: string;
  timerId: ReturnType<typeof setTimeout> | null;
  maxWaitTimerId: ReturnType<typeof setTimeout> | null;
  pending: boolean;
}

export interface FormTrackerOptions {
  doc?: Document;
  win?: Window;
  config: VaultConfig;
  onSave: (input: SaveSnapshotInput) => Promise<void> | void;
  onPreWipe?: (input: SaveSnapshotInput) => void;
}

function isComboboxPlaceholder(text: string): boolean {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return true;
  return COMBOBOX_PLACEHOLDER_RE.test(trimmed) || /[…]$/.test(trimmed);
}

export function extractElementValue(element: Element): ExtractedValue {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    let selectionStart: number | undefined;
    let selectionEnd: number | undefined;
    try {
      selectionStart = element.selectionStart ?? undefined;
      selectionEnd = element.selectionEnd ?? undefined;
    } catch {
      // Some input types (e.g., email/number) throw when reading selectionStart
    }
    return {
      value: element.value,
      selectionStart,
      selectionEnd,
    };
  }

  if (element instanceof HTMLSelectElement) {
    return { value: element.value };
  }

  if (isAriaCombobox(element) && element instanceof HTMLElement) {
    const raw = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
    return { value: isComboboxPlaceholder(raw) ? '' : raw };
  }

  if (element instanceof HTMLElement) {
    const rawText =
      typeof element.innerText === 'string' && element.innerText.length > 0
        ? element.innerText
        : element.textContent ?? '';
    return {
      value: rawText.replace(/\r\n/g, '\n'),
      htmlValue: element.innerHTML,
    };
  }

  return { value: '' };
}

function isNativeSubmitControl(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLButtonElement) {
    const typeAttr = el.getAttribute('type');
    if (typeAttr) return typeAttr.toLowerCase() === 'submit';
    return Boolean(el.closest('form'));
  }
  if (el instanceof HTMLInputElement) {
    const type = (el.getAttribute('type') || el.type || '').toLowerCase();
    return type === 'submit' || type === 'image';
  }
  return el.getAttribute('type')?.toLowerCase() === 'submit';
}

export function isSubmitLikeButton(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.closest('[data-formundo-ui="true"]')) return false;
  if (isNativeSubmitControl(el)) return true;

  const tag = el.tagName.toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();
  const isButtonLike =
    tag === 'button' ||
    (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'button') ||
    role === 'button';

  if (!isButtonLike) return false;

  const text = (
    el.getAttribute('aria-label') ||
    (el instanceof HTMLInputElement ? el.value : el.innerText || el.textContent) ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  if (!text || text.length > 60) return false;
  if (NON_SUBMIT_VERB_RE.test(text)) return false;
  return SUBMIT_VERB_RE.test(text);
}

function findComboboxForOption(option: Element, doc: Document): Element | null {
  const listbox = option.closest('[role="listbox"]');
  if (listbox?.id) {
    const combos = doc.querySelectorAll('[role="combobox"]');
    for (const combo of combos) {
      if (combo.getAttribute('aria-controls') === listbox.id) return combo;
    }
  }
  const wrap = option.closest('[data-testid="ms-custom-dd"], .custom-dd') ?? option.parentElement;
  const nearby = wrap?.querySelector?.('[role="combobox"]');
  return nearby ?? null;
}

export class FormTracker {
  private readonly doc: Document;
  private readonly win: Window;
  private config: VaultConfig;
  private readonly onSave: (input: SaveSnapshotInput) => Promise<void> | void;
  private readonly onPreWipe?: (input: SaveSnapshotInput) => void;

  private readonly stateByElement = new WeakMap<Element, TrackedFieldState>();
  private readonly dirtyElements = new Set<Element>();
  public readonly enterClearedElements = new WeakSet<Element>();
  private readonly lastEnterAtByElement = new WeakMap<Element, number>();
  private suppressed = false;
  private started = false;

  constructor(options: FormTrackerOptions) {
    this.doc = options.doc ?? document;
    this.win = options.win ?? window;
    this.config = options.config;
    this.onSave = options.onSave;
    this.onPreWipe = options.onPreWipe;
  }

  updateConfig(config: VaultConfig): void {
    this.config = config;
  }

  runSuppressed<T>(fn: () => T): T {
    this.suppressed = true;
    try {
      return fn();
    } finally {
      this.suppressed = false;
    }
  }

  async runSuppressedAsync<T>(fn: () => Promise<T>): Promise<T> {
    this.suppressed = true;
    try {
      return await fn();
    } finally {
      this.suppressed = false;
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.win.addEventListener('input', this.handleInput, true);
    this.win.addEventListener('change', this.handleChange, true);
    this.win.addEventListener('focusin', this.handleFocusIn, true);
    this.win.addEventListener('keydown', this.handleKeyDown, true);
    this.win.addEventListener('click', this.handleClick, true);
    this.win.addEventListener('submit', this.handleSubmit, true);
    this.win.addEventListener('beforeunload', this.handleBeforeUnload, true);
    this.win.addEventListener('pagehide', this.handlePageHide, true);
    this.doc.addEventListener('visibilitychange', this.handleVisibilityChange, true);
    this.doc.addEventListener('freeze', this.handlePageHide, true);
  }

  destroy(): void {
    if (!this.started) return;
    this.started = false;
    this.win.removeEventListener('input', this.handleInput, true);
    this.win.removeEventListener('change', this.handleChange, true);
    this.win.removeEventListener('focusin', this.handleFocusIn, true);
    this.win.removeEventListener('keydown', this.handleKeyDown, true);
    this.win.removeEventListener('click', this.handleClick, true);
    this.win.removeEventListener('submit', this.handleSubmit, true);
    this.win.removeEventListener('beforeunload', this.handleBeforeUnload, true);
    this.win.removeEventListener('pagehide', this.handlePageHide, true);
    this.doc.removeEventListener('visibilitychange', this.handleVisibilityChange, true);
    this.doc.removeEventListener('freeze', this.handlePageHide, true);

    for (const el of this.dirtyElements) {
      const state = this.stateByElement.get(el);
      if (state?.timerId) clearTimeout(state.timerId);
      if (state?.maxWaitTimerId) clearTimeout(state.maxWaitTimerId);
    }
    this.dirtyElements.clear();
  }

  private resolveTargetFromEvent(event: Event): Element | null {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const primaryTarget = path.length > 0 ? path[0] ?? event.target : event.target;
    return resolveEditableRoot(primaryTarget);
  }

  private getOrCreateState(element: Element): TrackedFieldState {
    let state = this.stateByElement.get(element);
    if (!state) {
      const initial = extractElementValue(element);
      state = {
        lastKnownValue: initial.value,
        lastKnownHtml: initial.htmlValue,
        lastSavedValue: '',
        lastFingerprint: null,
        lastFullUrl: this.win.location?.href ?? 'https://localhost/',
        lastPageTitle: this.doc.title || '',
        timerId: null,
        maxWaitTimerId: null,
        pending: false,
      };
      this.stateByElement.set(element, state);
    }
    return state;
  }

  private handleFocusIn = (event: Event): void => {
    if (!this.config.enabled || this.suppressed) return;
    const element = this.resolveTargetFromEvent(event);
    if (!element) return;

    const extracted = extractElementValue(element);
    if (checkSensitiveField(element, this.config.exclusions, extracted.value).blocked) {
      return;
    }

    const state = this.getOrCreateState(element);
    if (extracted.value.length > 0 && state.lastKnownValue.length === 0) {
      state.lastKnownValue = extracted.value;
      state.lastKnownHtml = extracted.htmlValue;
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.config.enabled || this.suppressed) return;
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const element = this.resolveTargetFromEvent(event);
    if (!element) return;
    const before = extractElementValue(element).value.trim();
    if (!before) return;

    this.lastEnterAtByElement.set(element, Date.now());
    const checkCleared = () => {
      if (!element.isConnected) return;
      if (extractElementValue(element).value.trim() === '') {
        this.markEnterCleared(element);
      }
    };
    queueMicrotask(checkCleared);
    setTimeout(checkCleared, 120);
  };

  private markEnterCleared(element: Element): void {
    this.enterClearedElements.add(element);
    const existing = this.stateByElement.get(element);
    if (existing) {
      this.clearTimers(existing);
      existing.pending = false;
      existing.lastKnownValue = '';
    }
    this.dirtyElements.delete(element);
  }

  private handleInput = (event: Event): void => {
    if (!this.config.enabled || this.suppressed) return;
    const element = this.resolveTargetFromEvent(event);
    if (!element) return;

    this.processElementChange(element, false);
  };

  private handleChange = (event: Event): void => {
    if (!this.config.enabled || this.suppressed) return;
    const element = this.resolveTargetFromEvent(event);
    if (!element) return;

    // Immediate save for <select> / ARIA combobox changes; debounced for text controls
    const immediate = element instanceof HTMLSelectElement || isAriaCombobox(element);
    this.processElementChange(element, immediate);
  };

  private handleClick = (event: Event): void => {
    if (!this.config.enabled || this.suppressed) return;

    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const nodes = path.length > 0 ? path : [event.target];

    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      if (node.getAttribute('role') === 'option') {
        const combo = findComboboxForOption(node, this.doc);
        if (combo) {
          // Site handlers usually update the trigger text in the same click turn.
          const capture = () => {
            if (!this.config.enabled || this.suppressed) return;
            this.processElementChange(combo, true);
          };
          queueMicrotask(capture);
          if (typeof this.win.requestAnimationFrame === 'function') {
            this.win.requestAnimationFrame(capture);
          }
        }
        break;
      }
    }

    // Pre-submit flush on submit or submit-like button click (capture runs before page clear handlers).
    for (const node of nodes) {
      if (node instanceof Element && isSubmitLikeButton(node)) {
        void this.flushAll('manual');
        break;
      }
    }
  };

  private handleSubmit = (): void => {
    if (!this.config.enabled || this.suppressed) return;
    void this.flushAll('manual');
  };

  private handleBeforeUnload = (): void => {
    void this.flushAll('pagehide');
  };

  private handlePageHide = (): void => {
    void this.flushAll('pagehide');
  };

  private handleVisibilityChange = (): void => {
    if (this.doc.visibilityState === 'hidden') {
      void this.flushAll('pagehide');
    }
  };

  private buildSnapshotInput(
    element: Element,
    value: string,
    htmlValue: string | undefined,
    reason: SnapshotReason,
    selectionStart?: number,
    selectionEnd?: number
  ): SaveSnapshotInput {
    const fullUrl = this.win.location?.href ?? 'https://localhost/';
    const fingerprint = fingerprintElement(element, this.doc, fullUrl);
    let alwaysAllowed = false;
    try {
      alwaysAllowed = isHostAllowedAlways(new URL(fullUrl).hostname, this.config);
    } catch {
      alwaysAllowed = false;
    }

    return {
      fingerprint,
      value,
      htmlValue,
      selectionStart,
      selectionEnd,
      pageTitle: this.doc.title || fingerprint.canonicalUrl,
      fullUrl,
      reason,
      createdAt: Date.now(),
      savedReason: buildDraftSavedReason(element, fullUrl, alwaysAllowed),
    };
  }

  private clearTimers(state: TrackedFieldState): void {
    if (state.timerId) {
      clearTimeout(state.timerId);
      state.timerId = null;
    }
    if (state.maxWaitTimerId) {
      clearTimeout(state.maxWaitTimerId);
      state.maxWaitTimerId = null;
    }
  }

  private processElementChange(element: Element, immediate: boolean): void {
    const extracted = extractElementValue(element);
    const currentUrl = this.win.location?.href ?? 'https://localhost/';
    const state = this.getOrCreateState(element);
    const prevValue = state.lastKnownValue;
    const prevHtml = state.lastKnownHtml;
    const nextValue = extracted.value;

    // Gate 2 dynamic chat check: a box that empties right after pressing Enter is a chat composer.
    const lastEnterAt = this.lastEnterAtByElement.get(element) ?? 0;
    if (
      lastEnterAt > 0 &&
      Date.now() - lastEnterAt <= 300 &&
      prevValue.trim().length > 0 &&
      nextValue.trim().length === 0
    ) {
      this.markEnterCleared(element);
      return;
    }

    const check = checkSensitiveField(element, this.config.exclusions, nextValue);
    if (check.blocked) {
      // Cancel any pending save if a field starts containing sensitive data (e.g. typed a card number)
      this.clearTimers(state);
      state.pending = false;
      this.dirtyElements.delete(element);
      return;
    }

    // Accidental-Wipe Shield: freeze a pre-wipe snapshot if >35% of a >=80-char qualifying draft vanishes suddenly
    const minChars = this.config.wipeGuardMinChars;
    const dropRatio = this.config.wipeGuardDropRatio;
    if (
      prevValue.length >= minChars &&
      nextValue.length < prevValue.length * (1 - dropRatio)
    ) {
      const prevGate = evaluateCaptureGate({
        element,
        doc: this.doc,
        url: currentUrl,
        value: prevValue,
        config: this.config,
        intent: 'draft',
        enterClearedElements: this.enterClearedElements,
      });
      if (prevGate.allowed) {
        const preWipeInput = this.buildSnapshotInput(element, prevValue, prevHtml, 'pre-wipe');
        state.lastSavedValue = prevValue;
        void this.onSave(preWipeInput);
        this.onPreWipe?.(preWipeInput);
      }
    }

    state.lastKnownValue = nextValue;
    state.lastKnownHtml = extracted.htmlValue;
    state.lastFullUrl = currentUrl;
    state.lastPageTitle = this.doc.title || '';
    if (nextValue.trim()) {
      state.lastFingerprint = fingerprintElement(element, this.doc, state.lastFullUrl);
    }

    const gateDecision = evaluateCaptureGate({
      element,
      doc: this.doc,
      url: currentUrl,
      value: nextValue,
      config: this.config,
      intent: 'draft',
      enterClearedElements: this.enterClearedElements,
    });
    if (!gateDecision.allowed) {
      this.clearTimers(state);
      state.pending = false;
      this.dirtyElements.delete(element);
      return;
    }

    if (immediate) {
      this.clearTimers(state);
      state.pending = false;
      this.dirtyElements.delete(element);
      void this.emitSnapshot(element, 'autosave');
      return;
    }

    if (state.timerId) clearTimeout(state.timerId);
    state.pending = true;
    this.dirtyElements.add(element);
    state.timerId = setTimeout(() => {
      state.timerId = null;
      if (state.maxWaitTimerId) {
        clearTimeout(state.maxWaitTimerId);
        state.maxWaitTimerId = null;
      }
      state.pending = false;
      this.dirtyElements.delete(element);
      void this.emitSnapshot(element, 'autosave');
    }, this.config.debounceMs);

    // Max-wait: first pending mark starts a non-resetting ceiling so continuous typing still saves.
    if (!state.maxWaitTimerId) {
      state.maxWaitTimerId = setTimeout(() => {
        state.maxWaitTimerId = null;
        if (!state.pending) return;
        if (state.timerId) {
          clearTimeout(state.timerId);
          state.timerId = null;
        }
        state.pending = false;
        this.dirtyElements.delete(element);
        void this.emitSnapshot(element, 'autosave');
      }, MAX_WAIT_MS);
    }
  }

  private async emitSnapshot(
    element: Element,
    reason: SnapshotReason,
    allowDetached = false
  ): Promise<void> {
    if (!this.config.enabled) return;

    const state = this.getOrCreateState(element);

    if (!element.isConnected) {
      if (!allowDetached || !state.lastFingerprint || !state.lastKnownValue.trim()) return;
      const check = checkSensitiveField(element, this.config.exclusions, state.lastKnownValue);
      if (check.blocked) return;
      if ((reason === 'autosave' || reason === 'manual') && state.lastSavedValue === state.lastKnownValue) {
        return;
      }
      state.lastSavedValue = state.lastKnownValue;
      await this.onSave({
        fingerprint: state.lastFingerprint,
        value: state.lastKnownValue,
        htmlValue: state.lastKnownHtml,
        pageTitle: state.lastPageTitle || state.lastFingerprint.canonicalUrl,
        fullUrl: state.lastFullUrl,
        reason,
        createdAt: Date.now(),
      });
      return;
    }

    const extracted = extractElementValue(element);
    const currentUrl = this.win.location?.href ?? 'https://localhost/';
    const gateDecision = evaluateCaptureGate({
      element,
      doc: this.doc,
      url: currentUrl,
      value: extracted.value,
      config: this.config,
      intent: 'draft',
      enterClearedElements: this.enterClearedElements,
    });
    if (!gateDecision.allowed) return;

    if ((reason === 'autosave' || reason === 'manual') && state.lastSavedValue === extracted.value) {
      return;
    }

    state.lastSavedValue = extracted.value;
    const input =
      state.lastFingerprint && state.lastFullUrl !== (this.win.location?.href ?? '')
        ? {
            fingerprint: state.lastFingerprint,
            value: extracted.value,
            htmlValue: extracted.htmlValue,
            selectionStart: extracted.selectionStart,
            selectionEnd: extracted.selectionEnd,
            pageTitle: state.lastPageTitle || state.lastFingerprint.canonicalUrl,
            fullUrl: state.lastFullUrl,
            reason,
            createdAt: Date.now(),
          }
        : this.buildSnapshotInput(
            element,
            extracted.value,
            extracted.htmlValue,
            reason,
            extracted.selectionStart,
            extracted.selectionEnd
          );
    await this.onSave(input);
  }

  async flushAll(reason: SnapshotReason = 'pagehide'): Promise<number> {
    if (!this.config.enabled || this.dirtyElements.size === 0) return 0;
    const targets = Array.from(this.dirtyElements);

    // Clear timers and dispatch all saves in parallel so pagehide/submit/removal never drop trailing fields
    const tasks: Array<Promise<void>> = [];
    for (const el of targets) {
      const state = this.stateByElement.get(el);
      if (state) this.clearTimers(state);
      if (state) state.pending = false;
      this.dirtyElements.delete(el);

      tasks.push(this.emitSnapshot(el, reason, true));
    }

    await Promise.all(tasks);
    return targets.length;
  }

  /** Flush any dirty elements that were just removed from the DOM (e.g. SPA modal/step unmount). */
  async flushDetached(reason: SnapshotReason = 'manual'): Promise<number> {
    if (!this.config.enabled || this.dirtyElements.size === 0) return 0;
    const detached: Element[] = [];
    for (const el of this.dirtyElements) {
      if (!el.isConnected) detached.push(el);
    }
    if (detached.length === 0) return 0;

    const tasks: Array<Promise<void>> = [];
    for (const el of detached) {
      const state = this.stateByElement.get(el);
      if (state) this.clearTimers(state);
      if (state) state.pending = false;
      this.dirtyElements.delete(el);
      tasks.push(this.emitSnapshot(el, reason, true));
    }
    await Promise.all(tasks);
    return detached.length;
  }
}
