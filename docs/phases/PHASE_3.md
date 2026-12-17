# Phase 3 — Link Normalization & Target Formatting

Branch: `phase-3-link-normalizer`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 2 (`phase-2-pending-review-queue`)

---

## 1. Goals

1. Persist canonical link/email/phone values when profile entries are upserted/accepted.
2. Format stored links per destination field (full URL / `in/handle` / `@handle` / maxlength).
3. Fix classifier gaps for `Linked_In` tokenization and `Profile URL` + GitHub placeholder.
4. Clear baseline **B3**.

---

## 2. Changes

| Path | Change |
| :--- | :--- |
| `src/core/normalizer.ts` | Strip root trailing slash on websites; maxlength fallback chain in `formatLinkForTarget` |
| `src/core/semanticClassifier.ts` | Brand-token collapse (`Linked_In` → `linkedin`); richer link phrases; placeholder-host boosts |
| `src/core/db.ts` | `normalizeProfileValue` inside `upsertProfileValues` / `saveProfileField` |
| `src/core/restoreEngine.ts` | `formatLinkForTarget` when building autofill targets |
| `tests/e2e/baseline.spec.ts` | B3 accepts pending then asserts formats; `test.fail` removed |
| `tests/unit/*` | Classifier + normalizer coverage for B3 cases |

---

## 3. Behavior

```
messy input → QUEUE_PENDING_REVIEW (raw ok)
ACCEPT / upsertProfileValues → normalizeProfileValue (canonical URL / email / phone)
autofillFromProfile → formatLinkForTarget(hints from label/name/type/maxlength)
```

---

## 4. Baseline status after Phase 3

| ID | Status |
| :--- | :--- |
| B1 | `test.fail` — Phase 5 popup |
| B2 | Pass (Phase 2) |
| B3 | **Expected pass** |
| B4–B8 | Unchanged `test.fail` |
| B9 | Pass |

---

## 5. Handoff

| Next | Work |
| :--- | :--- |
| Phase 4 | Multi-profile UX (B4) |
| Phase 5 | Review popup UI (finish B1) |
| Phase 7 | SPA / late DOM / combobox / pre-submit flush (B5–B8) |
