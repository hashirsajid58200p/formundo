# Phase 7: Better Than the Rest Report

**Branch:** `phase-7-better-than-rest` (branched from `phase-6-google-sync`)  
**Date:** 2026-12-25  
**Goal:** Test 30 real websites (including LinkedIn, Indeed, Greenhouse, Lever, Workday, Google Forms, Typeform) with a public compatibility table including failures; upgrade draft search with version history and one-click copy; add a `"What is saved about me"` transparency screen. (Opt-in answer library held pending explicit owner approval.)

---

## 1. Changes Implemented

### 1.1 Draft Search with Version History & One-Click Copy (`src/entrypoints/options/OptionsApp.tsx`)
- Grouped search results by `(canonicalUrl, fieldKey)` so users see clean field-level cards with match count instead of duplicate flat rows.
- Added per-result **Copy** (`dv-search-copy`), **History** toggle (`dv-search-history-toggle`) that loads full encrypted version history (`GET_FIELD_HISTORY`) inline with version badges (`vN`), timestamps, word/char counts, pre-wipe tags, and per-version one-click **Copy** buttons, plus an **Open** button (`dv-search-open`) to jump straight to that field's timeline in Drafts.

### 1.2 "What is saved about me" Transparency Screen (`src/entrypoints/options/OptionsApp.tsx`)
- Added a dedicated **What's saved** rail section (`dv-nav-mydata` → `dv-what-is-saved`) displaying everything FormUndo stores in plain English:
  - **Where your data lives:** local encrypted IndexedDB mode (`Auto-key` vs `Passphrase lock`), Cloud Sync status (`Off · Local only` or connected E2EE provider), explicit zero-server / zero-analytics guarantee, and list of never-captured sensitive fields.
  - **Permanent profile (never expires):** all people profiles and every saved field/value across all profiles (not just the active one).
  - **Temporary drafts (auto-expire):** page count, snapshot count, storage bytes, default retention, and per-page expiry countdowns.
  - **Pending review & site rules:** waiting unapproved items, `Never on this site` blocked domains, paused domains, and per-site retention overrides.
  - **Actions:** one-click **Copy summary** (`dv-mydata-copy-summary`) and **Export backup**.

### 1.3 Public 30-Site Real-Browser Compatibility Table (`docs/COMPATIBILITY.md`, `scripts/compatibility-check.mjs`)
- Added reproducible real-Chromium Playwright verification script `scripts/compatibility-check.mjs` (never submits live forms; never bypasses login walls or CAPTCHAs).
- Tested **30 real websites** including Greenhouse (2 live job boards — both Pass), Lever (Palantir `/apply` — Pass), LinkedIn (public page — Pass), Workday (`HTTP 429` bot rate-limit), Indeed (`HTTP 403` anti-bot), Google Forms (sign-in wall), Typeform (`HTTP 404` on `/contact/`), plus Supabase, PostHog, Vercel, Stripe, Notion, Slack, PlanetScale, Clerk, Retool, HTTPBin, Figma, Zendesk, MongoDB, W3Schools, Intercom, Cloudflare, Sentry, Resend, Ashby, Jotform, Twilio.
- Published transparent results (including `1` Fail on Intercom, `4` Partials on Figma/Zendesk/MongoDB/W3Schools, `4` Auth/Bot-Gated, `2` Unreachable, `5` No Public Form, `14` full Pass) in [`docs/COMPATIBILITY.md`](../COMPATIBILITY.md).

---

## 2. Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Unit tests | `npm test` | **81 / 81 PASS** (14 files) |
| Chrome MV3 build | `npm run build` | PASS (`.output/chrome-mv3`) |
| Firefox MV3 build | `npm run build:firefox` | PASS (`.output/firefox-mv3`) |
| Playwright Core E2E | `npm run test:e2e:core` | **16 / 16 PASS** (real Chromium) |
| Playwright Audit E2E | `npm run test:e2e:audit` | **18 / 19 PASS** (`A18` PASS; only `A8` [Phase 6 Google OAuth Client ID] remains failing) |
| 30-site live compatibility run | `node scripts/compatibility-check.mjs` | Completed 30/30 real sites in Chromium; results published in `docs/COMPATIBILITY.md` |

---

## 3. What Was Not Tested
- Authenticated / CAPTCHA-gated portals (Workday, Indeed, logged-in LinkedIn Easy Apply, private Google Forms, and live `form.typeform.com/to/...` links) — not bypassed by design.
- Live Edge and Firefox runs of the 30-site compatibility matrix (Chromium only so far).
- Optional opt-in answer library for common job questions — held for explicit owner approval per Phase 7 plan.
