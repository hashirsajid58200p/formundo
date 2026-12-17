import { fingerprintElement, resolveEditableRoot } from '../core/fingerprint';
import { checkSensitiveField, isAriaCombobox } from '../core/sensitiveGuard';
import type { SaveSnapshotInput, SnapshotReason, VaultConfig } from '../core/types';

/** Cap continuous typing so a long uninterrupted session still snapshots (~Phase 7). */
const MAX_WAIT_MS = 2000;

const COMBOBOX_PLACEHOLDER_RE =
  /^(select|choose|pick|please\s+select|work\s+authorization)(\b|[.…])/i;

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

function isSubmitControl(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLButtonElement) {
    const type = (el.getAttribute('type') || el.type || 'submit').toLowerCase();
    return type === 'submit';
  }
  if (el instanceof HTMLInputElement) {
    const type = (el.getAttribute('type') || el.type || '').toLowerCase();
    return type === 'submit' || type === 'image';
  }
  return el.getAttribute('type')?.toLowerCase() === 'submit';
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
    this.win.addEventListener('click', this.handleClick, true);
    this.win.addEventListener('submit', this.handleSubmit, true);
    this.win.addEventListener('pagehide', this.handlePageHide, true);
    this.doc.addEventListener('visibilitychange', this.handleVisibilityChange, true);
  }

  destroy(): void {
    if (!this.started) return;
    this.started = false;
    this.win.removeEventListener('input', this.handleInput, true);
    this.win.removeEventListener('change', this.handleChange, true);
    this.win.removeEventListener('focusin', this.handleFocusIn, true);
    this.win.removeEventListener('click', this.handleClick, true);
    this.win.removeEventListener('submit', this.handleSubmit, true);
    this.win.removeEventListener('pagehide', this.handlePageHide, true);
    this.doc.removeEventListener('visibilitychange', this.handleVisibilityChange, true);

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

    // Pre-submit flush on submit button click (capture runs before page clear handlers).
    for (const node of nodes) {
      if (node instanceof Element && isSubmitControl(node)) {
        void this.flushAll('manual');
        break;
      }
    }
  };

  private handleSubmit = (): void => {
    if (!this.config.enabled || this.suppressed) return;
    void this.flushAll('manual');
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
    const check = checkSensitiveField(element, this.config.exclusions, extracted.value);
    if (check.blocked) {
      // Cancel any pending save if a field starts containing sensitive data (e.g. typed a card number)
      const existing = this.stateByElement.get(element);
      if (existing) {
        this.clearTimers(existing);
        existing.pending = false;
      }
      this.dirtyElements.delete(element);
      return;
    }

    const state = this.getOrCreateState(element);
    const prevValue = state.lastKnownValue;
    const prevHtml = state.lastKnownHtml;
    const nextValue = extracted.value;

    // Accidental-Wipe Shield: freeze a pre-wipe snapshot if >35% of a >=80-char draft vanishes suddenly
    const minChars = this.config.wipeGuardMinChars;
    const dropRatio = this.config.wipeGuardDropRatio;
    if (
      prevValue.length >= minChars &&
      nextValue.length < prevValue.length * (1 - dropRatio)
    ) {
      const prevCheck = checkSensitiveField(element, this.config.exclusions, prevValue);
      if (!prevCheck.blocked) {
        const preWipeInput = this.buildSnapshotInput(element, prevValue, prevHtml, 'pre-wipe');
        state.lastSavedValue = prevValue;
        void this.onSave(preWipeInput);
        this.onPreWipe?.(preWipeInput);
      }
    }

    state.lastKnownValue = nextValue;
    state.lastKnownHtml = extracted.htmlValue;

    if (!nextValue.trim()) {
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

  private async emitSnapshot(element: Element, reason: SnapshotReason): Promise<void> {
    if (!this.config.enabled) return;
    if (!element.isConnected) return;

    const extracted = extractElementValue(element);
    if (!extracted.value.trim()) return;

    const check = checkSensitiveField(element, this.config.exclusions, extracted.value);
    if (check.blocked) return;

    const state = this.getOrCreateState(element);
    if ((reason === 'autosave' || reason === 'manual') && state.lastSavedValue === extracted.value) {
      return;
    }

    state.lastSavedValue = extracted.value;
    const input = this.buildSnapshotInput(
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

    // Clear timers and dispatch all saves in parallel so pagehide/submit never drop trailing fields
    const tasks: Array<Promise<void>> = [];
    for (const el of targets) {
      const state = this.stateByElement.get(el);
      if (state) this.clearTimers(state);
      if (state) state.pending = false;
      this.dirtyElements.delete(el);

      tasks.push(this.emitSnapshot(el, reason));
    }

    await Promise.all(tasks);
    return targets.length;
  }
}
