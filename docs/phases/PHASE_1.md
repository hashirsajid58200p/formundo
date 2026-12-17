# Phase 1 — Data Model Migration

Branch: `phase-1-data-model-migration`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 0 (`phase-0-audit-baseline`)

---

## 1. Goals

Deliver the storage and type foundation required by Phases 2–5 without changing user-visible learn/autofill behavior yet:

1. Document the v3 model in `docs/data-model.md`.
2. Bump IndexedDB to **schema version 3** with resumable migration + encrypted safety copy.
3. Add typed **profiles**, **profileEntries**, and **pendingReviews** storage APIs.
4. Expose message variants for multi-profile + pending review (UI deferred).
5. Ship pure `src/core/normalizer.ts` (+ unit tests) for Phase 3 link formatting.

**Explicit non-goals for Phase 1**

- No review popup UI (Phase 5) and no switch of `LEARN_PROFILE_FIELDS` to pending-only (Phase 2).
- No multi-profile picker UX (Phase 4).
- No wiring of normalizer into learn/autofill (Phase 3).
- No changes that break `tests/e2e/extension.spec.ts` test #5 (silent cross-site profile learn).

---

## 2. Files Changed / Added

| Path | Change |
| :--- | :--- |
| `src/core/types.ts` | Profile / entry / pending / migration / backup v3 types |
| `src/core/db.ts` | IDB v3 stores, migration, profile + pending APIs |
| `src/core/messages.ts` | New background request/response variants |
| `src/core/normalizer.ts` | Pure link/email/phone normalizers |
| `src/entrypoints/background.ts` | Handlers + export `formatVersion: 3` |
| `tests/unit/normalizer.test.ts` | Normalizer coverage |
| `tests/unit/migration.test.ts` | v2→v3 migration, multi-profile, pending queue |
| `docs/data-model.md` | Canonical schema reference |
| `docs/phases/PHASE_1.md` | This report |
| `CHANGELOG.md` | Unreleased Phase 1 notes |

---

## 3. Migration Behavior

See `docs/data-model.md` §4. Summary:

- Upgrade transaction creates `profiles`, `profileEntries`, `pendingReviews`, `meta`, `migrationSafety`.
- Legacy encrypted `profile` rows are copied into `migrationSafety` (no decrypt).
- Async `ensureSchemaMigrated()` creates default **Personal** profile, remounts entries, clears legacy store, marks `complete`.
- Re-open resumes from last `SchemaMigrationStage` if interrupted.

---

## 4. Verification Checklist

Run locally on this branch:

```bash
npm run typecheck
npm test
npm run build
npm run build:firefox
npm run test:e2e
```

Expected:

- Typecheck clean
- Unit suite green (existing + `normalizer` + `migration`)
- Chrome + Firefox MV3 builds succeed
- E2E: existing 6 regression tests pass; baseline B1–B8 remain intentional `test.fail` gaps; B9 control still passes

---

## 5. Handoff to Later Phases

| Next phase | Uses Phase 1 for |
| :--- | :--- |
| Phase 2 | Route learn events into `QUEUE_PENDING_REVIEW` instead of silent `LEARN_PROFILE_FIELDS` |
| Phase 3 | Call `normalizeProfileValue` / `formatLinkForTarget` on accept + autofill |
| Phase 4 | Surface `LIST_PROFILES` / create / switch in Options + learn attribution |
| Phase 5 | Review popup UI over `GET_PENDING_REVIEWS` / accept / dismiss |
| Phase 6 | Import path consuming `formatVersion: 3` backups |
