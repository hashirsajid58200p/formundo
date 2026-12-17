# Phase 2 — Pending Review Queue (No Silent Profile Writes)

Branch: `phase-2-pending-review-queue`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 1 (`phase-1-data-model-migration`)

---

## 1. Goals

1. Stop passive capture from writing directly into the encrypted profile.
2. Route blur/change/submit learn candidates through `QUEUE_PENDING_REVIEW`.
3. Keep long free-text `bio` values draft-only (baseline **B2**).
4. Suppress learn/queue during restore & profile autofill (Phase 0 weak spot #1).
5. Keep cross-site autofill E2E green by accepting pending reviews in the test helper until Phase 5 UI lands.

**Explicit non-goals**

- Review popup UI (`dv-review-popup`) → **Phase 5** (baseline **B1** stays `test.fail`).
- Link normalization on accept/autofill → **Phase 3**.
- Multi-profile picker UX → **Phase 4**.

---

## 2. Changes

| Path | Change |
| :--- | :--- |
| `src/entrypoints/capture.content.ts` | `sendLearnItems` → `QUEUE_PENDING_REVIEW`; submit respects `suppressProfileLearn`; restore/autofill message handlers use `runSuppressedFillAsync` |
| `src/core/semanticClassifier.ts` | `bio` valid only for 2–200 chars, single-line |
| `src/core/db.ts` | Dedupe pending queue by `fieldKey` + value |
| `src/entrypoints/background.ts` | Comment: `LEARN_PROFILE_FIELDS` retained for Options/tooling only |
| `tests/e2e/extension.spec.ts` | `acceptAllPendingReviews()` before Site B autofill assertions |
| `tests/e2e/baseline.spec.ts` | **B2** unfail; **B1** fail reason → Phase 5 popup |
| `tests/unit/semanticClassifier.test.ts` | Bio length guard coverage |

---

## 3. Behavior

```
focusout / change / submit
  → buildLearnItem (classify + isValidProfileValue)
  → QUEUE_PENDING_REVIEW  (encrypted pendingReviews store)
  ✗ no longer LEARN_PROFILE_FIELDS from capture

RESTORE_* / AUTOFILL_PROFILE
  → runSuppressedFillAsync (suppressProfileLearn > 0)
  → no pending queue pollution
```

Accepted path (API ready, UI in Phase 5): `GET_PENDING_REVIEWS` → `ACCEPT_PENDING_REVIEW` / `DISMISS_PENDING_REVIEW`.

---

## 4. Baseline status after Phase 2

| ID | Status |
| :--- | :--- |
| B1 | Still `test.fail` — silent write fixed; popup missing until Phase 5 |
| B2 | **Expected pass** — long bio rejected by validator + never silent-written |
| B3–B8 | Unchanged `test.fail` |
| B9 | Pass |

---

## 5. Handoff

| Next | Work |
| :--- | :--- |
| Phase 3 | Normalize link values on accept + format on autofill (B3) |
| Phase 4 | Multi-profile UX over Phase 1 profile APIs (B4) |
| Phase 5 | In-page review popup over pending queue (finish B1) |
