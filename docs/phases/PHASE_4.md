# Phase 4 — Multi-Profile (People) Separation

Branch: `phase-4-multi-profile`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 3 (`phase-3-link-normalizer`)

---

## 1. Goals

1. Keep different people on a shared browser from merging into one profile (baseline **B4**).
2. Auto-match/create profiles from identity fields when learn batches are queued.
3. Surface a People switcher in Options (`data-testid="dv-profile-list-item"`).

---

## 2. Behavior

On `QUEUE_PENDING_REVIEW`:

1. Extract identity hints (`email`, `fullName` / first+last, `phone`).
2. `resolveProfileForLearnItems`:
   - Match existing profile by `anchorEmail` / `anchorName`
   - Else claim an empty default profile and set anchors + display name
   - Else create a new profile for the new person
3. Stamp `suggestedProfileId` on pending items; accept routes values into that profile.

Options → Profile shows a **People** list (switch / add / delete) above field sections.

---

## 3. Baseline status after Phase 4

| ID | Status |
| :--- | :--- |
| B1 | `test.fail` at Phase 4 ship — finished in Phase 5 |
| B2–B4 | **Expected pass** |
| B5–B8 | Unchanged `test.fail` |
| B9 | Pass |

---

## 4. Handoff

| Next | Work |
| :--- | :--- |
| Phase 5 | Review popup UI over pending queue (finish B1) |
| Phase 7 | SPA / late DOM / combobox / pre-submit flush (B5–B8) |
