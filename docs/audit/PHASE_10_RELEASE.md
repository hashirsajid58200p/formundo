# Phase 10: Release Preparation Report (Local Only — Not Published)

**Branch:** `phase-10-release` (branched from `phase-9-listing-website`)  
**Date:** 2026-12-25  
**Goal:** Version alignment (`1.0.0`), `CHANGELOG.md`, automated store-ready release zips for Chrome, Edge, Firefox, and Firefox AMO source archive with checksums, beta-first submission runbook, and weekly monitoring plan — strictly prepared locally without merging, pushing, or submitting to any store.

---

## 1. Changes Implemented

- **`CHANGELOG.md`:** Full `v1.0.0` changelog summarizing all security, capture, quiet UI, profile/link, retention, E2EE cloud sync, onboarding, i18n, and website milestones.
- **`BUILD_FIREFOX_REVIEWER.md`:** Exact Node/npm reproducible build instructions bundled inside the Firefox AMO source archive (`npm ci && npm run build:firefox`).
- **`scripts/package-release.mjs` + `npm run release:pack`:**
  - Builds Chrome/Edge store zips with `STRIP_MANIFEST_KEY=1` and asserts the resulting manifest has **no `"key"`**, has `"default_locale": "en"`, includes `"activeTab"`, and does **not** include `"tabs"`.
  - Builds Firefox MV3 zip and asserts `browser_specific_settings.gecko.id` and `data_collection_permissions.required = ["none"]`.
  - Packages a clean reproducible `formundo-1.0.0-firefox-source.zip` (excluding `node_modules/`, `.output/`, `.git/`, `release/`, `website/`).
  - Generates `release/v1.0.0/SHA256SUMS.txt` and restores the dev `.output/chrome-mv3` build (with fixed dev ID `ebnmlfhnibdcnghildoilmkaaaiaemca`) afterwards.
- **`docs/RELEASE_CHECKLIST.md`:** Pre-release gates, small beta rollout plan, Chrome/Edge/Firefox submission steps, and weekly review/site triage playbook.
- **`.gitignore`:** Added `release/` so built binary archives stay local and out of git history.

---

## 2. Verification Evidence

| Check | Command | Result |
|---|---|---|
| Release packaging & manifest checks | `npm run release:pack` | PASS — generated and verified all 4 zips + `SHA256SUMS.txt` in `release/v1.0.0/` |
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Unit tests | `npm test` | **83 / 83 PASS** (15 files) |
| Website build | `cd website && npm run check && npm run build` | PASS (all 5 routes) |

Generated local release artifacts (`release/v1.0.0/`):
- `formundo-1.0.0-chrome.zip` (`1,157.2 KB`)
- `formundo-1.0.0-edge.zip` (`1,157.2 KB`)
- `formundo-1.0.0-firefox.zip` (`1,157.3 KB`)
- `formundo-1.0.0-firefox-source.zip` (`1,147.2 KB`)
- `SHA256SUMS.txt`

---

## 3. Not Done / Blocked Before Public Submission (Per Owner Rules)
- **Nothing merged, pushed, or submitted to any store.**
- **Owner-found issues:** Ready to fix as soon as owner lists them.
- **Google Cloud OAuth Client IDs (`A8`):** Re-run `npm run release:pack` after setting real `VITE_GOOGLE_CHROME_CLIENT_ID` & `VITE_GOOGLE_WEB_CLIENT_ID` in `.env.local` and testing live Google Drive restore on Chrome, Edge, and Firefox.
- **5-person unassisted usability test & small beta:** Human rollout steps documented in `docs/RELEASE_CHECKLIST.md`.
