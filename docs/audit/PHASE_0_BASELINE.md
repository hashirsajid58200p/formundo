# FormUndo — Phase 0 Audit Baseline

- **Date:** 25 December 2026
- **Branch:** `phase-0-baseline` (branched from `main` at `338f45d`)
- **Browser Tested:** Real Chromium MV3 via Playwright (`channel: 'chromium'`, unpacked `.output/chrome-mv3`)
- **Command Suite:**
  - `npm run typecheck` — **PASS** (0 errors)
  - `npm test` — **PASS** (12 files, 67/67 unit tests)
  - `npm run test:e2e:core` — **PASS** (3 files, 16/16 Playwright Chromium E2E tests)
  - `npm run test:e2e:audit` — **FAIL** (13/13 failing reproduction tests in `tests/e2e/audit-baseline.spec.ts`)

---

## New Phase 0 Test Pages (`tests/e2e/fixtures/`)

| Test Page | Purpose |
| :--- | :--- |
| `audit-normal-submit.html` + `audit-thanks.html` | Standard `<form method="GET" action="/audit/thanks">` that navigates away immediately on submit |
| `audit-button-submit.html` | SPA `<div>` form submitted with `<button type="button">` (no native `submit` event; form removed from DOM on click) |
| `audit-iframe-host.html` + `audit-iframe-form.html` | Job-board host page embedding a cross-origin iframe form (`127.0.0.1` -> `localhost` on a second port) |
| `audit-single-linkedin.html` | Minimal page with a single empty LinkedIn URL field |
| `audit-late-fields.html` | Async-hydrated form mounting an early field immediately and a late field after `1500ms` |
| `audit-spa-pushstate.html` | SPA route switcher calling page-world `window.history.pushState` while reusing the same DOM `<textarea>` (no `childList` mutation) |
| `audit-hostile.html` | Adversarial page with `display:none`, `opacity:0`, and `left:-9999px` honeypot inputs plus JS that accesses `shadowRoot` and triggers synthetic `.click()` (`isTrusted === false`) |

---

## Audit Reproduction Matrix

Every item from the audit table plus the staggered late-loading field case was tested directly in real Chromium against the current unpacked MV3 build.

| Test ID | Severity | Audit Finding | Target Phase | Status | Observed Evidence in Real Chromium |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A1** | Critical | Hostile page adds hidden fields, accesses open shadow root, clicks Autofill (`isTrusted: false`), and reads saved profile values | Phase 1 | **REPRODUCED (FAIL)** | `shadowRootAccessible=true`, `clickedSynthetic=true`. Hostile page silently exfiltrated all 3 hidden fields: `trap-email` (`display:none` -> `jordan@acmelabs.io`), `trap-linkedin` (`opacity:0` -> `https://www.linkedin.com/in/jordantaylor`), `trap-github` (`left:-9999px` -> `https://github.com/jordantaylor`). |
| **A2** | Critical | Normal `<form>` submit leaves page before user can answer save popup; popup & options never list pending items | Phase 1 | **REPRODUCED (FAIL)** | Submitting `/audit/normal-submit` navigated to `/audit/thanks`. `dv-review-popup` did not appear on `/audit/thanks`, and `popup.html` had zero UI listing pending profile review items (`grep` confirmed `PopupApp.tsx` and `OptionsApp.tsx` never call `GET_PENDING_REVIEWS`). |
| **A3** | Critical | Button-only SPA form with no native `submit` event never asks to save | Phase 2 | **REPRODUCED (FAIL)** | Filling 4 fields in `audit-button-submit.html` and clicking `<button type="button">` removed the form and showed the done view; `dv-review-popup` never appeared. |
| **A4** | High | Forms inside iframes are ignored (`capture.content.ts` lacks `allFrames: true`) | Phase 2 | **REPRODUCED (FAIL)** | Typing into the cross-origin iframe (`audit-iframe-form.html`) and waiting `1800ms` saved `0` snapshots (`GET_PAGE_DRAFTS` returned `countForUrl: 0`). |
| **A5** | High | Patching `history.pushState` in a content script isolated world does not see page-world `history.pushState` | Phase 2 | **REPRODUCED (FAIL)** | After waiting past the hardcoded `750ms` startup timer on `/audit/spa/step-1` and clicking the page button calling `window.history.pushState(..., '/audit/spa/step-2')` without `childList` mutation, `dv-reload-prompt` never appeared. *(Note: existing test B6 only passed because `job-multistep.html` replaced `innerHTML`, triggering `MutationObserver`, and because a click before `750ms` accidentally raced the startup timer.)* |
| **A6** | High | Field suggestions are off by default (`showInlineTrigger: false`) and autofill card requires `>= 2` fields, so a lone LinkedIn field gets nothing | Phase 4 | **REPRODUCED (FAIL)** | With default config and a seeded LinkedIn profile value, visiting `audit-single-linkedin.html` and focusing the input showed neither `dv-inline-trigger` nor `dv-autofill-prompt`. |
| **A7** | High | Recovery, autofill, and save cards sit fixed bottom-right until clicked | Phase 3 | **REPRODUCED (FAIL)** | On reload recovery, `dv-reload-prompt` computed style was `{"position":"fixed","right":"16px","bottom":"16px"}` with no auto-dismiss timer. |
| **A8** | High | No Google OAuth Client ID ships by default; implicit `response_type=token` expires in ~1h with no renewal | Phase 6 | **REPRODUCED (FAIL)** | Clicking **Connect Google Drive** in Options -> Security failed immediately with `"Google OAuth Client ID is not configured yet. Expand \"Custom Client ID\" below or set VITE_GOOGLE_CLIENT_ID when building."` Code inspection of `src/core/cloudOAuth.ts:93` confirmed `response_type=token` with no silent renewal or `identity.getAuthToken`. |
| **A9** | Medium | Draft retention offers only 7, 14, 30, or 90 days (default 30) | Phase 5 | **REPRODUCED (FAIL)** | Options -> Settings `Keep drafts for` select defaulted to `"30"` with options `["7","14","30","90"]`; missing `1`, `2`, `3`, and custom value. |
| **A10** | Medium | `README.md` says zero network (`connect-src 'none'`) and zero cloud sync, contradicting manifest and `PRIVACY.md` | Phase 1 | **REPRODUCED (FAIL)** | `README.md:90` still states `Zero Network Access: Enforced by Manifest V3 CSP (connect-src 'none'). Zero telemetry, zero cloud sync, zero external requests.` while `wxt.config.ts:45` allows `connect-src 'self' https: http://127.0.0.1:*` and `PRIVACY.md` documents optional cloud sync. |
| **A11** | Medium | Built manifest includes `tabs` permission and broad optional host wildcards (`https://*/*`, `http://127.0.0.1/*`) | Phase 1 | **REPRODUCED (FAIL)** | `.output/chrome-mv3/manifest.json` contains `"tabs"` in `permissions` and both `"https://*/*"` and `"http://127.0.0.1/*"` in `optional_host_permissions`. |
| **A12** | Medium | Without a passphrase, the encryption key is stored beside the data in `storage.local` (`autoKeyJwk`) without honest disclosure in Security UI | Phase 1 | **REPRODUCED (FAIL)** | `src/core/storage.ts:244-253` stores `autoKeyJwk` in `browser.storage.local` (`formundo_key_meta`), and the Options -> Security tab does not explain that without a passphrase the key sits beside the vault on the device. |
| **A13** | High (Fixture) | Staggered late-loading field (`1500ms`) after early field restore | Phase 2 | **REPRODUCED (FAIL)** | When `early-name` renders at `0ms` and user clicks Restore, `reloadPromptedUrls.add(canonicalUrl)` prevents `late-summary` (mounting at `1500ms`) from being restored or offered again. |

---

## CI Integration

Added `.github/workflows/ci.yml` running on `push` (`main`, `phase-*`) and `pull_request`:
1. `npm run typecheck`
2. `npm test` (Vitest)
3. `npm run build` (Chrome MV3) and `npm run build:firefox` (Firefox MV3)
4. `npx playwright install --with-deps chromium`
5. `npm run test:e2e:core` (16 existing regression tests in real Chromium)
6. `npm run test:e2e:audit` (13 Phase 0 audit tests in real Chromium; uploads Playwright trace artifacts on failure)

---

## What Was Not Tested in Phase 0

- **Edge and Firefox real-browser E2E runs:** Only Chromium MV3 was executed in Phase 0 (`build:firefox` compiled cleanly, but Firefox/Edge browser automation is scheduled in later phases).
- **Live GitHub Actions runner execution:** `.github/workflows/ci.yml` was authored locally on `phase-0-baseline` and has not been pushed to trigger a remote GitHub runner yet (pending owner approval to push/merge).
- **Real Google OAuth sign-in / 1-hour token expiration:** Confirmed unconfigured Client ID in Chromium and `response_type=token` in `cloudOAuth.ts`; live Google account OAuth testing awaits Phase 6 credentials.
- **No production source code was modified** in Phase 0 (`src/` is untouched by design so every baseline failure is pure and reproducible).
