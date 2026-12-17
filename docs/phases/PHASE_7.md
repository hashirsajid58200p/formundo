# Phase 7 — SPA / Late DOM / Combobox / Pre-Submit Flush

Branch: `phase-7-spa-capture`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 6 (`phase-6-backup-import`)

---

## 1. Goals

Finish baseline **B5–B8**:

| ID | Fix |
| :--- | :--- |
| **B5** | `MutationObserver` re-runs reload/autofill prompt after late-rendered fields mount |
| **B6** | Patch `history.pushState` / `replaceState` (+ `hashchange`) so SPA step transitions re-check drafts |
| **B7** | Track + restore ARIA `role="combobox"` dropdowns |
| **B8** | Flush pending drafts on submit / submit-button click (capture phase) before JS clears the form |

Also: ~2s **max-wait** save so continuous typing still snapshots without a 1.2s pause.

**Explicit non-goals**

- Smarter query-param allowlists beyond current strip-all (B9 still relies on stripping `session_id`)
- README / SECURITY docs → **Phase 8**

---

## 2. Changes

| Path | Change |
| :--- | :--- |
| `src/entrypoints/capture.content.ts` | MutationObserver; history push/replace patch; hashchange |
| `src/capture/formTracker.ts` | Pre-submit flush; max-wait; combobox option click capture |
| `src/core/sensitiveGuard.ts` | `isAriaCombobox` + trackable |
| `src/core/fingerprint.ts` | Collect / resolve combobox elements |
| `src/core/restoreEngine.ts` | Restore combobox via option click / label set |
| `tests/e2e/baseline.spec.ts` | Unfail B5–B8 |
| `tests/unit/formTracker.test.ts` | Submit flush, max-wait, combobox coverage |

---

## 3. Baseline status after Phase 7

| ID | Status |
| :--- | :--- |
| B1–B9 | **Expected pass** |

---

## 4. Handoff

| Next | Work |
| :--- | :--- |
| Phase 8 | README / SECURITY docs drift + release polish (done on `phase-8-docs-polish`) |
