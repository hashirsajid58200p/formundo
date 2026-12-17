# Phase 5 — In-Page Review Popup

Branch: `phase-5-review-popup`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 4 (`phase-4-multi-profile`)

---

## 1. Goals

1. Surface pending learn candidates in an in-page popup (`data-testid="dv-review-popup"`).
2. Finish baseline **B1**: submit must not silently write Profile **and** must show the review UI.
3. Wire Accept → `ACCEPT_PENDING_REVIEW`, Discard → `DISMISS_PENDING_REVIEW`.

**Explicit non-goals**

- SPA / late-DOM / combobox / pre-submit flush → **Phase 7** (B5–B8).
- Options pending-queue management UI (dismiss/close without Discard leaves items pending for later).

---

## 2. Changes

| Path | Change |
| :--- | :--- |
| `src/ui/TimeMachineOverlay.tsx` | `showReviewPopup` / `dismissReviewPopup`; Accept & Discard actions |
| `src/entrypoints/capture.content.ts` | After form submit, `GET_PENDING_REVIEWS` → show popup (even when blur already queued) |
| `tests/e2e/baseline.spec.ts` | **B1** unfail |
| `tests/e2e/extension.spec.ts` | Confirm learn via popup instead of SW helper |

---

## 3. Behavior

```
focusout/change → QUEUE_PENDING_REVIEW (quiet)
submit → QUEUE_PENDING_REVIEW (any new) → GET_PENDING_REVIEWS
  → if pending.length > 0 → dv-review-popup
Save to Profile → ACCEPT_PENDING_REVIEW(ids)
Discard → DISMISS_PENDING_REVIEW(ids)
Close (X) → hide only (leave pending)
```

Blur stays silent so typing does not spam the UI; submit is the review gate (covers the “blur already queued → submit queues 0” case).

---

## 4. Baseline status after Phase 5

| ID | Status |
| :--- | :--- |
| B1–B4 | **Expected pass** |
| B5–B8 | Unchanged `test.fail` |
| B9 | Pass |

---

## 5. Handoff

| Next | Work |
| :--- | :--- |
| Phase 6 | (if planned) polish / Options pending UI |
| Phase 7 | SPA / late DOM / combobox / pre-submit flush (B5–B8) |
