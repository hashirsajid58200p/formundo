# FormUndo — Phase 2: Capture Everywhere

- **Date:** 25 December 2026
- **Branch:** `phase-2-capture` (branched from `phase-1-safety`)
- **Exit Criteria:** Every test page saves and restores, including cross-origin iframes, button-only submits, SPA `pushState`, staggered late-loading fields, and after closing and reopening the browser.

---

## Changes

1. **All Frames + Cross-Origin Iframe Scoping (`A4`)**
   - `src/entrypoints/capture.content.ts`: Enabled `allFrames: true` (skipping non-`http(s)` frames). Same-origin subframes respect parent exclusions; cross-origin subframes stay strictly scoped to their own origin/URL so data never leaks onto the host site. Only the top frame refreshes tab badges, auto-displays prior unanswered pending reviews on load, and answers `PING_CONTENT`.
   - `src/entrypoints/background.ts`: Guarded badge updates by `sender.frameId === 0` so embedded subframes never overwrite the top frame's toolbar badge.
   - `src/ui/TimeMachineOverlay.tsx`: Focused the primary `Restore Entire Form` button when drafts load so keyboard-only `Alt+Shift+R` -> `Enter` recovery works cleanly inside both top frames and cross-origin iframes.

2. **Submit Detection Across All 4 Patterns (`A3`)**
   - `src/capture/formTracker.ts`: Exported `isSubmitLikeButton()` recognizing native submit controls plus `<button type="button">` / `[role="button"]` submit/apply/send/save/continue verbs while rejecting cancel/back/reset/search buttons.
   - `src/entrypoints/capture.content.ts`: Captures profile candidates live as the user edits (`editedProfileCandidates`), detects native `submit` events, trusted submit-like button clicks (even in-place AJAX forms that stay in the DOM), form/field removal in `MutationObserver`, and SPA URL transitions.

3. **Content-Script SPA Navigation Detection (`A5`)**
   - `src/entrypoints/capture.content.ts`: Removed the broken isolated-world `window.history.pushState` / `replaceState` monkey-patch and replaced it with native `window.navigation` (`currententrychange` / `navigatesuccess`), `popstate` / `hashchange`, click/keydown/mutation URL re-checks, and a lightweight 400ms URL watcher. Flushes dirty drafts & profile items tied to the previous URL before resetting page state, and cancels stale same-page button-submit review timers on route change.

4. **Staggered Late-Loading Fields & Unload / Crash / Browser-Restart Flush (`A13`, `A14`)**
   - `src/entrypoints/capture.content.ts`: Replaced URL-level `reloadPromptedUrls` and the hardcoded 750ms timer with per-field `promptedDraftFieldKeys` tracking so late-mounted fields (`1500ms+`) still offer recovery after early fields restore.
   - `src/ui/TimeMachineOverlay.tsx`: Cleared transient restore toast when a fresh recovery prompt fires for newly mounted fields.
   - `src/capture/formTracker.ts`: Added `beforeunload` and `freeze` listeners alongside `pagehide` and `visibilitychange`, cached `lastFingerprint` / `lastFullUrl` / `lastPageTitle` per field so `flushAll` and `flushDetached` preserve drafts even if the form unmounts or the route changes before debounce expires.

---

## Verified Evidence (Real Chromium MV3)

- `npm run typecheck`: **PASS** (0 errors)
- `npm test`: **PASS** (12 files · **70/70** unit tests, including new `isSubmitLikeButton`, `beforeunload`, and `flushDetached` tests)
- `npm run build` & `npm run build:firefox`: **PASS** (built manifest includes `"all_frames": true`)
- `npm run test:e2e:core`: **PASS** (**16/16** Chromium MV3 regression tests)
- `npm run test:e2e:audit`: **11 passed / 4 failed**
  - **Passed (all Phase 1 + Phase 2 targets):** `A1`, `A1b`, `A2`, `A3` (in-place button-only submit without DOM removal), `A4` (cross-origin iframe capture, origin isolation, reload & restore), `A5` (page-world `history.pushState` with zero DOM mutation), `A10`, `A11`, `A12`, `A13` (1500ms staggered late-loading field after early restore), `A14` (rapid typing flushed on tab close & restored after full browser close/reopen)
  - **Still failing (Phases 3–6):** `A6` (Phase 4 — single LinkedIn field), `A7` (Phase 3 — bottom-right card), `A8` (Phase 6 — built-in Google OAuth Client ID + renewal), `A9` (Phase 5 — retention presets)

---

## What Was Not Tested

- **Edge and Firefox live browser runs:** Both MV3 bundles built cleanly; E2E automation ran only in Chromium.
- **Hard OS `SIGKILL` browser crash mid-keystroke:** Browser close/reopen (`A14`) tests `beforeunload`/`pagehide` flush on tab close followed by full process restart; hard `SIGKILL` recovery relies on the existing 1.2s debounce + 2.0s max-wait snapshots and was not killed with `SIGKILL` in Playwright.
- **Cross-origin iframe toolbar popup restore:** Verified in-iframe reload + `Alt+Shift+R` -> `Enter` restore (`A4`); clicking Restore in `popup.html` currently targets the top frame's canonical URL.
