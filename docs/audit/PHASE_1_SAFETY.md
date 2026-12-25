# FormUndo — Phase 1: Safety and Data Loss

- **Date:** 25 December 2026
- **Branch:** `phase-1-safety` (branched from `phase-0-baseline`)
- **Exit Criteria:** Hostile page gets nothing; no pending item disappears after submit.

---

## Changes

1. **Closed Shadow Root + Untrusted Click Rejection + Visible-Only Filling (`A1`, `A1b`)**
   - `src/entrypoints/capture.content.ts`: Mounted UI host with `attachShadow({ mode: 'closed' })` (`hostEl.shadowRoot === null` from page JS), guarded `Alt+Shift+R` with `ev.isTrusted`, and checked `isElementVisibleForFill` before inline focus suggestions or draft recovery counting.
   - `src/ui/TimeMachineOverlay.tsx` & `src/ui/InlineFieldPopover.tsx`: Added `isTrusted === true` checks on all fill, restore, copy, save, discard, and open handlers.
   - `src/core/restoreEngine.ts`: Added `isElementVisibleForFill()` checking `hidden`, `inert`, `aria-hidden`, `disabled`, `readOnly`, `type="hidden"`, `display: none`, `visibility: hidden/collapse`, `opacity <= 0.01`, `pointer-events: none`, clipped containers, and offscreen/tiny layout geometry (crossing shadow boundaries); enforced inside `findAutofillTargets()`, `fillElementValue()`, and `restoreElementSnapshot()`.

2. **Persistent Pending Reviews Across Navigation (`A2`)**
   - `src/entrypoints/capture.content.ts`: Dispatches `QUEUE_PENDING_REVIEW` synchronously inside capture-phase `submit` before document teardown, and checks `GET_PENDING_REVIEWS` on subsequent page loads so unanswered items appear on the next page.
   - `src/entrypoints/popup/PopupApp.tsx`: Displays pending items (`data-testid="popup-pending-reviews"`) with per-item Save/Discard and Save all / Discard controls.
   - `src/entrypoints/options/OptionsApp.tsx`: Displays waiting items in the Profile tab (`data-testid="options-pending-reviews"`).
   - `src/entrypoints/background.ts`: Reflects pending review count on the toolbar badge when no drafts exist for the current URL.

3. **Minimal Permissions & Narrow Host Scope (`A11`)**
   - `wxt.config.ts`: Replaced `tabs` with `activeTab`, removed `https://*/*` and `http://127.0.0.1/*` from `optional_host_permissions` (leaving only `googleapis.com` and `dropboxapi.com`), and updated manifest title and summary to the audit listing copy.
   - `src/entrypoints/capture.content.ts`, `src/entrypoints/background.ts`, `src/entrypoints/popup/PopupApp.tsx`: Replaced `tabs.onActivated`/`tabs.onUpdated` badge listeners with content-script `REFRESH_BADGE` (startup + `visibilitychange` + route change) and `PING_CONTENT` fallback in the popup.
   - `src/core/cloudOAuth.ts`: Gracefully handles user-hosted WebDAV origins via CORS without requiring blanket `https://*/*`.

4. **Honest Documentation & Auto-Key Disclosure (`A10`, `A12`)**
   - `src/entrypoints/options/OptionsApp.tsx`: Added plain disclosure (`data-testid="dv-autokey-disclosure"`) in Security -> Passphrase lock explaining that without a passphrase the local encryption key is stored alongside browser data in `storage.local`.
   - `README.md`, `PRIVACY.md`, `SECURITY.md`: Removed stale `connect-src 'none'` / "zero cloud sync" contradictions, documented `activeTab` and narrowed optional cloud hosts, and documented the honest local auto-key vs passphrase model.

5. **Real-Browser Closed Shadow DOM Test Harness**
   - Added `tests/e2e/helpers/closedOverlay.ts` using CDP (`DOM.getDocument({ pierce: true })` + real `page.mouse.click(x, y)` dispatching `isTrusted: true`) with zero backdoors in `src/`.
   - Added visibility-guard unit test in `tests/unit/restoreEngine.test.ts` and mixed visible+hidden honeypot test `A1b` in `tests/e2e/audit-baseline.spec.ts`.

---

## Verified Evidence (Real Chromium MV3)

- `npm run typecheck`: **PASS** (0 errors)
- `npm test`: **PASS** (12 files · **68/68** unit tests)
- `npm run build` & `npm run build:firefox`: **PASS**
- `npm run test:e2e:core`: **PASS** (**16/16** Chromium MV3 E2E tests against closed Shadow DOM)
- `npm run test:e2e:audit`: **7 passed / 7 failed**
  - **Passed (Phase 1 complete):** `A1`, `A1b`, `A2`, `A10`, `A11`, `A12` (plus `A3` currently passes via `MutationObserver` + pending review check on form removal; Phase 2 will add dedicated button-click / non-removing SPA submit detection)
  - **Still failing (Phases 2–6):** `A4` (iframes), `A5` (page-world `pushState`), `A6` (single LinkedIn field), `A7` (bottom-right card), `A8` (built-in Google OAuth Client ID + renewal), `A9` (retention presets), `A13` (staggered 1500ms late-loading fields)

---

## What Was Not Tested

- **Edge and Firefox live browser runs:** Both Chrome and Firefox MV3 bundles compiled cleanly, but Playwright E2E ran only on Chromium.
- **Real WebDAV server without CORS:** After removing blanket `https://*/*` from `optional_host_permissions`, WebDAV servers that do not send CORS headers cannot be fetched from the extension without per-origin CORS support (covered by our local CORS WebDAV test in `cloud-sync.spec.ts`; Phase 6 moves Dropbox/WebDAV under Advanced).
- **Direct unit test of synthetic `isTrusted: false` click rejection inside React UI:** Verified structurally in `TimeMachineOverlay.tsx` and `InlineFieldPopover.tsx`, and end-to-end against real Chromium (`A1` proves page JS cannot access the closed shadow root or trigger synthetic clicks; `A1b` and all 16 core tests prove real `isTrusted: true` mouse clicks succeed).
