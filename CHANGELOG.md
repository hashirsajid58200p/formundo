# Changelog

All notable changes to FormUndo are documented in this file.

## Unreleased

### Phase 8 — Docs & Release Polish
- README/SECURITY: replace legacy `Rock-Paper-Scissors` links with `formundo`.
- Document IndexedDB v3, review-before-save profile, multi-person profiles, backup import, SPA/late-DOM capture.
- Align test counts (61 unit / 15 E2E) and project structure with the current tree.

### Phase 7 — SPA / Late DOM Capture
- MutationObserver re-checks reload/autofill prompts when late fields mount (B5).
- `history.pushState` / `replaceState` + `hashchange` trigger draft recovery (B6).
- ARIA `role="combobox"` tracked, snapshotted, and restored (B7).
- Pre-submit flush on submit / submit-button click; ~2s max-wait save while typing (B8).
- Baseline **B5–B8** expected to pass.

### Phase 6 — Backup Import
- Options Security: Import JSON backup (file picker) beside Export; confirm replaces vault data.
- `IMPORT_BACKUP` parses `formatVersion` 2 or 3; v2 flat profiles become a default person profile.
- Passphrase exports now include `verifier` so imported passphrase vaults can unlock.
- No `downloads` permission — local blob save + file input only.
- Fix: serialize learn queues so submit review popup waits for in-flight blur/change queues (last-field race).

### Phase 5 — Review Popup
- In-page `dv-review-popup` lists pending learn candidates after form submit.
- Save to Profile → `ACCEPT_PENDING_REVIEW`; Discard → `DISMISS_PENDING_REVIEW`; close hides without dismissing.
- Submit always fetches pending (blur may have already queued; submit can queue 0).
- Baseline **B1** expected to pass; cross-site E2E confirms via the popup.

### Phase 4 — Multi-Profile People
- Learn queue resolves/creates person profiles from email/name identity anchors.
- Options Profile tab lists people (`dv-profile-list-item`) with switch / add / delete.
- Pending accept writes into each item’s `suggestedProfileId`.
- Baseline **B4** expected to pass.

### Phase 3 — Link Normalization
- Profile upserts/accepts run `normalizeProfileValue` (canonical links, email, phone).
- Autofill formats links per target field via `formatLinkForTarget` (URL / path / @handle / maxlength).
- Classifier: `Linked_In` brand-token collapse + placeholder-host boosts for GitHub/LinkedIn/X.
- Baseline **B3** expected to pass.

### Phase 2 — Pending Review Queue
- Capture learn path now queues `pendingReviews` via `QUEUE_PENDING_REVIEW` instead of silently writing the profile.
- Long `bio` values (>200 chars) stay draft-only and are rejected by `isValidProfileValue`.
- Restore/autofill paths suppress profile learning so synthetic events cannot enqueue reviews.
- Pending queue dedupes identical fieldKey+value candidates.
- E2E profile autofill test accepts pending reviews via the service-worker API until Phase 5 UI lands.
- Baseline **B2** expected to pass; **B1** remains blocked on review popup (Phase 5).

### Phase 1 — Data Model Migration
- Bumped IndexedDB schema to v3 with resumable migration and encrypted legacy safety copy (`docs/data-model.md`).
- Added multi-profile stores (`profiles`, `profileEntries`) while keeping silent learn APIs on the active profile for compatibility.
- Added encrypted `pendingReviews` queue APIs for Phase 2/5 review-before-save (not wired into capture yet).
- Added pure `src/core/normalizer.ts` for link/email/phone normalization (wired in Phase 3).
- Extended background message protocol + export backup `formatVersion: 3`.
- Added unit coverage in `tests/unit/migration.test.ts` and `tests/unit/normalizer.test.ts`.

### Phase 0 — Audit, Fixtures & Baseline
- Added full codebase architecture audit and baseline report in `docs/phases/PHASE_0.md`.
- Added offline E2E test fixtures simulating real job-platform behaviors:
  - `tests/e2e/fixtures/job-multistep.html` (Workday/Greenhouse/Lever/Ashby-style SPA multi-step form with `pushState`/hash routing, volatile session IDs, late-rendered fields, React `_valueTracker` inputs, rich-text cover letter editor, and custom ARIA combobox).
  - `tests/e2e/fixtures/job-failure-modes.html` (slow submit, HTTP 500 failed submit clearing form, reload-on-submit, and session-expiry redirect).
  - `tests/e2e/fixtures/link-variants.html` (messy link inputs and target fields expecting full URL, `in/handle` path, `@handle`, and `maxlength`-constrained formats across label variants).
  - `tests/e2e/fixtures/two-people.html` (two different people submitting on the same shared browser session).
- Added baseline E2E suite in `tests/e2e/baseline.spec.ts` verifying 8 known baseline gaps (`test.fail`) and 1 passing control case alongside all 6 existing E2E tests.
