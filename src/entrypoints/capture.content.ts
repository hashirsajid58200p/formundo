import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FormTracker } from '@/capture/formTracker';
import { collectTrackableElements, getCanonicalUrl } from '@/core/fingerprint';
import {
  sendBackgroundMessage,
  type BackgroundResponse,
  type ContentRequest,
  type ContentResponse,
} from '@/core/messages';
import { restoreFormSnapshots } from '@/core/restoreEngine';
import { isSensitiveUrl } from '@/core/sensitiveGuard';
import { DEFAULT_VAULT_CONFIG, shouldCaptureHost } from '@/core/storage';
import type { FieldSnapshot, FormSnapshot, VaultConfig } from '@/core/types';
import {
  ContentOverlayHost,
  OVERLAY_STYLES,
  type OverlayController,
} from '@/ui/TimeMachineOverlay';
import themeCss from '@/ui/theme.css?inline';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  async main(ctx) {
    let config: VaultConfig = structuredClone(DEFAULT_VAULT_CONFIG);
    let controller: OverlayController | null = null;
    let reactRoot: Root | null = null;
    let hostEl: HTMLDivElement | null = null;

    const loadConfig = async (): Promise<VaultConfig> => {
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
        >({ type: 'GET_CONFIG' });
        if (res.ok) {
          config = res.config;
          hostEl?.setAttribute('data-theme', config.theme);
          controller?.refreshIndicator(config.showIndicator);
          controller?.refreshTheme(config.theme);
        }
      } catch {
        // Fallback to default config if worker is restarting
      }
      return config;
    };

    await loadConfig();

    const loadPageDrafts = async () => {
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
        return {
          locked: res.locked,
          form: res.form,
          history: res.history,
          countForUrl: res.countForUrl,
        };
      } catch {
        return null;
      }
    };

    const canCaptureCurrentPage = () =>
      shouldCaptureHost(window.location.hostname, config) && !isSensitiveUrl(window.location.href);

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
            controller?.notifyCount(res.countForUrl);
          }
        } catch {
          // Extension context may be invalidated after reload
        }
      },
      onPreWipe: (input) => {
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
      return res.ok && res.unlocked;
    };

    // Mount isolated Shadow DOM UI host
    hostEl = document.createElement('div');
    hostEl.setAttribute('data-formundo-ui', 'true');
    hostEl.setAttribute('data-theme', config.theme);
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
          ctrl.refreshTheme(config.theme);
        },
        loadPageDrafts,
        onRestoreForm: handleRestoreForm,
        onRestoreField: handleRestoreField,
        onUnlock: handleUnlock,
      })
    );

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
        syncTrackerActive();
        controller?.reloadDrafts();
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
      tracker.destroy();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('popstate', onLocationChange);
      browser.storage.onChanged.removeListener(onStorageChange);
      browser.runtime.onMessage.removeListener(onMessage);
      reactRoot?.unmount();
      hostEl?.remove();
    });
  },
});
