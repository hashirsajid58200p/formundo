# Phase 5: Temporary Drafts Report

**Branch:** `phase-5-temporary-drafts` (branched from `phase-4-profile-suggestions`)  
**Date:** 2026-12-25  
**Goal:** Retention presets (`1`, `2`, `3`, `7`, `30` days, default `3`) plus custom value and per-site overrides; visible expiry per draft; automatic expiry deletion; sensible size limits; clock-based proof that drafts expire on schedule while Profile entries never expire.

---

## 1. Changes Implemented

### 1.1 Retention Policy & Expiry Helpers (`src/core/retention.ts`, `src/core/types.ts`, `src/core/storage.ts`, `src/core/backup.ts`)
- Created `src/core/retention.ts` with pure, clock-testable retention helpers:
  - Presets: `RETENTION_PRESET_DAYS = [1, 2, 3, 7, 30]`, `DEFAULT_RETENTION_DAYS = 3`, custom range `1..365` days.
  - `resolveRetentionDaysForOrigin()` resolves exact hostname overrides first, then longest matching parent domain (e.g. `sub.longform.example.org` inherits `longform.example.org`), falling back to global `retentionDays`.
  - `computeDraftExpiresAt()`, `isDraftExpired()`, `hasSiteRetentionOverride()`, and `formatExpiryCountdown()`.
- Updated `VaultConfig` defaults in `src/core/storage.ts`:
  - `retentionDays: 3` (down from `30`).
  - `siteRetentionDays: {}` (sanitized & clamped `1..365` on read/write).
  - Sensible draft size caps: `maxSnapshotChars: 100_000` (per field), `maxSnapshotsPerField: 40`, `maxTotalSnapshots: 5_000`, `maxDraftStorageBytes: 20 * 1024 * 1024` (20 MB).
- Preserved `siteRetentionDays` in encrypted backup export/import (`src/core/backup.ts`, `src/entrypoints/background.ts`).

### 1.2 Automatic Expiry & Size Caps (`src/core/db.ts`, `src/entrypoints/background.ts`)
- `VaultDatabase.saveSnapshot()` now enforces `maxSnapshotChars` (safely truncating oversized values and `htmlValue` before hashing/encrypting so single giant pastes cannot bloat IndexedDB).
- `VaultDatabase.pruneRetention()` now:
  - Evaluates expiry per record using `isDraftExpired(rec.createdAt, rec.origin, config, now)` so per-site overrides apply cleanly.
  - Enforces `maxTotalSnapshots` and `maxDraftStorageBytes` (dropping oldest drafts first while keeping the newest draft).
  - **Only operates on `STORE_SNAPSHOTS`** — `STORE_PROFILES`, `STORE_PROFILE_ENTRIES`, and `STORE_PENDING` are never expired or pruned.
- Wired automatic pruning in `src/entrypoints/background.ts`:
  - Hourly `RETENTION_ALARM` (reduced from 6h to 60m) + `browser.runtime.onStartup` prune.
  - Throttled auto-prune before `GET_PAGE_DRAFTS`, `LIST_SESSIONS`, `SEARCH_SNAPSHOTS`, and after `SAVE_SNAPSHOT` so expired drafts vanish immediately even after the browser has been closed for days.
  - Immediate forced prune when `retentionDays`, `siteRetentionDays`, or size limits change via `UPDATE_CONFIG`.

### 1.3 Options UI (`src/entrypoints/options/OptionsApp.tsx`)
- **Settings → Capture & retention:**
  - `Keep drafts for` selector now offers `1 day`, `2 days`, `3 days (default)`, `7 days`, `30 days`, and `Custom…` (revealing numeric `1..365` input + Save).
  - Added **Per-site draft retention** editor (`dv-site-retention-section`) to set/remove domain-specific retention overrides.
  - Displays active draft size limits and clarifies that Profile entries never expire.
- **Drafts explorer:**
  - Every draft session card shows its live expiry countdown (`dv-draft-expiry`, e.g., `Expires in 3 days` or `Expires in 14 days`).
  - The detail panel header shows both the countdown, exact expiry date, and `(site rule)` when a per-site override is active.

---

## 2. Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Unit tests (incl. clock-based retention) | `npm test` | **78 / 78 PASS** (14 files; 5/5 new clock-based tests in `tests/unit/retention.test.ts`) |
| Chrome MV3 build | `npm run build` | PASS (`.output/chrome-mv3`) |
| Firefox MV3 build | `npm run build:firefox` | PASS (`.output/firefox-mv3`) |
| Playwright Core E2E | `npm run test:e2e:core` | **16 / 16 PASS** (real Chromium) |
| Playwright Audit E2E | `npm run test:e2e:audit` | **17 / 18 PASS** (`A9` & `A17` PASS; only `A8` [Phase 6] remains failing) |

Clock-based proofs in `tests/unit/retention.test.ts` (using `vi.useFakeTimers({ toFake: ['Date'] })`):
1. Default 3-day draft survives at `T + 3d - 1m` and is deleted at `T + 3d + 1s`.
2. Advancing clock by **10 years (`+3,650 days`)** and running `pruneRetention()` leaves Profile entries 100% intact.
3. Per-site overrides (`quick.example.com: 1d`, `longform.example.org: 14d` with subdomain `sub.longform.example.org`) expire independently at `+1d`, `+3d` (default), and `+14d`.
4. Oversized field (`25,000` chars under `10,000` cap) truncates safely; tight `maxDraftStorageBytes` drops oldest drafts while keeping newest draft and leaving Profile untouched.

---

## 3. What Was Not Tested
- Real browser multi-day wall-clock sleep / OS suspend wakeups (background alarm scheduling relies on `browser.alarms`; expiry math and pruning are proven via fake-clock tests and read-path auto-pruning).
- Live Firefox and Edge runtime execution (Firefox MV3 build passed; Playwright E2E ran in Chromium only).
- Cloud sync retention convergence across two devices with different per-site overrides (Phase 6).
