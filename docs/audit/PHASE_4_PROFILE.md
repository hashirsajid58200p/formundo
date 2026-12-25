# Phase 4: Profile & Suggestions Report

**Branch:** `phase-4-profile-suggestions` (branched from `phase-3-quiet-ui`)  
**Date:** 2026-12-25  
**Goal:** Suggestions enabled by default and anchored to even a single field, full link/social coverage (LinkedIn, GitHub, portfolio, Instagram, Facebook, X, email, phone, custom links), automatic link normalization & target-format adaptation, per-item tick-to-save across all review UIs, multi-person profile management (rename, delete, merge, delete everything), and a labelled 100-real-field-name classification benchmark with `< 2%` wrong matches.

---

## 1. Changes Implemented

### 1.1 Link & Social Coverage + Normalization (`src/core/normalizer.ts`, `src/core/semanticClassifier.ts`, `src/core/restoreEngine.ts`)
- Added first-class **`instagram`** and **`facebook`** canonical profile fields alongside `linkedin`, `github`, `website` (Portfolio), `twitter` (X), `email`, `phone`, and custom links (`custom:*`).
- Expanded URL/handle normalization in `src/core/normalizer.ts`:
  - Strips tracking query params (`igshid`, `igsh`, `mibextid`, `utm_*`, `fbclid`, `s`, `t`, `ref`, etc.) and converts handles or bare paths into canonical HTTPS URLs.
  - Adapts saved values to what each target field asks for (`full_url`, `path`, `handle`, `@handle` for Twitter/X and Instagram placeholders containing `@`, and `maxlength` truncation when needed).
- Wired target-format adaptation directly into `resolveProfileSuggestionsForElement()` so focused single-field suggestions adapt URLs/usernames identically to form-level autofill.
- Hardened negative-token guards after running the 100-field benchmark:
  - Prevented `"Mail Address"` (`mail_address`) from misclassifying as `addressLine1` instead of `email`.
  - Prevented `"Company LinkedIn"` (`company_linkedin`) from misclassifying as `company` instead of returning `null`.
  - Prevented social/link handles from leaking into generic `username` or `website` rules.

### 1.2 Selective Save ("Save only what the user ticks") (`src/ui/TimeMachineOverlay.tsx`, `src/entrypoints/popup/PopupApp.tsx`, `src/entrypoints/options/OptionsApp.tsx`)
- Added per-item checkboxes (default checked) to all three pending-review surfaces:
  1. In-page post-submit save sheet (`TimeMachineOverlay.tsx`).
  2. Toolbar popup pending-review section (`PopupApp.tsx`).
  3. Options → Profile pending-review section (`OptionsApp.tsx`).
- Clicking **Save selected** accepts only checked items and explicitly dismisses unchecked ones so unselected items never silently enter the Profile or linger forever.

### 1.3 Multi-Person Profile Editing, Merging & Delete Everything (`src/core/db.ts`, `src/core/messages.ts`, `src/entrypoints/background.ts`, `src/entrypoints/options/OptionsApp.tsx`)
- Added `VaultDatabase.mergeProfiles(sourceProfileId, targetProfileId, key)` to deduplicate and merge all encrypted profile fields from a source person into a target person, preserve anchors, switch active profile to target, and remove the merged source profile.
- Added `VaultDatabase.deleteEverything()` to wipe all drafts (`snapshots`), all people (`profiles`), all profile fields (`profileEntries` + legacy store if present), and all pending reviews (`pendingReviews`), leaving one fresh empty `Personal` profile.
- Wired `MERGE_PROFILES` and `DELETE_EVERYTHING` messages in `src/core/messages.ts` and `src/entrypoints/background.ts` (including marking both as cloud-mutating actions).
- Added Options → Profile UI controls:
  - Inline **Rename** for any person profile.
  - **Merge profiles** selector + action (`dv-merge-profiles-form`) when 2+ profiles exist.
  - 2-step **Delete everything** confirmation (`dv-delete-everything-btn` / `dv-delete-everything-confirm`).
  - Automatic `normalizeProfileValue()` when adding fields manually.

---

## 2. 100-Field Classification Benchmark (`tests/unit/fieldBenchmark100.test.ts`)

100 real-world field names drawn from Greenhouse, Lever, Workday, Ashby, Typeform, Indeed, SaaS signups, social/creator forms, and tricky non-profile distractors:

| Group | Count | Correct | Wrong | Missed |
|---|---:|---:|---:|---:|
| LinkedIn | 10 | 10 | 0 | 0 |
| GitHub | 10 | 10 | 0 | 0 |
| Portfolio / Website | 10 | 10 | 0 | 0 |
| Instagram | 8 | 8 | 0 | 0 |
| Facebook | 7 | 7 | 0 | 0 |
| X / Twitter | 7 | 7 | 0 | 0 |
| Email | 8 | 8 | 0 | 0 |
| Phone | 8 | 8 | 0 | 0 |
| Identity & Work (Name, Company, Title, Address, University) | 10 | 10 | 0 | 0 |
| Custom Links (`Dribbble Profile`, `Discord Handle`) | 2 | 2 | 0 | 0 |
| Negative / Non-Profile Distractors (Password, OTP, Card, Search, Promo/Order/Tracking, Cover Letter, Company Website/LinkedIn, Emergency Phone, Referral Name, etc.) | 20 | 20 | 0 | 0 |
| **Total** | **100** | **100** | **0 (0.0%)** | **0** |

**Initial benchmark run caught 2 real classifier bugs (`wrong=2 / 2.0%`):**
1. `#59 Mail Address` (`name="mail_address"`, `label="Mail Address"`) matched `addressLine1` instead of `email`.
2. `#97 Company LinkedIn` (`name="company_linkedin"`, `label="Company LinkedIn"`) matched `company` instead of `null`.

Both were fixed in `src/core/semanticClassifier.ts`, bringing the benchmark to **`correct=100`, `wrong=0 (0.0%)`, `missed=0`** (exit threshold: `< 2%` wrong matches).

---

## 3. Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Unit tests + 100-field benchmark | `npm test` | **73 / 73 PASS** (`13` test files; `[FIELD_BENCHMARK_100] total=100 correct=100 wrong=0 (0.0%) missed=0`) |
| Chrome MV3 build | `npm run build` | PASS (`.output/chrome-mv3`) |
| Firefox MV3 build | `npm run build:firefox` | PASS (`.output/firefox-mv3`) |
| Playwright Core E2E | `npm run test:e2e:core` | **16 / 16 PASS** (real Chromium) |
| Playwright Audit E2E | `npm run test:e2e:audit` | **15 / 17 PASS** (`A1`–`A7`, `A10`–`A16` PASS; only `A8` [Phase 6] and `A9` [Phase 5] remain failing) |

New tests added in Phase 4:
- `tests/unit/fieldBenchmark100.test.ts` — 100 labelled real field names benchmark.
- `tests/unit/normalizer.test.ts` — Instagram & Facebook URL/handle normalization + `@handle` formatting.
- `tests/unit/db.test.ts` — `mergeProfiles` deduplication + `deleteEverything` full wipe.
- `tests/e2e/audit-baseline.spec.ts` (`A16`) — real Chromium test for unticking an item in the post-submit save sheet (saves only ticked item), adding a second person with an Instagram link, merging profiles in Options, and wiping everything via 2-step Delete everything.

---

## 4. What Was Not Tested
- **Real external websites:** The 100-field benchmark runs against synthetic DOM mirrors in `happy-dom`, not live ATS/social sites (live 30-site verification is scheduled for Phase 7).
- **Firefox / Edge runtime:** `npm run build:firefox` succeeded, but Playwright E2E tests ran in Chromium only (not live Firefox or Edge).
- **Non-English field labels:** All 100 benchmark field names are English (internationalization/translations are scheduled for Phase 8).
- **Cloud sync interaction after `MERGE_PROFILES` / `DELETE_EVERYTHING`:** Both are registered in `CLOUD_MUTATING_TYPES`, but two-device deletion/merge conflict resolution over Google Drive is scheduled for Phase 6.
