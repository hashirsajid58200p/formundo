# Phase 8: Onboarding & Polish Report

**Branch:** `phase-8-onboarding-polish` (branched from `phase-7-better-than-rest`)  
**Date:** 2026-12-25  
**Goal:** Three short first-run onboarding steps (try demo form, choose draft retention time, optionally connect Google Drive), performance budget (no typing lag + near-zero work on pages without forms), accessibility polish, and initial translations (`_locales`).

---

## 1. Changes Implemented

### 1.1 Three-Step First-Run Onboarding (`src/entrypoints/options/OnboardingFlow.tsx`, `src/entrypoints/options/OptionsApp.tsx`, `src/core/types.ts`, `src/core/storage.ts`)
- Added `onboardingCompleted?: boolean` (default `false`) to `VaultConfig`.
- Built `OnboardingFlow` (`dv-onboarding-card`), displayed cleanly at the top of Options on first run without blocking existing tabs, with 3 short steps:
  1. **Try it on a demo form:** Interactive sandbox textarea with **Simulate accidental clear** and one-click **Restore** so new users see FormUndo working in seconds.
  2. **Choose how long to keep drafts:** One-click retention pills (`1`, `2`, `3 (Default)`, `7`, `30` days) wired directly to `UPDATE_CONFIG`, clearly stating that Profile links never expire.
  3. **Optional Google Drive sync:** Plain summary of `drive.appdata` E2EE + zero servers, with **Connect Google Drive** (opens Security) or **Keep local only & finish** (persists `onboardingCompleted: true`).

### 1.2 Performance Budget (`src/entrypoints/capture.content.ts`, `src/core/db.ts`)
- **Zero-DOM idle footprint on form-less pages:** Replaced eager Shadow DOM + React mounting with lazy `ensureOverlayMounted()` — FormUndo now mounts **zero** `[data-formundo-ui="true"]` DOM nodes and zero React roots on pages without forms (or idle pages with nothing to show), mounting lazily on demand only when showing a recovery bar, autofill bar, focused-field icon, review sheet, toast, or drawer.
- **Zero wasted work on non-form DOM churn:** `MutationObserver` now ignores mutations that do not add or remove form/editable elements (e.g., live counters, clocks, ads, infinite scroll images), and `runReloadPromptCheck()` skips draft/profile queries on form-less pages (checking pending reviews once in top frame only).
- **Zero interval polling on Chrome/Edge:** `setInterval(checkLocationChanged, 400)` now runs ONLY as a fallback in browsers without the native `window.navigation` API (e.g., Firefox).
- **Concurrency bug fixed during verification:** Serialized `VaultDatabase.ensureDefaultProfile()` behind a single in-flight promise (`defaultProfilePromise`) so rapid parallel startup reads on a fresh database can never create duplicate `Personal` profiles.

### 1.3 Accessibility & Translations (`src/ui/theme.css`, `src/core/i18n.ts`, `public/_locales/*/messages.json`, `wxt.config.ts`)
- Added high-contrast `:focus-visible` outlines (`2px solid var(--dv-brand)`) and `@media (prefers-reduced-motion: reduce)` support across Options, Popup, and Shadow DOM overlay (`src/ui/theme.css`).
- Added `default_locale: 'en'` in `wxt.config.ts`, lightweight `t()` helper in `src/core/i18n.ts`, and complete WebExtension `_locales` message catalogs in **6 languages**:
  - `en` (English), `es` (Spanish), `fr` (French), `de` (German), `pt_BR` (Portuguese), `ur` (Urdu).

---

## 2. Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Unit tests (incl. 500-keystroke perf budget & 6-locale check) | `npm test` | **83 / 83 PASS** (15 files; 500 rapid `input` events averaged `< 1ms`/keystroke with zero sync capture) |
| Chrome MV3 build | `npm run build` | PASS (`.output/chrome-mv3`, bundles all 6 `_locales` catalogs) |
| Firefox MV3 build | `npm run build:firefox` | PASS (`.output/firefox-mv3`, bundles all 6 `_locales` catalogs) |
| Playwright Core E2E | `npm run test:e2e:core` | **16 / 16 PASS** (33.5s in real Chromium) |
| Playwright Audit E2E | `npm run test:e2e:audit` | **19 / 20 PASS** (`A19` proves `default_locale: "en"`, zero `[data-formundo-ui="true"]` nodes on form-less page with 200ms DOM churn, and complete 3-step onboarding persistence; only `A8` [Phase 6 real Google OAuth Client ID] remains failing) |

---

## 3. What Was Not Tested
- **5-person unassisted usability study** (the Phase 8 human exit check: *"five people who never saw it can save, restore and fill without help"*) — requires real human testers outside this coding environment.
- **Screen reader live narration** (NVDA / VoiceOver / Orca) and RTL layout visual check for Urdu (`ur`) locale.
- **Live Firefox and Edge runtime execution** (Firefox MV3 build succeeded; Playwright E2E ran in Chromium only).
