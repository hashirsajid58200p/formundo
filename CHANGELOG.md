# Changelog

All notable changes to FormUndo are documented in this file.

## Unreleased

### Phase 0 — Audit, Fixtures & Baseline
- Added full codebase architecture audit and baseline report in `docs/phases/PHASE_0.md`.
- Added offline E2E test fixtures simulating real job-platform behaviors:
  - `tests/e2e/fixtures/job-multistep.html` (Workday/Greenhouse/Lever/Ashby-style SPA multi-step form with `pushState`/hash routing, volatile session IDs, late-rendered fields, React `_valueTracker` inputs, rich-text cover letter editor, and custom ARIA combobox).
  - `tests/e2e/fixtures/job-failure-modes.html` (slow submit, HTTP 500 failed submit clearing form, reload-on-submit, and session-expiry redirect).
  - `tests/e2e/fixtures/link-variants.html` (messy link inputs and target fields expecting full URL, `in/handle` path, `@handle`, and `maxlength`-constrained formats across label variants).
  - `tests/e2e/fixtures/two-people.html` (two different people submitting on the same shared browser session).
- Added baseline E2E suite in `tests/e2e/baseline.spec.ts` verifying 8 known baseline gaps (`test.fail`) and 1 passing control case alongside all 6 existing E2E tests.
