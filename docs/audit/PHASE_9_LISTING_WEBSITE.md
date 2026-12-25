# Phase 9: Listing & Website Report

**Branch:** `phase-9-listing-website` (branched from `phase-8-onboarding-polish`)  
**Date:** 2026-12-25  
**Goal:** Real updated screenshots, pain-first copy (`"That long answer is still here."`), updated Privacy Policy, dedicated Permissions & Support pages, SEO basics, Store Listing kit, Google OAuth consent & branding checklist, and honest review policy — ready for owner approval (nothing published).

---

## 1. Changes Implemented

### 1.1 Real Updated High-DPI Screenshots (`website/public/images/`)
- Captured 6 fresh 2x high-DPI Chromium screenshots of the Phase 8 extension with worldwide neutral data:
  - `options-drafts.png` (word diff + 14-day site-rule expiry)
  - `options-profile.png` (multi-person + LinkedIn/GitHub/Portfolio/Instagram links)
  - `options-mydata.png` (`"What is saved about me"` ledger)
  - `options-security.png` (clean Google Drive `drive.appdata` card, Advanced Dropbox/WebDAV collapsed, honest local auto-key disclosure)
  - `options-settings.png` (3-day default retention + per-site overrides)
  - `popup-overview.png`
- Bundled the approved Phase 3 quiet-UI screenshots under `website/public/images/quiet/` (`02-focused-field-icon.png`, `03-inline-reload-bar.png`, `04-post-submit-save-sheet.png`).

### 1.2 Website Copy, Required Public Pages & SEO (`website/src/`)
- **Homepage (`website/src/pages/index.astro`):**
  - Updated hero headline to start from the pain: **"That long answer is still here."**
  - Updated title/meta description/subtitle with natural keywords (`form saver`, `form recovery`, `autofill`) and updated the Vault preview + Proof gallery to showcase `"What's saved"` and the quiet UI.
- **Privacy Policy (`website/src/pages/privacy.astro`):**
  - Removed outdated `tabs` reference; aligned with `activeTab`, honest `storage.local` auto-key disclosure, 3-day default temporary drafts, permanent profile links, optional `drive.appdata` E2EE sync, and one-time Recovery Key.
- **Permissions Page (`website/src/pages/permissions.astro`):**
  - Plain-English explanation of every required and optional manifest permission plus an explicit list of what FormUndo refuses to request (`tabs`, `history`, `bookmarks`, `cookies`, `downloads`, blanket `https://*/*`).
- **Support Page (`website/src/pages/support.astro`):**
  - Quick troubleshooting (`Alt+Shift+R`, why sensitive fields are skipped, forgotten passphrase / Recovery Key, `What's saved`), honest 30-site compatibility summary linking to `docs/COMPATIBILITY.md`, GitHub bug report link, and honest zero-reward review note.
- **SEO & Navigation (`website/src/layouts/BaseLayout.astro`, `website/public/sitemap.xml`):**
  - Updated header/footer links to include `/permissions` and `/support`, updated `SoftwareApplication` JSON-LD `name` to `FormUndo: Form Saver, Autofill & Form Recovery`, and updated `sitemap.xml` with all 5 routes.

### 1.3 Store Listing Kit & Google OAuth Verification Checklist (`docs/store/`)
- Created `docs/store/LISTING.md` with exact store title, 113-char summary, natural full description, 6 curated screenshots, reviewer permission justifications, and honest review policy.
- Created `docs/store/GOOGLE_OAUTH_BRANDING_CHECKLIST.md` detailing exact Google Cloud Console Branding Verification steps for `drive.appdata` (non-sensitive scope — no CASA audit required).

---

## 2. Verification Evidence

| Check | Command | Result |
|---|---|---|
| Astro typecheck | `cd website && npm run check` | PASS (`0` errors, `0` warnings) |
| Astro static build | `cd website && npm run build` | PASS (all 5 routes built cleanly: `/`, `/download`, `/permissions`, `/privacy`, `/support`) |
| Live Chromium visual & asset check | Playwright against `http://127.0.0.1:4322` | PASS (`0` broken images after full scroll, `0` HTTP 4xx/5xx errors); visually verified `/`, `/permissions`, `/support`, and updated extension screenshots via `read_file` |

---

## 3. What Was Not Tested / Owner Action Required
- **Live domain deployment & Google Search Console verification** (`https://formundo.app`) — held per owner instruction ("don't publish anything just make it ready").
- **Google OAuth Consent Screen & Branding Verification submission** — requires owner's Google Cloud Console account once domain is live.
- **Phase 10 release packaging & store submission** — held until owner finishes fixing the issues they found and approves publishing.
