# Smart Capture — Phase A & Phase B Baseline Report

**Branch:** `smart-capture-phase-a-b` (branched from `fix-everyday-ux-and-website` at `0f25271`)  
**Date:** 26 December 2026  
**Rule Compliance:** Zero production rules in `src/` were modified or tuned during Phase B.

---

## Phase A Verification (Security & Data Loss)

Verified in real Chromium via `npx playwright test tests/e2e/audit-baseline.spec.ts -g "A1 |A1b |A2 |A3 |A10 |A11 "`:

| Check | Result | Evidence |
|---|---|---|
| `A1` Hostile page (closed Shadow DOM, untrusted clicks, hidden fields) | **PASS** (1.6s) | Hostile page gets nothing; shadow root inaccessible; synthetic clicks ignored |
| `A1b` Mixed page real Fill click vs hidden honeypot fields | **PASS** (1.1s) | Hidden honeypot fields remain empty on trusted user Fill |
| `A2` Normal navigating submit keeps pending items | **PASS** (1.9s) | Pending items survive navigation to next page and toolbar popup |
| `A3` Button-only submit without `submit` event | **PASS** (1.1s) | Prompts to save profile fields cleanly |
| `A10` README / manifest / PRIVACY consistency | **PASS** (2ms) | No contradictory zero-network / no-sync claims |
| `A11` Minimal permissions & no `tabs` permission | **PASS** (3ms) | Verified in built manifest |

---

## Phase B Corpus Inventory (`npm run test:corpus:integrity` — 6/6 PASS)

| Metric | Dev Split (75%) | Untouched Holdout (25%) | Total | Target |
|---|---:|---:|---:|---:|
| Test pages | 42 (75.0%) | 14 (25.0%) | **56** | >= 40 |
| Labelled fields | 170 (73.9%) | 60 (26.1%) | **230** | >= 200 |
| Categories covered | 10 / 10 | 10 / 10 | **10 / 10** | 10 / 10 |
| Pakistan forms (`Father Name`, `Mother's Name`, `CNIC`, `DD/MM/YYYY`) | Included | Included | Included | Required |
| Gate 5 16-key catalog coverage | 16 / 16 | Stratified | **16 / 16** | 16 / 16 |

**Holdout integrity rule:** `tests/corpus/holdoutCorpus.ts` is sealed and must **never** be inspected or used for tuning during Phases C and D.

---

## Phase B Failing Baseline (Current Unmodified `src/` Rules)

Evaluated in Vitest (`happy-dom`) without touching any file in `src/`:

### Dev Split (`npm run test:corpus` — 7 / 7 exit gates FAILING)

| Metric | Current Baseline | Phase C/D Exit Target |
|---|---:|---:|
| Draft exact match | 39 / 170 (`131` FP, `0` FN) | `0` FP, `0` FN |
| AI chat draft writes | **9** | **0** |
| Search draft writes | **4** | **0** |
| OTP draft writes | **4** | **0** |
| National ID / CNIC draft writes | **4** | **0** |
| Social composer / webmail / code editor draft writes | **17** | **0** |
| Saved profile precision | **67.9%** (`53 / 78`) | **>= 98.0%** |
| Catalog recall | **85.5%** (`53 / 62`) | **>= 85.0%** |
| Family (`fatherName` / `motherName`) exact matches | **0 / 6** (all mapped to `parentName`) | **6 / 6** |
| Non-user owner leaks (`company`, `recruiter`, `guardian`, `spouse`) | **6** | **0** |
| Automatic custom profile field leaks (`custom:*`) | **3** | **0** |
| Gate 6 value / ambiguous date leaks (`03/04/2001`, bad domains, digits-only name) | **7** | **0** |

### Untouched 25% Holdout Split (`npm run test:corpus:holdout` — aggregate only)

| Metric | Current Baseline | Phase C/D Exit Target |
|---|---:|---:|
| Draft exact match | 14 / 60 (`46` FP, `0` FN) | `0` FP, `0` FN |
| Zero-write violations | `aiChat: 2, search: 2, otp: 1, nationalId: 1, socialComposer: 6` | All `0` |
| Saved profile precision | **71.0%** (`22 / 31`) | **>= 98.0%** |
| Catalog recall | **84.6%** (`22 / 26`) | **>= 85.0%** |
| Non-user owner leaks / custom field leaks | `3` / `1` | `0` / `0` |

---

## What Was Not Tested in Phase B
- The 56 corpus pages were evaluated in Vitest (`happy-dom`) against `src/core/` modules, not loaded as 56 separate live websites in real Chrome, Edge, or Firefox (real-browser testing across 30 live sites including 5 AI chats and 5 OTP flows is scheduled for **Phase F**).
- Interactive Enter-to-clear send-button detection (Gate 2 dynamic behavior) is deferred to **Phase C** with real DOM event + Playwright tests.
