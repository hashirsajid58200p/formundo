import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { extractElementValue, FormTracker, isSubmitLikeButton } from '@/capture/formTracker';
import { evaluateCaptureGate, evaluateSiteGate, isVerificationStep } from '@/core/captureGate';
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
import { normalizeDateOfBirth } from '@/core/normalizer';
import {
  autofillFromProfile,
  fillElementValue,
  findAutofillTargets,
  isElementVisibleForFill,
  restoreFormSnapshots,
} from '@/core/restoreEngine';
import { parseFormFields } from '@/core/formParser';
import {
  MANUAL_ONLY_FIELD_KEYS,
  classifyElement,
  extractDateHintsFromElement,
  isValidProfileValue,
  resolveProfileSuggestionsForElement,
  type ProfileSuggestion,
} from '@/core/semanticClassifier';
import { checkSensitiveField } from '@/core/sensitiveGuard';
import { DEFAULT_VAULT_CONFIG } from '@/core/storage';
import { buildProfileSavedReason } from '@/core/whySaved';
import type {
  FieldSnapshot,
  FormSnapshot,
  LearnProfileItem,
  PendingReviewEntry,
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
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_end',
  allFrames: true,
  async main(ctx) {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
      return;
    }

    const isTopFrame = (() => {
      try {
        return window === window.top;
      } catch {
        return false;
      }
    })();

    let config: VaultConfig = structuredClone(DEFAULT_VAULT_CONFIG);
    let controller: OverlayController | null = null;
    let overlayMountPromise: Promise<OverlayController | null> | null = null;
    let reactRoot: Root | null = null;
    let hostEl: HTMLDivElement | null = null;
    let ensureOverlayMountedFn: (() => Promise<OverlayController | null>) | null = null;
    const ensureOverlayMounted = (): Promise<OverlayController | null> => {
      if (controller) return Promise.resolve(controller);
      return ensureOverlayMountedFn ? ensureOverlayMountedFn() : Promise.resolve(null);
    };

    const EDITABLE_QUICK_SELECTOR =
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="reset"]):not([type="image"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"]';

    const hasEditableElementsInDoc = (): boolean => {
      try {
        return Boolean(document.querySelector(EDITABLE_QUICK_SELECTOR));
      } catch {
        return true;
      }
    };
    let cachedDrafts: LoadedPageDrafts | null = null;
    let cachedProfile: ProfileFieldEntry[] | null = null;
    let activeInlineElement: Element | null = null;
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    let submitReviewTimer: ReturnType<typeof setTimeout> | null = null;
    const promptedDraftFieldKeys = new Map<string, Set<string>>();
    const autofillPromptedUrls = new Set<string>();
    const reviewPromptedUrls = new Set<string>();
    const learnedThisPage = new Map<string, string>();
    const editedProfileCandidates = new Map<Element, LearnProfileItem>();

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

    const canCaptureCurrentPage = () => {
      if (!evaluateSiteGate(window.location.href, config).allowed) {
        return false;
      }
      // For same-origin iframes, also respect parent host exclusions; cross-origin iframes stay strictly scoped to their own origin.
      if (!isTopFrame) {
        try {
          const topHref = window.top?.location.href;
          if (topHref && !evaluateSiteGate(topHref, config).allowed) return false;
        } catch {
          // Cross-origin parent — safely scoped solely to this iframe's origin/URL.
        }
      }
      return true;
    };

    const configReadyPromise = loadConfig();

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

    const buildLearnItem = (element: Element, allowCustom = false): LearnProfileItem | null => {
      if (!canCaptureCurrentPage() || !config.autoLearnProfile) return null;
      const value = extractProfileValueForElement(element);
      if (!value) return null;

      const gate = evaluateCaptureGate({
        element,
        doc: document,
        url: window.location.href,
        value,
        config,
        intent: 'profile',
        enterClearedElements: tracker.enterClearedElements,
      });
      if (!gate.allowed) return null;

      const classification = classifyElement(element, {
        rules: config.exclusions,
        allowCustom,
      });
      if (!classification) return null;
      if (!isValidProfileValue(classification.fieldKey, value, classification.isCustom, element)) {
        return null;
      }

      const normalizedValue =
        classification.fieldKey === 'dateOfBirth'
          ? normalizeDateOfBirth(value, extractDateHintsFromElement(element)) ?? value
          : value;

      const prevLearned = learnedThisPage.get(classification.fieldKey);
      if (prevLearned === normalizedValue) return null;

      return {
        fieldKey: classification.fieldKey,
        category: classification.category,
        isCustom: classification.isCustom,
        label: classification.label,
        tokens: classification.tokens,
        value: normalizedValue,
        sourceOrigin: window.location.origin,
        savedReason: buildProfileSavedReason(
          element,
          classification.label,
          window.location.href,
          allowCustom
        ),
      };
    };

    /** Serialize learn queues so submit popup waits for in-flight blur/change queues (discord race). */
    let learnQueueChain: Promise<unknown> = Promise.resolve();

    const sendLearnItems = async (items: LearnProfileItem[]): Promise<number> => {
      if (items.length === 0 || suppressProfileLearn > 0) return 0;
      for (const item of items) {
        learnedThisPage.set(item.fieldKey, item.value);
      }
      const run = async (): Promise<number> => {
        try {
          // Phase 2: queue for review instead of silently writing into the active profile.
          const res = await sendBackgroundMessage<
            Extract<BackgroundResponse, { ok: true; queued: number }>
          >({
            type: 'QUEUE_PENDING_REVIEW',
            fullUrl: window.location.href,
            items,
          });
          return res.ok ? res.queued : 0;
        } catch {
          // Ignore invalidated worker
          return 0;
        }
      };
      const pending = learnQueueChain.then(run, run);
      learnQueueChain = pending.then(
        () => undefined,
        () => undefined
      );
      return pending;
    };

    /** Phase 5: show in-page review popup when pending candidates exist (submit even if blur already queued). */
    const showPendingReviewPopup = async (): Promise<void> => {
      if (suppressProfileLearn > 0 || !config.autoLearnProfile) return;
      // Wait for blur/change queues that started before submit (e.g. last field focusout).
      await learnQueueChain;
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; pending: PendingReviewEntry[] }>
        >({ type: 'GET_PENDING_REVIEWS' });
        if (res.ok && !res.locked && res.pending.length > 0) {
          const ctrl = await ensureOverlayMounted();
          ctrl?.showReviewPopup(res.pending);
        }
      } catch {
        // Ignore invalidated worker
      }
    };

    const runReloadPromptCheck = async (): Promise<void> => {
      if (!canCaptureCurrentPage()) return;
      const { canonicalUrl } = getCanonicalUrl(window.location.href);
      const hasEditable = hasEditableElementsInDoc();

      // Performance budget: on pages with zero editable elements (articles, docs, thank-you pages),
      // skip draft/profile lookups completely and only check pending reviews once in the top frame.
      if (!hasEditable) {
        if (isTopFrame && config.autoLearnProfile && !reviewPromptedUrls.has(canonicalUrl)) {
          try {
            const pendingRes = await sendBackgroundMessage<
              Extract<BackgroundResponse, { ok: true; locked: boolean; pending: PendingReviewEntry[] }>
            >({ type: 'GET_PENDING_REVIEWS' });
            if (pendingRes.ok && !pendingRes.locked && pendingRes.pending.length > 0) {
              reviewPromptedUrls.add(canonicalUrl);
              const ctrl = await ensureOverlayMounted();
              ctrl?.showReviewPopup(pendingRes.pending);
            }
          } catch {
            // Ignore invalidated worker
          }
        }
        return;
      }

      const drafts = cachedDrafts ?? (await loadPageDrafts());

      // Priority 1: Saved Page Drafts for empty visible fields (crash/reload recovery).
      // Track per-field keys so staggered late-loading fields (e.g. 1500ms+) still prompt even after early fields restored.
      if (drafts && !drafts.locked && drafts.form?.fields.length) {
        const allElements = collectTrackableElements(document);
        const emptyFieldKeys: string[] = [];
        let firstEmptyMatch: Element | null = null;
        for (const field of drafts.form.fields) {
          const match = findMatchingElement(field, document, window.location.href, allElements);
          if (
            match &&
            isElementVisibleForFill(match) &&
            extractElementValue(match).value.trim() === ''
          ) {
            emptyFieldKeys.push(field.fieldKey);
            if (!firstEmptyMatch) firstEmptyMatch = match;
          }
        }

        if (emptyFieldKeys.length > 0 && firstEmptyMatch) {
          let promptedSet = promptedDraftFieldKeys.get(canonicalUrl);
          if (!promptedSet) {
            promptedSet = new Set<string>();
            promptedDraftFieldKeys.set(canonicalUrl, promptedSet);
          }
          const hasUnpromptedField = emptyFieldKeys.some((key) => !promptedSet!.has(key));
          if (hasUnpromptedField) {
            for (const key of emptyFieldKeys) promptedSet.add(key);
            const ctrl = await ensureOverlayMounted();
            ctrl?.dismissReviewPopup();
            ctrl?.showReloadPrompt(emptyFieldKeys.length, drafts.form.updatedAt, firstEmptyMatch);
          }
          return;
        }
      }

      const hasPromptedDraftForUrl = (promptedDraftFieldKeys.get(canonicalUrl)?.size ?? 0) > 0;

      // Priority 2: Unanswered pending profile reviews from a previous form submit (top frame only to avoid duplicate popups across iframes)
      if (
        isTopFrame &&
        config.autoLearnProfile &&
        !drafts?.locked &&
        !hasPromptedDraftForUrl &&
        !reviewPromptedUrls.has(canonicalUrl)
      ) {
        try {
          const pendingRes = await sendBackgroundMessage<
            Extract<BackgroundResponse, { ok: true; locked: boolean; pending: PendingReviewEntry[] }>
          >({ type: 'GET_PENDING_REVIEWS' });
          if (pendingRes.ok && !pendingRes.locked && pendingRes.pending.length > 0) {
            reviewPromptedUrls.add(canonicalUrl);
            const ctrl = await ensureOverlayMounted();
            ctrl?.showReviewPopup(pendingRes.pending);
            return;
          }
        } catch {
          // Ignore invalidated worker
        }
      }

      // Priority 3: Cross-site Profile Autofill when >= 2 empty visible fields match (1-line anchored bar)
      if (
        config.enableProfileAutofill &&
        !drafts?.locked &&
        !hasPromptedDraftForUrl &&
        !autofillPromptedUrls.has(canonicalUrl)
      ) {
        const profile = cachedProfile ?? (await loadProfile());
        if (profile.length > 0) {
          const matches = findAutofillTargets(profile, document, config.exclusions);
          if (matches.length >= 2 && matches[0]) {
            autofillPromptedUrls.add(canonicalUrl);
            const ctrl = await ensureOverlayMounted();
            ctrl?.showAutofillPrompt(matches.length, matches[0].element);
          }
        }
      }
    };

    const scheduleReloadPromptCheck = (delayMs = 150) => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        void runReloadPromptCheck();
      }, delayMs);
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
        void ensureOverlayMounted().then((ctrl) =>
          ctrl?.showToast(
            'Saved a backup of your text before it was cleared.',
            true,
            input.fingerprint.fieldKey
          )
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
    void configReadyPromise.then(() => {
      if (ctx.isInvalid) return;
      syncTrackerActive();
      if (config.showIndicator) {
        void ensureOverlayMounted();
      }
      scheduleReloadPromptCheck();
    });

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

    const handleAcceptPendingReviews = async (ids: string[]): Promise<string> => {
      if (ids.length === 0) return 'Nothing to save';
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; accepted: number }>
        >({
          type: 'ACCEPT_PENDING_REVIEW',
          ids,
        });
        cachedProfile = null;
        if (res.ok && res.accepted > 0) {
          return `Saved ${res.accepted} ${res.accepted === 1 ? 'field' : 'fields'} to Profile`;
        }
        return 'Nothing saved to Profile';
      } catch {
        return 'Could not save suggestions';
      }
    };

    const handleDismissPendingReviews = async (ids: string[]): Promise<void> => {
      if (ids.length === 0) return;
      try {
        await sendBackgroundMessage<Extract<BackgroundResponse, { ok: true; dismissed: number }>>({
          type: 'DISMISS_PENDING_REVIEW',
          ids,
        });
      } catch {
        // Ignore invalidated worker
      }
    };

    const handleNeverOnThisSite = async (): Promise<void> => {
      const host = window.location.hostname;
      if (!host) return;
      try {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
        >({
          type: 'ADD_BLOCKED_DOMAIN',
          domain: host,
        });
        if (res.ok) {
          config = res.config;
          syncTrackerActive();
          controller?.dismissReloadPrompt();
          controller?.dismissReviewPopup();
          controller?.setFocusedField(null);
        }
      } catch {
        // Ignore invalidated worker
      }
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

    // Lazy-mount isolated CLOSED Shadow DOM UI host only when FormUndo actually has something to show
    // (or when user explicitly enabled the floating widget), keeping form-less pages at zero DOM overhead.
    ensureOverlayMountedFn = () => {
      if (controller) return Promise.resolve(controller);
      if (overlayMountPromise) return overlayMountPromise;

      overlayMountPromise = new Promise<OverlayController | null>((resolveMount) => {
        hostEl = document.createElement('div');
        hostEl.setAttribute('data-formundo-ui', 'true');
        const shadow = hostEl.attachShadow({ mode: 'closed' });

        const styleEl = document.createElement('style');
        styleEl.textContent = `${themeCss}\n${OVERLAY_STYLES}`;
        const mountEl = document.createElement('div');
        shadow.append(styleEl, mountEl);
        (document.body ?? document.documentElement).appendChild(hostEl);

        let settled = false;
        reactRoot = createRoot(mountEl);
        reactRoot.render(
          React.createElement(ContentOverlayHost, {
            register: (ctrl) => {
              controller = ctrl;
              ctrl.refreshIndicator(config.showIndicator);
              ctrl.refreshInlineTrigger(config.showInlineTrigger);
              if (!settled) {
                settled = true;
                resolveMount(ctrl);
              }
            },
            siteHostname: window.location.hostname,
            loadPageDrafts,
            onRestoreForm: handleRestoreForm,
            onRestoreField: handleRestoreField,
            onFillProfileField: handleFillProfileField,
            onAutofillProfile: handleAutofillProfile,
            onAcceptPendingReviews: handleAcceptPendingReviews,
            onDismissPendingReviews: handleDismissPendingReviews,
            onNeverOnThisSite: handleNeverOnThisSite,
            onUnlock: handleUnlock,
          })
        );
      });

      return overlayMountPromise;
    };

    if (config.showIndicator) {
      void ensureOverlayMounted();
    }

    const refreshTabBadge = () => {
      if (!isTopFrame || ctx.isInvalid) return;
      void sendBackgroundMessage({
        type: 'REFRESH_BADGE',
        canonicalUrl: window.location.href,
      }).catch(() => {
        // Ignore invalidated worker
      });
    };
    refreshTabBadge();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshTabBadge();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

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
        !isElementVisibleForFill(el) ||
        checkSensitiveField(el, config.exclusions).blocked ||
        extractElementValue(el).value.trim() !== ''
      ) {
        activeInlineElement = null;
        controller?.setFocusedField(null);
        return;
      }

      // Phase F quiet focus gating: never show inline suggestions on chat, search, OTP, verification steps, or unrecognized fields
      const focusProfileGate = evaluateCaptureGate({
        element: el,
        doc: document,
        url: window.location.href,
        config,
        intent: 'profile',
        enterClearedElements: tracker.enterClearedElements,
      });
      if (!focusProfileGate.allowed && focusProfileGate.gate !== 4) {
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

        let profileMatch = null;
        if (
          focusProfileGate.allowed &&
          config.enableProfileAutofill &&
          !drafts?.locked &&
          profile.length > 0
        ) {
          const hasSavedCustom = profile.some((f) => f.isCustom);
          const hasSavedManualOnly = profile.some((f) => MANUAL_ONLY_FIELD_KEYS.has(f.fieldKey));
          const scope = el.closest('form') ?? document;
          const holisticCls = parseFormFields(scope, {
            rules: config.exclusions,
            allowCustom: hasSavedCustom,
            allowManualOnly: hasSavedManualOnly,
          }).get(el);
          profileMatch = holisticCls
            ? resolveProfileSuggestionsForElement(el, profile, config.exclusions, holisticCls)
            : null;
        }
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
          const ctrl = await ensureOverlayMounted();
          ctrl?.setFocusedField({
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

    // Hide the focused-field icon immediately on blur (Tab or click outside) unless focus moved into FormUndo UI
    const onFocusOutInline = (ev: FocusEvent) => {
      if (!activeInlineElement) return;
      const related = ev.relatedTarget;
      if (
        related instanceof Element &&
        (related.getAttribute('data-formundo-ui') === 'true' ||
          related.closest?.('[data-formundo-ui="true"]'))
      ) {
        return;
      }
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      const el = resolveEditableRoot(primaryTarget);
      if (!el || el === activeInlineElement) {
        activeInlineElement = null;
        controller?.setFocusedField(null);
      }
    };
    window.addEventListener('focusout', onFocusOutInline, true);

    // Track live editable profile candidates ONLY after blur/change when value passes Gate 5 & Gate 6 (never half-typed!)
    const rememberProfileCandidate = (el: Element) => {
      if (suppressProfileLearn > 0 || !config.autoLearnProfile || !canCaptureCurrentPage()) return;
      const value = extractProfileValueForElement(el);
      if (!value) {
        editedProfileCandidates.delete(el);
        return;
      }
      const gate = evaluateCaptureGate({
        element: el,
        doc: document,
        url: window.location.href,
        value,
        config,
        intent: 'profile',
        enterClearedElements: tracker.enterClearedElements,
      });
      if (!gate.allowed) {
        editedProfileCandidates.delete(el);
        return;
      }
      const classification = classifyElement(el, {
        rules: config.exclusions,
        allowCustom: false,
      });
      if (
        !classification ||
        !isValidProfileValue(classification.fieldKey, value, classification.isCustom, el)
      ) {
        editedProfileCandidates.delete(el);
        return;
      }
      const normalizedValue =
        classification.fieldKey === 'dateOfBirth'
          ? normalizeDateOfBirth(value, extractDateHintsFromElement(el)) ?? value
          : value;
      editedProfileCandidates.set(el, {
        fieldKey: classification.fieldKey,
        category: classification.category,
        isCustom: classification.isCustom,
        label: classification.label,
        tokens: classification.tokens,
        value: normalizedValue,
        sourceOrigin: window.location.origin,
        savedReason: buildProfileSavedReason(el, classification.label, window.location.href, false),
      });
    };

    const collectAndQueueSubmitItems = (
      root: Document | Element,
      fullUrl: string,
      includeCached: boolean
    ): Promise<unknown> => {
      const elements =
        root instanceof Document
          ? collectTrackableElements(root)
          : Array.from(root.querySelectorAll('input, textarea, select, [contenteditable]'));

      const items: LearnProfileItem[] = [];
      const seenKeys = new Set<string>();
      for (const el of elements) {
        const item = buildLearnItem(el, false);
        if (item && !seenKeys.has(item.fieldKey)) {
          seenKeys.add(item.fieldKey);
          learnedThisPage.set(item.fieldKey, item.value);
          items.push(item);
        }
      }

      if (includeCached) {
        for (const [el, candidate] of editedProfileCandidates.entries()) {
          if (seenKeys.has(candidate.fieldKey)) continue;
          if (learnedThisPage.get(candidate.fieldKey) === candidate.value) continue;
          if (root instanceof Element && el.isConnected && !root.contains(el)) continue;
          seenKeys.add(candidate.fieldKey);
          learnedThisPage.set(candidate.fieldKey, candidate.value);
          items.push(candidate);
        }
      }

      if (items.length === 0) return Promise.resolve();
      // Dispatch immediately without awaiting prior chains so navigating submits reach the SW before unload.
      return sendBackgroundMessage({
        type: 'QUEUE_PENDING_REVIEW',
        fullUrl,
        items,
      }).catch(() => undefined);
    };

    // Record edited profile candidates in memory on blur/change, but wait until an actual submit
    // (native submit, submit-like button click, form removal, or SPA navigation) before queueing a save prompt.
    const onLearnFieldEvent = (ev: Event) => {
      if (suppressProfileLearn > 0 || !config.autoLearnProfile || !canCaptureCurrentPage()) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      const el = resolveEditableRoot(primaryTarget);
      if (!el) return;

      rememberProfileCandidate(el);
    };
    window.addEventListener('focusout', onLearnFieldEvent, true);
    window.addEventListener('change', onLearnFieldEvent, true);

    // Passive profile batch learning on native form submit → immediate IPC dispatch so navigating submits never drop items
    const onSubmit = (ev: Event) => {
      if (suppressProfileLearn > 0 || !config.autoLearnProfile || !canCaptureCurrentPage()) return;
      const target = ev.target;
      const root: Document | Element = target instanceof HTMLFormElement ? target : document;
      const submitQueuePromise = collectAndQueueSubmitItems(root, window.location.href, true);

      void (async () => {
        await submitQueuePromise;
        await showPendingReviewPopup();
      })();
      queueMicrotask(() => checkLocationChanged());
      setTimeout(() => checkLocationChanged(), 80);
    };
    window.addEventListener('submit', onSubmit, true);

    // Detect SPA button-only submits (no native <form> submit event) and schedule URL check after clicks
    const onDocumentClick = (ev: Event) => {
      if (ev.isTrusted && suppressProfileLearn === 0 && config.autoLearnProfile && canCaptureCurrentPage()) {
        const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
        const nodes = path.length > 0 ? path : [ev.target];
        for (const node of nodes) {
          if (!(node instanceof Element)) continue;
          if (node.getAttribute('data-formundo-ui') === 'true') break;
          if (isSubmitLikeButton(node)) {
            const formRoot = node.closest('form') ?? document;
            const queuePromise = collectAndQueueSubmitItems(formRoot, window.location.href, true);
            if (submitReviewTimer) clearTimeout(submitReviewTimer);
            submitReviewTimer = setTimeout(() => {
              submitReviewTimer = null;
              void (async () => {
                await queuePromise;
                await showPendingReviewPopup();
              })();
            }, 120);
            break;
          }
        }
      }
      queueMicrotask(() => checkLocationChanged());
      setTimeout(() => checkLocationChanged(), 80);
    };
    window.addEventListener('click', onDocumentClick, true);

    let lastContextMenuElement: Element | null = null;
    const onContextMenu = (ev: MouseEvent) => {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      lastContextMenuElement = resolveEditableRoot(primaryTarget);
    };
    window.addEventListener('contextmenu', onContextMenu, true);

    const onInlineInput = (ev: Event) => {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const primaryTarget = path.length > 0 ? path[0] ?? ev.target : ev.target;
      const el = resolveEditableRoot(primaryTarget);
      if (activeInlineElement && el === activeInlineElement && extractElementValue(el).value.trim() !== '') {
        activeInlineElement = null;
        controller?.setFocusedField(null);
      }
    };
    window.addEventListener('input', onInlineInput, true);

    // Keyboard shortcut fallback (Alt+Shift+R) — ignore untrusted synthetic keyboard events from page scripts
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!ev.isTrusted) return;
      if (ev.altKey && ev.shiftKey && ev.key.toLowerCase() === 'r') {
        ev.preventDefault();
        void ensureOverlayMounted().then((ctrl) => ctrl?.open());
      }
      if (ev.key === 'Enter') {
        queueMicrotask(() => checkLocationChanged());
        setTimeout(() => checkLocationChanged(), 80);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    // Track SPA navigation changes from the content script without monkey-patching isolated-world history.pushState
    let lastHref = window.location.href;
    const checkLocationChanged = () => {
      const nextHref = window.location.href;
      if (nextHref === lastHref) return;
      const prevHref = lastHref;
      lastHref = nextHref;

      // Cancel any pending same-page button-submit review timer; the new route's Priority 1/2 check handles it cleanly.
      if (submitReviewTimer) {
        clearTimeout(submitReviewTimer);
        submitReviewTimer = null;
      }

      // Flush any unsaved drafts & profile candidates tied to the previous URL before resetting page state
      void tracker.flushAll('pagehide');
      if (editedProfileCandidates.size > 0 && suppressProfileLearn === 0 && config.autoLearnProfile && canCaptureCurrentPage()) {
        const pendingItems: LearnProfileItem[] = [];
        for (const candidate of editedProfileCandidates.values()) {
          if (learnedThisPage.get(candidate.fieldKey) === candidate.value) continue;
          learnedThisPage.set(candidate.fieldKey, candidate.value);
          pendingItems.push(candidate);
        }
        if (pendingItems.length > 0) {
          void sendBackgroundMessage({
            type: 'QUEUE_PENDING_REVIEW',
            fullUrl: prevHref,
            items: pendingItems,
          }).catch(() => undefined);
        }
      }

      cachedDrafts = null;
      cachedProfile = null;
      activeInlineElement = null;
      learnedThisPage.clear();
      editedProfileCandidates.clear();
      promptedDraftFieldKeys.clear();
      autofillPromptedUrls.clear();
      reviewPromptedUrls.clear();
      syncTrackerActive();
      controller?.reloadDrafts();
      scheduleReloadPromptCheck(120);
      setTimeout(() => {
        cachedDrafts = null;
        void runReloadPromptCheck();
      }, 380);
      refreshTabBadge();
    };
    window.addEventListener('popstate', checkLocationChanged);
    window.addEventListener('hashchange', checkLocationChanged);

    // Native Navigation API (Chrome/Edge) sees page-world pushState/replaceState from content scripts
    const navApi = (
      window as unknown as {
        navigation?: EventTarget;
      }
    ).navigation;
    navApi?.addEventListener?.('currententrychange', checkLocationChanged);
    navApi?.addEventListener?.('navigatesuccess', checkLocationChanged);

    // Lightweight fallback ONLY for browsers without native window.navigation (e.g. Firefox)
    const urlPollTimer = navApi ? null : setInterval(checkLocationChanged, 400);

    // Watch DOM changes: late-rendered fields (A13) + form disappearance submit detection (A3)
    // Ignore non-form DOM churn (counters, ads, timers) to stay within the performance budget.
    const mutationObserver = new MutationObserver((records) => {
      checkLocationChanged();

      let removedFormOrEditedField = false;
      let addedEditable = false;
      for (const rec of records) {
        for (const node of rec.removedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.getAttribute('data-formundo-ui') === 'true') continue;
          if (
            node.tagName === 'FORM' ||
            node.matches?.(EDITABLE_QUICK_SELECTOR) ||
            node.querySelector?.('form, input, textarea, select, [contenteditable]') !== null
          ) {
            removedFormOrEditedField = true;
            break;
          }
        }
        if (!addedEditable) {
          for (const node of rec.addedNodes) {
            if (!(node instanceof Element)) continue;
            if (node.getAttribute('data-formundo-ui') === 'true') continue;
            if (
              node.tagName === 'FORM' ||
              node.matches?.(EDITABLE_QUICK_SELECTOR) ||
              node.querySelector?.(EDITABLE_QUICK_SELECTOR) !== null
            ) {
              addedEditable = true;
              break;
            }
          }
        }
      }

      if (removedFormOrEditedField) {
        void tracker.flushDetached('manual');

        if (editedProfileCandidates.size > 0 && suppressProfileLearn === 0 && config.autoLearnProfile && canCaptureCurrentPage()) {
          const detachedItems: LearnProfileItem[] = [];
          for (const [el, candidate] of Array.from(editedProfileCandidates.entries())) {
            if (!el.isConnected) {
              editedProfileCandidates.delete(el);
              if (learnedThisPage.get(candidate.fieldKey) !== candidate.value) {
                learnedThisPage.set(candidate.fieldKey, candidate.value);
                detachedItems.push(candidate);
              }
            }
          }
          if (detachedItems.length > 0) {
            const p = sendBackgroundMessage({
              type: 'QUEUE_PENDING_REVIEW',
              fullUrl: window.location.href,
              items: detachedItems,
            }).catch(() => undefined);
            void (async () => {
              await p;
              await showPendingReviewPopup();
            })();
          }
        }
      }

      if (addedEditable || removedFormOrEditedField) {
        cachedDrafts = null;
        scheduleReloadPromptCheck(120);
      }
    });
    mutationObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    // React to config updates
    const onStorageChange = () => {
      if (ctx.isInvalid) return;
      void (async () => {
        cachedProfile = null;
        await loadConfig();
        syncTrackerActive();
      })();
    };
    browser.storage.onChanged.addListener(onStorageChange);

    // Message bridge from Popup / Background (only top frame answers tab-level PING_CONTENT)
    const onMessage = (
      message: unknown,
      _sender: unknown,
      sendResponse: (res: ContentResponse) => void
    ) => {
      if (ctx.isInvalid) return false;
      if (!message || typeof message !== 'object' || !('type' in message)) return false;
      const req = message as ContentRequest;
      if (req.type === 'PING_CONTENT' && !isTopFrame) return false;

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
              const ctrl = await ensureOverlayMounted();
              ctrl?.open(req.focusFieldKey, req.toast);
              sendResponse({ ok: true });
              return;
            }
            case 'RESTORE_PAGE': {
              const result = await runSuppressedFillAsync(() =>
                restoreFormSnapshots(req.snapshots, document, window.location.href, {
                  rules: config.exclusions,
                  highlight: true,
                  batchWithRaf: true,
                })
              );
              const ctrl = await ensureOverlayMounted();
              ctrl?.dismissReloadPrompt();
              ctrl?.setFocusedField(null);
              ctrl?.showToast(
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
              const result = await runSuppressedFillAsync(() =>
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
                const ctrl = await ensureOverlayMounted();
                ctrl?.setFocusedField(null);
                ctrl?.showToast(
                  `Restored "${req.snapshot.payload.label || req.snapshot.payload.name || 'field'}"`
                );
              }
              sendResponse({ ok: true, fieldResult: detail });
              return;
            }
            case 'SAVE_FOCUSED_FIELD_TO_PROFILE': {
              const targetEl =
                (lastContextMenuElement?.isConnected ? lastContextMenuElement : null) ??
                resolveEditableRoot(document.activeElement);
              if (!targetEl) {
                sendResponse({ ok: false, error: 'No editable field selected' });
                return;
              }
              const rawVal = extractProfileValueForElement(targetEl);
              if (!rawVal) {
                const ctrl = await ensureOverlayMounted();
                ctrl?.showToast('Type a value in this field first');
                sendResponse({ ok: false, error: 'Field is empty' });
                return;
              }
              // Gate 3 safety boundary: manual right-click STILL never saves secrets, OTPs, CNIC, or cards
              if (
                checkSensitiveField(targetEl, config.exclusions, rawVal).blocked ||
                isVerificationStep(targetEl, document, config.exclusions)
              ) {
                const ctrl = await ensureOverlayMounted();
                ctrl?.showToast('FormUndo skips passwords, codes, cards, and IDs for safety');
                sendResponse({ ok: false, error: 'Sensitive field blocked by Gate 3' });
                return;
              }
              const cls = classifyElement(targetEl, {
                rules: config.exclusions,
                allowCustom: true,
              });
              if (!cls || !isValidProfileValue(cls.fieldKey, rawVal, cls.isCustom, targetEl)) {
                const ctrl = await ensureOverlayMounted();
                ctrl?.showToast('Could not save this field to Profile');
                sendResponse({ ok: false, error: 'Field value did not pass validation' });
                return;
              }
              const normVal =
                cls.fieldKey === 'dateOfBirth'
                  ? normalizeDateOfBirth(rawVal, extractDateHintsFromElement(targetEl)) ?? rawVal
                  : rawVal;
              await sendLearnItems([
                {
                  fieldKey: cls.fieldKey,
                  category: cls.category,
                  isCustom: cls.isCustom,
                  label: cls.label,
                  tokens: cls.tokens,
                  value: normVal,
                  sourceOrigin: window.location.origin,
                  savedReason: buildProfileSavedReason(targetEl, cls.label, window.location.href, true),
                },
              ]);
              await showPendingReviewPopup();
              sendResponse({ ok: true });
              return;
            }
            case 'AUTOFILL_PROFILE': {
              const res = await runSuppressedFillAsync(() =>
                autofillFromProfile(req.fields, document, {
                  rules: config.exclusions,
                  highlight: true,
                  batchWithRaf: true,
                })
              );
              const ctrl = await ensureOverlayMounted();
              ctrl?.dismissReloadPrompt();
              ctrl?.setFocusedField(null);
              ctrl?.showToast(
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
      if (submitReviewTimer) clearTimeout(submitReviewTimer);
      if (urlPollTimer) clearInterval(urlPollTimer);
      mutationObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      navApi?.removeEventListener?.('currententrychange', checkLocationChanged);
      navApi?.removeEventListener?.('navigatesuccess', checkLocationChanged);
      tracker.destroy();
      window.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('focusout', onFocusOutInline, true);
      window.removeEventListener('focusout', onLearnFieldEvent, true);
      window.removeEventListener('change', onLearnFieldEvent, true);
      window.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('click', onDocumentClick, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('input', onInlineInput, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('popstate', checkLocationChanged);
      window.removeEventListener('hashchange', checkLocationChanged);
      browser.storage.onChanged.removeListener(onStorageChange);
      browser.runtime.onMessage.removeListener(onMessage);
      reactRoot?.unmount();
      hostEl?.remove();
    });
  },
});
