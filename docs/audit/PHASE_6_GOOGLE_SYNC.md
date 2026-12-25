# Phase 6: Google Sync Report

**Branch:** `phase-6-google-sync` (branched from `phase-5-temporary-drafts`)  
**Date:** 2026-12-25  
**Goal:** Fixed extension ID, Chrome `identity.getAuthToken` + Edge/Firefox `launchWebAuthFlow` with silent renewal, ~1-minute auto-sync, deletion-safe two-device merge (tombstones), one-time Recovery Key for forgotten passphrases, reconnect prompt in the toolbar popup only, plain onboarding copy, and Dropbox/WebDAV moved under Advanced.

---

## 1. Changes Implemented

### 1.1 Fixed Extension ID & OAuth Client Wiring (`wxt.config.ts`, `src/core/cloudOAuth.ts`, `docs/GOOGLE_OAUTH_SETUP.md`)
- Added a deterministic Chromium public `key` in `wxt.config.ts` giving FormUndo a fixed Chrome/Edge Extension ID across reloads and reinstalls:
  - **Chrome / Edge Fixed ID:** `ebnmlfhnibdcnghildoilmkaaaiaemca`
  - **Redirect URI:** `https://ebnmlfhnibdcnghildoilmkaaaiaemca.chromiumapp.org/oauth2`
  - **Firefox Fixed Add-on ID:** `formundo@hashirsajid58200p.github.io`
  - Supports `STRIP_MANIFEST_KEY=1` for Chrome Web Store upload zips and `VITE_CHROME_MANIFEST_KEY` for substituting the CWS-assigned public key later.
- Added Chromium `manifest.oauth2` block (wired to `VITE_GOOGLE_CHROME_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` with non-sensitive scope `https://www.googleapis.com/auth/drive.appdata`).
- Split Google sign-in & silent token renewal cleanly in `src/core/cloudOAuth.ts`:
  - **Chrome:** uses `chrome.identity.getAuthToken({ interactive: true })` and silently refreshes expired tokens via `removeCachedAuthToken` + `getAuthToken({ interactive: false })`.
  - **Edge & Firefox:** detected via UA/API checks (`Edg/` or `Firefox/`); uses `browser.identity.launchWebAuthFlow` and attempts silent renewal (`interactive: false`, `prompt=none`) on token expiry.
- Upgraded `GoogleDriveAppDataAdapter` (`src/core/cloudProviders.ts`) to refresh expiring tokens proactively (60s before expiry) and retry once on HTTP `401`/`403` before raising `CloudAuthError`.
- Removed the user-facing `"Configure Google OAuth Client ID"` paste box from `CloudSyncCard.tsx` — normal users never paste a Client ID.
- Added step-by-step registration guide in `docs/GOOGLE_OAUTH_SETUP.md` pre-filled with the fixed IDs and redirect URIs.

### 1.2 Recovery Key for Forgotten Passphrases (`src/core/cloudCrypto.ts`, `src/core/cloudSyncTypes.ts`, `src/core/cloudSyncManager.ts`, `src/entrypoints/options/CloudSyncCard.tsx`)
- Added 128-bit random **Recovery Key** generation (`FU-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`), AES-256-GCM wrapping of the sync key stored inside `CloudVaultEnvelopeV1.recoveryWrappedKey` (optional field, 100% backwards-compatible with existing v1 envelopes), and unwrapping on restore.
- First cloud backup setup automatically generates a Recovery Key and presents a one-time **Copy / Download `.txt`** card (`dv-recovery-key-box`).
- Restoring an existing cloud backup accepts **either** the Sync Passphrase or the Recovery Key.
- Added `CLOUD_REGENERATE_RECOVERY_KEY` ("New recovery key") in Security settings.

### 1.3 Deletion-Safe Two-Device Merge (`src/core/cloudSyncTypes.ts`, `src/core/cloudCrypto.ts`, `src/core/cloudSyncManager.ts`, `src/entrypoints/background.ts`)
- Added encrypted timestamped **tombstones** (`CloudTombstones`) covering:
  - Deleted people profiles (`profiles`)
  - Deleted profile fields (`profileEntries`)
  - Deleted snapshots (`snapshots`), deleted page URLs (`urls`), and full draft/vault wipes (`clearedSnapshotsAt`, `clearedAllAt`)
  - Unblocked/unpaused domains (`blockedDomains`, `pausedDomains`)
- Wired tombstone recording in `background.ts` on `DELETE_SNAPSHOT`, `DELETE_URL`, `CLEAR_ALL`, `DELETE_PROFILE_FIELD`, `CLEAR_PROFILE`, `DELETE_PROFILE`, `MERGE_PROFILES`, `DELETE_EVERYTHING`, `REMOVE_BLOCKED_DOMAIN`, and unpausing (and clearing domain tombstones on re-add).
- Added `CLEAR_ALL` and `CLEAR_PROFILE` to `CLOUD_MUTATING_TYPES` so all edits and deletions schedule the ~1-minute debounced sync alarm (`CLOUD_SYNC_DEBOUNCE_ALARM`).
- Updated `mergeCloudVaults()` to apply tombstones before merging (preventing offline devices from resurrecting deletions) while allowing newer edits (`updatedAt > deletedAt`) to win cleanly, and merging Phase 5 `siteRetentionDays` overrides.

### 1.4 Quiet Reconnect & Plain Onboarding (`src/entrypoints/popup/PopupApp.tsx`, `src/entrypoints/options/CloudSyncCard.tsx`)
- Added a compact **Reconnect** notice (`popup-cloud-reconnect`) in the **toolbar popup only** when `needsReconnect` is true — never interrupting web pages.
- Added plain-language onboarding copy (`dv-cloud-storage-explainer`) explaining where data lives (`drive.appdata`), that uninstalling the extension/browser does NOT delete the cloud backup, and that deleting FormUndo's app data in Google Drive deletes the cloud copy.
- Moved **Dropbox** and **WebDAV** under a collapsible `Advanced: Dropbox or WebDAV` (`dv-cloud-advanced`) section while keeping local encrypted JSON export right below.

---

## 2. Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | PASS (0 errors) |
| Unit tests | `npm test` | **81 / 81 PASS** (14 files; 9/9 in `tests/unit/cloudSync.test.ts` incl. Recovery Key wrap/unwrap, tombstone 2-device merge + newer re-add, and Google Drive 401 silent token renewal) |
| Chrome MV3 build | `npm run build` | PASS (`.output/chrome-mv3`, fixed ID `ebnmlfhnibdcnghildoilmkaaaiaemca`) |
| Firefox MV3 build | `npm run build:firefox` | PASS (`.output/firefox-mv3`, fixed ID `formundo@hashirsajid58200p.github.io`) |
| Playwright Core E2E | `npm run test:e2e:core` | **16 / 16 PASS** (real Chromium; `cloud-sync.spec.ts` proves fixed ID across 3 fresh browser installs, plain onboarding copy, Advanced Dropbox/WebDAV, no client-ID paste box, Recovery Key restore on wiped browser with forgotten passphrase, deletion-safe sync, and `401` reconnect notice in toolbar popup) |
| Playwright Audit E2E | `npm run test:e2e:audit` | **17 / 18 PASS** — ONLY `A8` remains failing (honestly blocked until owner registers real Google Cloud OAuth Client IDs) |

---

## 3. What Was Not Tested (and Blocked on Owner Credentials)
- **Live Google Cloud OAuth sign-in (`A8` + real account uninstall/reinstall on Chrome, Edge, and Firefox):** Blocked until the owner registers the Chrome Extension & Web Application OAuth clients in Google Cloud Console following `docs/GOOGLE_OAUTH_SETUP.md` and supplies `VITE_GOOGLE_CHROME_CLIENT_ID` and `VITE_GOOGLE_WEB_CLIENT_ID` at build time. We deliberately did NOT fabricate fake Client IDs or weaken `A8`.
- **Live Edge and Firefox runtime execution:** Firefox MV3 builds cleanly with fixed Gecko ID; end-to-end tests ran in real Chromium only.
- **Real 60-second wall-clock `browser.alarms` wakeup after browser restart:** Verified alarm registration (`delayInMinutes: 1`) and direct sync execution in E2E; did not wait 60 wall-clock seconds across a full browser close.
