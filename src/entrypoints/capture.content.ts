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
import { restoreFormSnapshots } from '@/core/restoreEngine';
import { checkSensitiveField, isSensitiveUrl } from '@/core/sensitiveGuard';
import { DEFAULT_VAULT_CONFIG, shouldCaptureHost } from '@/core/storage';
import type { FieldSnapshot, FormSnapshot, VaultConfig } from '@/core/types';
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

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  async main(ctx) {
    let config: VaultConfig = structuredClone(DEFAULT_VAULT_CONFIG);
    let controller: OverlayController | null = null;
    let reactRoot: Root | null = null;
    let hostEl: HTMLDivElement | null = null;
    let cachedDrafts: LoadedPageDrafts | null = null;
    let activeInlineElement: Element | null = null;
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const promptedUrls = new Set<string>();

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

    const scheduleReloadPromptCheck = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        void (async () => {
          if (!canCaptureCurrentPage()) return;
          const { canonicalUrl } = getCanonicalUrl(window.location.href);
          if (promptedUrls.has(canonicalUrl)) return;

          const drafts = cachedDrafts ?? (await loadPageDrafts());
          if (!drafts || drafts.locked || !drafts.form?.fields.length) return;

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

    const handleRestoreForm = async (fields: FieldSnapshot[]): Promise<string> => {
      const result = await tracker.runSuppressedAsync(() =>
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
      const result = await tracker.runSuppressedAsync(() =>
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

    const handleUnlock = async (passphrase: string): Promise<boolean> => {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; unlocked: boolean }>
      >({
        type: 'UNLOCK_VAULT',
        passphrase,
      });
      if (res.ok && res.unlocked) {
        cachedDrafts = null;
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
        onUnlock: handleUnlock,
      })
    );

    scheduleReloadPromptCheck();

    // Inline field recovery trigger on empty field focus (pierces open Shadow DOM)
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
        const drafts = cachedDrafts ?? (await loadPageDrafts());
        if (!drafts || drafts.locked || !drafts.history.length || !el.isConnected) {
          activeInlineElement = null;
          controller?.setFocusedField(null);
          return;
        }
        if (extractElementValue(el).value.trim() !== '') {
          activeInlineElement = null;
          controller?.setFocusedField(null);
          return;
        }

        const allElements = collectTrackableElements(document);
        const fp = fingerprintElement(el, document, window.location.href, allElements);
        let fieldKey = fp.fieldKey;
        let versions = drafts.history.filter((h) => h.fieldKey === fieldKey);

        if (versions.length === 0 && drafts.form) {
          const matchedField = drafts.form.fields.find(
            (f) => findMatchingElement(f, document, window.location.href, allElements) === el
          );
          if (matchedField) {
            fieldKey = matchedField.fieldKey;
            versions = drafts.history.filter((h) => h.fieldKey === fieldKey);
          }
        }

        if (versions.length > 0) {
          activeInlineElement = el;
          const label = fp.label || fp.name || fp.placeholder || versions[0]?.payload.label || '';
          controller?.setFocusedField({ element: el, fieldKey, label, versions });
        } else {
          activeInlineElement = null;
          controller?.setFocusedField(null);
        }
      })();
    };
    window.addEventListener('focusin', onFocusIn, true);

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
