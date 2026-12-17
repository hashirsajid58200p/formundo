# Phase 8 — Docs & Release Polish

Branch: `phase-8-docs-polish`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 7 (`phase-7-spa-capture`)

---

## 1. Goals

1. Fix legacy repo links (`Rock-Paper-Scissors` → `formundo`).
2. Refresh [README.md](../../README.md) for IndexedDB v3 + Phases 1–7 features.
3. Refresh [SECURITY.md](../../SECURITY.md) for pending reviews, multi-profile encryption, and backup import threat notes.

**Explicit non-goals**

- Publishing Chrome Web Store / AMO listings
- Bumping semver beyond `1.0.0`
- New product features

---

## 2. Changes

| Path | Change |
| :--- | :--- |
| `README.md` | Features list, architecture, structure, test counts, correct GitHub URLs |
| `SECURITY.md` | Vault v3 surfaces, backup import honesty, correct advisory URL |
| `CHANGELOG.md` | Phase 8 entry |
| `docs/phases/PHASE_8.md` | This note |

---

## 3. Baseline status

| ID | Status |
| :--- | :--- |
| B1–B9 | Expected pass (unchanged from Phase 7) |

---

## 4. Handoff

Phases 0–8 complete for the planned baseline track. Optional follow-ups: store listing assets, Firefox Playwright E2E, smarter canonical-URL query allowlists.
