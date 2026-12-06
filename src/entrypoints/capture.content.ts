import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { extractElementValue, FormTracker } from '@/capture/formTracker';
import {
  collectTrackableElements,
  findMatchingElement,
  fingerprintElement,
  getCanonicalUrl,
  resolveEditableRoot,
} from '@/core/fingerprint';
import {
  sendBackgroundMessage,
  type BackgroundResponse,
  type ContentRequest,
  type ContentResponse,
} from '@/core/messages';
import {
  autofillFromProfile,
  fillElementValue,
  findAutofillTargets,
  restoreFormSnapshots,
} from '@/core/restoreEngine';
import {
  classifyElement,
  isValidProfileValue,
  resolveProfileSuggestionsForElement,
  type ProfileSuggestion,
} from '@/core/semanticClassifier';
import { checkSensitiveField, isSensitiveUrl } from '@/core/sensitiveGuard';
import { DEFAULT_VAULT_CONFIG, shouldCaptureHost } from '@/core/storage';
import type {
  FieldSnapshot,
  FormSnapshot,
  LearnProfileItem,
  ProfileFieldEntry,
  VaultConfig,
} from '@/core/types';
import {
  ContentOverlayHost,
  OVERLAY_STYLES,
  type OverlayController,
} from '@/ui/TimeMachineOverlay';
import themeCss from '@/ui/theme.css?inline';

type LoadedPageDrafts = {
  locked: boolean;
  form: FormSnapshot | null;
  history: FieldSnapshot[];
  countForUrl: number;
};

function extractProfileValueForElement(element: Element): string {
  if (element instanceof HTMLSelectElement) {
    const selected = element.options[element.selectedIndex];
    if (!selected || !selected.value.trim()) return '';
    return (selected.textContent ?? selected.value).trim();
  }
  return extractElementValue(element).value.trim();
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  async main(ctx) {
    let config: VaultConfig = structuredClone(DEFAULT_VAULT_CONFIG);
    let controller: OverlayController | null = null;
    let reactRoot: Root | null = null;
    let hostEl: HTMLDivElement | null = null;
    let cachedDrafts: LoadedPageDrafts | null = null;
    let cachedProfile: ProfileFieldEntry[] | null = null;
    let activeInlineElement: Element | null = null;
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const promptedUrls = new Set<string>();
    const learnedThisPage = new Map<string, string>();

    const loadConfig = async (): Promise<VaultConfig> => {
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
        >({ type: 'GET_CONFIG' });
        if (res.ok) {
          config = res.config;
          controller?.refreshIndicator(config.showIndicator);
          controller?.refreshInlineTrigger(config.showInlineTrigger);
        }
      } catch {
        // Fallback to default config if worker is restarting
      }
      return config;
    };

    await loadConfig();

    const canCaptureCurrentPage = () =>
      shouldCaptureHost(window.location.hostname, config) && !isSensitiveUrl(window.location.href);

    const loadPageDrafts = async (): Promise<LoadedPageDrafts | null> => {
      const { canonicalUrl } = getCanonicalUrl(window.location.href);
      try {
        const res = await sendBackgroundMessage<
          Extract<
            BackgroundResponse,
            {
              ok: true;
              locked: boolean;
              form: FormSnapshot | null;
              history: FieldSnapshot[];
              countForUrl: number;
            }
          >
        >({
          type: 'GET_PAGE_DRAFTS',
          canonicalUrl,
        });
        if (!res.ok) return null;
        const drafts: LoadedPageDrafts = {
          locked: res.locked,
          form: res.form,
          history: res.history,
          countForUrl: res.countForUrl,
        };
        cachedDrafts = drafts;
        return drafts;
      } catch {
        return null;
      }
    };

    const loadProfile = async (): Promise<ProfileFieldEntry[]> => {
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; locked: boolean; fields: ProfileFieldEntry[] }>
        >({ type: 'GET_PROFILE' });
        if (!res.ok || res.locked) {
          cachedProfile = [];
          return [];
        }
        cachedProfile = res.fields;
        return res.fields;
      } catch {
        return [];
      }
    };

    const buildLearnItem = (element: Element, allowCustom: boolean): LearnProfileItem | null => {
      if (!canCaptureCurrentPage() || !config.autoLearnProfile) return null;
      const value = extractProfileValueForElement(element);
      if (!value) return null;

      const classification = classifyElement(element, {
        rules: config.exclusions,
        allowCustom,
      });
      if (!classification) return null;
      if (!isValidProfileValue(classification.fieldKey, value, classification.isCustom)) {
        return null;
      }

      const prevLearned = learnedThisPage.get(classification.fieldKey);
      if (prevLearned === value) return null;

      return {
        fieldKey: classification.fieldKey,
        category: classification.category,
        isCustom: classification.isCustom,
        label: classification.label,
        tokens: classification.tokens,
        value,
        sourceOrigin: window.location.origin,
      };
    };

    const sendLearnItems = async (items: LearnProfileItem[]): Promise<void> => {
      if (items.length === 0) return;
      for (const item of items) {
        learnedThisPage.set(item.fieldKey, item.value);
      }
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; learned: number }>
        >({
          type: 'LEARN_PROFILE_FIELDS',
          fullUrl: window.location.href,
          items,
        });
        if (res.ok && res.learned > 0) {
          cachedProfile = null;
        }
      } catch {
        // Ignore invalidated worker
      }
    };

    const scheduleReloadPromptCheck = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        void (async () => {
          if (!canCaptureCurrentPage()) return;
          const { canonicalUrl } = getCanonicalUrl(window.location.href);
          if (promptedUrls.has(canonicalUrl)) return;

          const drafts = cachedDrafts ?? (await loadPageDrafts());

          // Priority 1: Saved Page Drafts for empty fields (crash/reload recovery)
          if (drafts && !drafts.locked && drafts.form?.fields.length) {
            const allElements = collectTrackableElements(document);
            let emptyMatches = 0;
            for (const field of drafts.form.fields) {
              const match = findMatchingElement(field, document, window.location.href, allElements);
              if (match && extractElementValue(match).value.trim() === '') {
                emptyMatches += 1;
              }
            }

            if (emptyMatches > 0) {
              promptedUrls.add(canonicalUrl);
              controller?.showReloadPrompt(emptyMatches, drafts.form.updatedAt);
              return;
            }
          }

          // Priority 2: Cross-site Profile Autofill when >= 2 empty fields match
          if (config.enableProfileAutofill && !drafts?.locked) {
            const profile = cachedProfile ?? (await loadProfile());
            if (profile.length > 0) {
              const matches = findAutofillTargets(profile, document, config.exclusions);
              if (matches.length >= 2) {
                promptedUrls.add(canonicalUrl);
                controller?.showAutofillPrompt(matches.length);
              }
            }
          }
        })();
      }, 150);
    };

    const tracker = new FormTracker({
      doc: document,
      win: window,
      config,
      onSave: async (input) => {
        if (!canCaptureCurrentPage()) return;
        try {
          const res = await sendBackgroundMessage<
            Extract<BackgroundResponse, { ok: true; countForUrl: number }>
          >({
            type: 'SAVE_SNAPSHOT',
            payload: input,
          });
          if (res.ok) {
            cachedDrafts = null;
            controller?.notifyCount(res.countForUrl);
          }
        } catch {
          // Extension context may be invalidated after reload
        }
      },
      onPreWipe: (input) => {
        cachedDrafts = null;
        controller?.showToast(
          'Pre-Wipe Shield froze your draft before deletion.',
          true,
          input.fingerprint.fieldKey
        );
      },
    });

    const syncTrackerActive = () => {
      if (canCaptureCurrentPage()) {
        tracker.updateConfig(config);
        tracker.start();
      } else {
        tracker.destroy();
        activeInlineElement = null;
        controller?.setFocusedField(null);
      }
    };

    syncTrackerActive();

    let suppressProfileLearn = 0;

    const runSuppressedFill = <T,>(fn: () => T): T => {
      suppressProfileLearn += 1;
      try {
        return tracker.runSuppressed(fn);
      } finally {
        suppressProfileLearn -= 1;
      }
    };

    const runSuppressedFillAsync = async <T,>(fn: () => Promise<T>): Promise<T> => {
      suppressProfileLearn += 1;
      try {
        return await tracker.runSuppressedAsync(fn);
      } finally {
        suppressProfileLearn -= 1;
      }
    };

    const handleRestoreForm = async (fields: FieldSnapshot[]): Promise<string> => {
      const result = await runSuppressedFillAsync(() =>
        restoreFormSnapshots(fields, document, window.location.href, {
          rules: config.exclusions,
          highlight: true,
          batchWithRaf: true,
        })
      );
      if (result.restoredCount > 0) {
        return `Restored ${result.restoredCount} of ${fields.length} ${
          fields.length === 1 ? 'field' : 'fields'
        }`;
      }
      return 'No matching fields found on this page';
    };

    const handleRestoreField = async (snapshot: FieldSnapshot): Promise<string> => {
      const result = await runSuppressedFillAsync(() =>
        restoreFormSnapshots([snapshot], document, window.location.href, {
          rules: config.exclusions,
          highlight: true,
          batchWithRaf: false,
        })
      );
      return result.restoredCount > 0
        ? `Restored "${snapshot.payload.label || snapshot.payload.name || 'field'}"`
        : 'Could not locate matching field on current page';
    };

    const handleFillProfileField = async (
      element: Element,
      suggestion: ProfileSuggestion
    ): Promise<string> => {
      const res = runSuppressedFill(() =>
        fillElementValue(element, suggestion.value, config.exclusions, { highlight: true })
      );
      return res.filled
        ? `Filled ${suggestion.label}`
        : `Could not fill ${suggestion.label}`;
    };

    const handleAutofillProfile = async (): Promise<string> => {
      const profile = cachedProfile ?? (await loadProfile());
      const res = await runSuppressedFillAsync(() =>
        autofillFromProfile(profile, document, {
          rules: config.exclusions,
          highlight: true,
          batchWithRaf: true,
        })
      );
      return res.filledCount > 0
        ? `Filled ${res.filledCount} ${res.filledCount === 1 ? 'field' : 'fields'} from Profile`
        : 'No empty matching fields on this page';
    };

    const handleUnlock = async (passphrase: string): Promise<boolean> => {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; unlocked: boolean }>
      >({
        type: 'UNLOCK_VAULT',
        passphrase,
      });
      if (res.ok && res.unlocked) {
        cachedDrafts = null;
        cachedProfile = null;
      }
      return res.ok && res.unlocked;
    };

    // Mount isolated Shadow DOM UI host
    hostEl = document.createElement('div');
    hostEl.setAttribute('data-formundo-ui', 'true');
    const shadow = hostEl.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = `${themeCss}\n${OVERLAY_STYLES}`;
    const mountEl = document.createElement('div');
    shadow.append(styleEl, mountEl);
    (document.body ?? document.documentElement).appendChild(hostEl);

    reactRoot = createRoot(mountEl);
    reactRoot.render(
      React.createElement(ContentOverlayHost, {
        register: (ctrl) => {
          controller = ctrl;
          ctrl.refreshIndicator(config.showIndicator);
          ctrl.refreshInlineTrigger(config.showInlineTrigger);
        },
        loadPageDrafts,
        onRestoreForm: handleRestoreForm,
        onRestoreField: handleRestoreField,
        onFillProfileField: handleFillProfileField,
        onAutofillProfile: handleAutofillProfile,
        onUnlock: handleUnlock,
      })
    );

    scheduleReloadPromptCheck();

    // Inline field recovery & profile suggestions on empty field focus (pierces open Shadow DOM)
    const onFocusIn = (ev: Event) => {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      if (
        path.some(
          (node) => node instanceof Element && node.getAttribute('data-formundo-ui') === 'true'
        )
      ) {
        return;
      }

      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      const el = resolveEditableRoot(primaryTarget);
      if (
        !el ||
        el instanceof HTMLSelectElement ||
        !config.showInlineTrigger ||
        !canCaptureCurrentPage() ||
        checkSensitiveField(el, config.exclusions).blocked ||
        extractElementValue(el).value.trim() !== ''
      ) {
        activeInlineElement = null;
        controller?.setFocusedField(null);
        return;
      }

      void (async () => {
        const [drafts, profile] = await Promise.all([
          cachedDrafts ? Promise.resolve(cachedDrafts) : loadPageDrafts(),
          config.enableProfileAutofill
            ? cachedProfile
              ? Promise.resolve(cachedProfile)
              : loadProfile()
            : Promise.resolve([]),
        ]);

        if (!el.isConnected || extractElementValue(el).value.trim() !== '') {
          activeInlineElement = null;
          controller?.setFocusedField(null);
          return;
        }

        const allElements = collectTrackableElements(document);
        const fp = fingerprintElement(el, document, window.location.href, allElements);

        let fieldKey: string | undefined = fp.fieldKey;
        let versions: FieldSnapshot[] = [];

        if (drafts && !drafts.locked && drafts.history.length > 0) {
          versions = drafts.history.filter((h) => h.fieldKey === fieldKey);
          if (versions.length === 0 && drafts.form) {
            const matchedField = drafts.form.fields.find(
              (f) => findMatchingElement(f, document, window.location.href, allElements) === el
            );
            if (matchedField) {
              fieldKey = matchedField.fieldKey;
              versions = drafts.history.filter((h) => h.fieldKey === fieldKey);
            }
          }
        }

        const profileMatch =
          config.enableProfileAutofill && !drafts?.locked && profile.length > 0
            ? resolveProfileSuggestionsForElement(el, profile, config.exclusions)
            : null;
        const profileSuggestions = profileMatch?.suggestions ?? [];

        if (versions.length > 0 || profileSuggestions.length > 0) {
          activeInlineElement = el;
          const label =
            fp.label ||
            fp.name ||
            fp.placeholder ||
            versions[0]?.payload.label ||
            profileMatch?.classification.label ||
            '';
          controller?.setFocusedField({
            element: el,
            fieldKey: versions.length > 0 ? fieldKey : undefined,
            label,
            versions,
            profileSuggestions,
          });
        } else {
          activeInlineElement = null;
          controller?.setFocusedField(null);
        }
      })();
    };
    window.addEventListener('focusin', onFocusIn, true);

    // Passive profile learning on field blur/change
    const onLearnFieldEvent = (ev: Event) => {
      if (suppressProfileLearn > 0 || !config.autoLearnProfile || !canCaptureCurrentPage()) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      const el = resolveEditableRoot(primaryTarget);
      if (!el) return;

      const item = buildLearnItem(el, true);
      if (item) {
        void sendLearnItems([item]);
      }
    };
    window.addEventListener('focusout', onLearnFieldEvent, true);
    window.addEventListener('change', onLearnFieldEvent, true);

    // Passive profile batch learning on form submit
    const onSubmit = (ev: Event) => {
      if (!config.autoLearnProfile || !canCaptureCurrentPage()) return;
      const target = ev.target;
      const root: Document | Element = target instanceof HTMLFormElement ? target : document;
      const elements =
        root instanceof Document
          ? collectTrackableElements(root)
          : Array.from(root.querySelectorAll('input, textarea, select, [contenteditable]'));

      const items: LearnProfileItem[] = [];
      for (const el of elements) {
        const item = buildLearnItem(el, true);
        if (item) items.push(item);
      }
      if (items.length > 0) {
        void sendLearnItems(items);
      }
    };
    window.addEventListener('submit', onSubmit, true);

    const onInlineInput = (ev: Event) => {
      if (!activeInlineElement) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      const el = resolveEditableRoot(primaryTarget);
      if (el === activeInlineElement && extractElementValue(el).value.trim() !== '') {
        activeInlineElement = null;
        controller?.setFocusedField(null);
      }
    };
    window.addEventListener('input', onInlineInput, true);

    // Keyboard shortcut fallback (Alt+Shift+R)
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.altKey && ev.shiftKey && ev.key.toLowerCase() === 'r') {
        ev.preventDefault();
        controller?.open();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    // Track SPA navigation changes (history push/pop)
    let lastHref = window.location.href;
    const onLocationChange = () => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        cachedDrafts = null;
        activeInlineElement = null;
        learnedThisPage.clear();
        syncTrackerActive();
        controller?.reloadDrafts();
        scheduleReloadPromptCheck();
        void (async () => {
          try {
            await sendBackgroundMessage({
              type: 'REFRESH_BADGE',
              canonicalUrl: lastHref,
            });
          } catch {
            // Ignore invalidated worker
          }
        })();
      }
    };
    window.addEventListener('popstate', onLocationChange);

    // React to config updates
    const onStorageChange = () => {
      void (async () => {
        cachedProfile = null;
        await loadConfig();
        syncTrackerActive();
      })();
    };
    browser.storage.onChanged.addListener(onStorageChange);

    // Message bridge from Popup / Background
    const onMessage = (
      message: unknown,
      _sender: unknown,
      sendResponse: (res: ContentResponse) => void
    ) => {
      if (!message || typeof message !== 'object' || !('type' in message)) return false;
      const req = message as ContentRequest;

      void (async () => {
        try {
          switch (req.type) {
            case 'PING_CONTENT': {
              const { canonicalUrl } = getCanonicalUrl(window.location.href);
              sendResponse({
                ok: true,
                canonicalUrl,
                hostname: window.location.hostname,
                fieldCount: collectTrackableElements(document).length,
              });
              return;
            }
            case 'OPEN_OVERLAY': {
              controller?.open(req.focusFieldKey, req.toast);
              sendResponse({ ok: true });
              return;
            }
            case 'RESTORE_PAGE': {
              const result = await tracker.runSuppressedAsync(() =>
                restoreFormSnapshots(req.snapshots, document, window.location.href, {
                  rules: config.exclusions,
                  highlight: true,
                  batchWithRaf: true,
                })
              );
              controller?.dismissReloadPrompt();
              controller?.setFocusedField(null);
              controller?.showToast(
                result.restoredCount > 0
                  ? `Restored ${result.restoredCount} form ${
                      result.restoredCount === 1 ? 'field' : 'fields'
                    }`
                  : 'No matching fields found on this page'
              );
              sendResponse({ ok: true, result });
              return;
            }
            case 'RESTORE_SINGLE': {
              const result = await tracker.runSuppressedAsync(() =>
                restoreFormSnapshots([req.snapshot], document, window.location.href, {
                  rules: config.exclusions,
                  highlight: true,
                  batchWithRaf: false,
                })
              );
              const detail = result.details[0] ?? {
                fieldKey: req.snapshot.fieldKey,
                label: req.snapshot.payload.label,
                restored: false,
                method: 'not-found' as const,
              };
              if (detail.restored) {
                controller?.setFocusedField(null);
                controller?.showToast(
                  `Restored "${req.snapshot.payload.label || req.snapshot.payload.name || 'field'}"`
                );
              }
              sendResponse({ ok: true, fieldResult: detail });
              return;
            }
            case 'AUTOFILL_PROFILE': {
              const res = await tracker.runSuppressedAsync(() =>
                autofillFromProfile(req.fields, document, {
                  rules: config.exclusions,
                  highlight: true,
                  batchWithRaf: true,
                })
              );
              controller?.dismissReloadPrompt();
              controller?.setFocusedField(null);
              controller?.showToast(
                res.filledCount > 0
                  ? `Filled ${res.filledCount} ${res.filledCount === 1 ? 'field' : 'fields'} from Profile`
                  : 'No matching empty fields found'
              );
              sendResponse({ ok: true, filledCount: res.filledCount });
              return;
            }
          }
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Content script action failed',
          });
        }
      })();
      return true;
    };

    browser.runtime.onMessage.addListener(onMessage);

    ctx.onInvalidated(() => {
      if (reloadTimer) clearTimeout(reloadTimer);
      tracker.destroy();
      window.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('focusout', onLearnFieldEvent, true);
      window.removeEventListener('change', onLearnFieldEvent, true);
      window.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('input', onInlineInput, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('popstate', onLocationChange);
      browser.storage.onChanged.removeListener(onStorageChange);
      browser.runtime.onMessage.removeListener(onMessage);
      reactRoot?.unmount();
      hostEl?.remove();
    });
  },
});
