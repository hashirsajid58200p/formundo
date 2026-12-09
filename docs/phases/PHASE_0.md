# Phase 0 — Audit, Fixtures & Baseline Report

Branch: `phase-0-audit-baseline`  
Product version: `1.0.0` (unchanged)

---

## 1. Phase 0 Plan & Changes Made

**Added:**
- `CHANGELOG.md` — initialized with `Unreleased` section.
- `tests/e2e/fixtures/job-multistep.html` — multi-step SPA job application fixture (path/hash `pushState` routing, volatile `session_id` & `utm_source` params, late-rendered field at 600ms, React `_valueTracker` controlled inputs, rich-text `contenteditable` cover letter with paste AST handler, custom ARIA combobox, long free-text `bio` textarea).
- `tests/e2e/fixtures/job-failure-modes.html` — slow submit, HTTP 500 failed submit that clears the form, reload-on-submit, and session-expiry screen with re-auth redirect.
- `tests/e2e/fixtures/link-variants.html` — messy social/website source form + target form with mixed label/name variants (`LinkedIn`, `Linked_In`, `linkedin_url`, `Profile URL`, `github_username`, `x_handle`) and format constraints (`type="url"`, `in/username` path, `@handle`, `maxlength="20"`).
- `tests/e2e/fixtures/two-people.html` — shared-browser form capturing two distinct people's submissions in one session.
- `tests/e2e/baseline.spec.ts` — 9 baseline E2E tests (8 verified failing baseline gaps marked `test.fail`, plus 1 passing control test).
- `docs/phases/PHASE_0.md` — this architecture map and baseline report.

**Not modified:** No production source code under `src/` was altered in Phase 0.

---

## 2. Architecture Map

### 2.1 Capture Flow (Drafts)
1. **Entry (`src/entrypoints/capture.content.ts`):** Runs on `<all_urls>` at `document_idle`. Loads `VaultConfig` via `GET_CONFIG`, gates capture via `shouldCaptureHost(hostname, config) && !isSensitiveUrl(href)`, mounts an isolated Shadow DOM host (`div[data-formundo-ui="true"]`), and starts `FormTracker`.
2. **Event Capture (`src/capture/formTracker.ts`):**
   - Registers capture-phase listeners on `window` (`input`, `change`, `focusin`, `pagehide`) and `document` (`visibilitychange`).
   - Resolves the real target via `event.composedPath()[0]` (piercing open Shadow DOM) and `resolveEditableRoot()` (normalizing child nodes to the outermost `contenteditable` host while ignoring `[data-formundo-ui="true"]`).
   - Calls `checkSensitiveField(element, config.exclusions, extracted.value)` before tracking or saving. If a previously dirty field becomes sensitive mid-typing (e.g., a Luhn-valid card number is entered), its pending timer is cancelled and removed from `dirtyElements`.
   - **Pre-Wipe Shield:** On every `input`/`change`, if `prevValue.length >= config.wipeGuardMinChars` (default `80`) and `nextValue.length < prevValue.length * (1 - config.wipeGuardDropRatio)` (default `0.35`), immediately builds and saves a `pre-wipe` snapshot of `prevValue` and triggers an amber toast with a **Recover** button.
   - **Debounce & Flush:** `<select>` changes save immediately (`change` event); text/textarea/contenteditable inputs debounce for `config.debounceMs` (default `1200ms`). `pagehide` and `visibilitychange` (`hidden`) call `flushAll('pagehide')` to dispatch all dirty fields in parallel.
   - **Suppression:** `tracker.runSuppressed()` / `runSuppressedAsync()` prevents synthetic events dispatched by `restoreEngine.ts` from being re-captured as new snapshots.
3. **Fingerprinting (`src/core/fingerprint.ts`):**
   - `getCanonicalUrl(rawUrl)` returns `{ canonicalUrl: origin + normalizedPath, origin, pathname }`, stripping query strings, hashes, and trailing slashes.
   - `isLikelyDynamicId(id)` filters out React `useId()` (`:r...:`), Radix, UUIDs, long hex hashes, MUI/Downshift/HeadlessUI/Ember prefixes, and trailing 4+ digit suffixes.
   - `fingerprintElement()` computes an FNV-1a key `fu_<hash>_<sameSignatureIndex>` from `kind | tagName | inputType | shadowHostTags | label | name | placeholder | autocomplete | stableId`.
   - `findMatchingElement()` uses Tier 1 exact `fieldKey` match, then Tier 2 weighted multi-signal scoring (label +45, name +40, placeholder +25, autocomplete +15, shadowHostTags +15, fieldIndex +10; threshold `>= 40`).
4. **Persistence (`src/entrypoints/background.ts` -> `src/core/db.ts`):**
   - Content script sends `{ type: 'SAVE_SNAPSHOT', payload }` to the MV3 service worker.
   - Service worker re-checks `shouldCaptureHost()` and `isSensitiveUrl()`, fetches the active `CryptoKey`, calls `vaultDb.saveSnapshot()`, and updates the tab action badge.

### 2.2 Exact Locations Where Profile Learning Happens Today
All passive profile learning currently happens silently in **three event listeners** inside `src/entrypoints/capture.content.ts`:
1. **`focusout` listener (lines 493–505):** `window.addEventListener('focusout', onLearnFieldEvent, true)` -> calls `buildLearnItem(el, true)` -> `sendLearnItems([item])`.
2. **`change` listener (lines 493–506):** `window.addEventListener('change', onLearnFieldEvent, true)` -> calls `buildLearnItem(el, true)` -> `sendLearnItems([item])`.
3. **`submit` listener (lines 509–527):** `window.addEventListener('submit', onSubmit, true)` -> iterates all `input, textarea, select, [contenteditable]` inside the form (or `collectTrackableElements(document)`), builds items via `buildLearnItem(el, true)`, and calls `sendLearnItems(items)`.

Supporting path:
- `buildLearnItem()` (`capture.content.ts:145–171`): gates on `canCaptureCurrentPage() && config.autoLearnProfile`, classifies via `classifyElement(element, { rules: config.exclusions, allowCustom: true })`, validates via `isValidProfileValue()`, deduplicates per page via `learnedThisPage`, and sends `{ type: 'LEARN_PROFILE_FIELDS', fullUrl, items }`.
- `background.ts:236–258`: re-checks `config.enabled && config.autoLearnProfile`, `shouldCaptureHost()`, `isSensitiveUrl()`, filters via `!isSensitiveValue(value).blocked && isValidProfileValue(...)`, and writes **directly** into the encrypted `profile` store via `vaultDb.upsertProfileValues(safeItems, key)`.
- **Note:** Manual profile CRUD also happens in `src/entrypoints/options/OptionsApp.tsx` via `SAVE_PROFILE_FIELD`, `DELETE_PROFILE_FIELD`, and `CLEAR_PROFILE`.

### 2.3 Storage & Encryption Model
- **Crypto (`src/core/crypto.ts`):**
  - `AES-256-GCM` with a fresh 12-byte (96-bit) random IV per encryption call (`EncryptedPayload`: `{ version: 1, alg: 'AES-GCM', iv, ciphertext }`).
  - Passphrase mode derives the key via `PBKDF2-HMAC-SHA256` with `310,000` iterations and a 16-byte random salt, verified against an encrypted sentinel (`FORMUNDO_VERIFIER_V1`).
- **Key Lifecycle (`src/core/storage.ts`):**
  - `mode: 'auto'` (default): generates an extractable AES-256-GCM key and stores its JWK in `browser.storage.local` under `formundo_key_meta`.
  - `mode: 'passphrase'`: stores `{ mode: 'passphrase', salt, iterations, verifier }` in `browser.storage.local` (`formundo_key_meta`). Unlocked JWK + timestamp are kept strictly in ephemeral `browser.storage.session` (`formundo_session_key`, `formundo_session_unlocked_at`) and auto-cleared when `autoLockMinutes` elapses or browser closes.
  - Enabling or disabling passphrase lock atomically re-encrypts both `snapshots` and `profile` stores in a single readwrite IDB transaction via `vaultDb.reencryptAll(oldKey, newKey)`.
- **Snapshot Records (`EncryptedFieldRecord`):**
  - Unencrypted index/metadata columns: `id`, `fieldKey`, `canonicalUrl`, `origin`, `kind`, `reason`, `charCount`, `wordCount`, `contentHash` (SHA-256 of `value + \0 + htmlValue`), `createdAt`, `fingerprintMeta`.
  - Encrypted payload (`FieldSnapshotPayload`): `value`, `htmlValue`, `selectionStart`, `selectionEnd`, `label`, `placeholder`, `name`, `pageTitle`, `fullUrl`.
  - Deduplicates consecutive identical `contentHash` writes (unless `reason === 'pre-wipe'`), trims per-field history to `maxSnapshotsPerField` (default 40), and prunes globally via 6-hour alarm (`retentionDays` default 30, `maxTotalSnapshots` default 5000).
- **Profile Records (`EncryptedProfileRecord`):**
  - Unencrypted columns: `fieldKey` (primary key), `category`, `isCustom`, `updatedAt`.
  - Encrypted payload (`ProfileFieldPayload`): `label`, `tokens`, `values` (array of up to 5 `{ value, updatedAt, useCount, sourceOrigin }`, sorted by `useCount DESC, updatedAt DESC`).

### 2.4 IndexedDB Schema (`formundo-db`, Version `2`)
| Object Store | `keyPath` | Indexes | Key Columns |
| :--- | :--- | :--- | :--- |
| `snapshots` | `id` | `by_canonicalUrl` (`canonicalUrl`), `by_origin` (`origin`), `by_fieldKey` (`fieldKey`), `by_createdAt` (`createdAt`), `by_url_field` (`['canonicalUrl', 'fieldKey']`) | All non-unique |
| `profile` | `fieldKey` | `by_category` (`category`), `by_updatedAt` (`updatedAt`) | All non-unique |

### 2.5 Extension Message Protocol (`src/core/messages.ts`)

**`BackgroundRequest` (24 message types):**
- Snapshots / Drafts: `SAVE_SNAPSHOT`, `GET_PAGE_DRAFTS`, `GET_FIELD_HISTORY`, `LIST_SESSIONS`, `SEARCH_SNAPSHOTS`, `DELETE_SNAPSHOT`, `DELETE_URL`, `CLEAR_ALL`, `REFRESH_BADGE`
- Config & Exclusions: `GET_CONFIG`, `UPDATE_CONFIG`, `TOGGLE_SITE_PAUSE`, `ADD_BLOCKED_DOMAIN`, `REMOVE_BLOCKED_DOMAIN`
- Vault Lock & Export: `ENABLE_LOCK`, `UNLOCK_VAULT`, `LOCK_VAULT`, `DISABLE_LOCK`, `EXPORT_BACKUP`
- Profile: `LEARN_PROFILE_FIELDS`, `GET_PROFILE`, `SAVE_PROFILE_FIELD`, `DELETE_PROFILE_FIELD`, `CLEAR_PROFILE`

**`BackgroundResponse`:** Discriminated union keyed on `ok: false` (`{ ok: false; error: string }`) vs `ok: true` payloads corresponding to each request above.

**`ContentRequest` (5 message types):**
- `OPEN_OVERLAY` (`focusFieldKey?`, `toast?`)
- `RESTORE_PAGE` (`snapshots`)
- `RESTORE_SINGLE` (`snapshot`)
- `AUTOFILL_PROFILE` (`fields`)
- `PING_CONTENT`

**`ContentResponse`:** `{ ok: false; error }` or `{ ok: true }`, `{ ok: true; result: RestoreFormResult }`, `{ ok: true; fieldResult: RestoreFieldResult }`, `{ ok: true; filledCount }`, `{ ok: true; canonicalUrl; hostname; fieldCount }`.

### 2.6 Manifest Permissions, CSP & Entrypoints (`wxt.config.ts`)
- **Permissions (6):** `storage`, `unlimitedStorage`, `activeTab`, `tabs`, `contextMenus`, `alarms`
- **Content script host match:** `<all_urls>` at `document_idle` (`src/entrypoints/capture.content.ts`)
- **Extension pages CSP:** `script-src 'self'; object-src 'self'; connect-src 'none'`
- **Command:** `open-time-machine` (`Alt+Shift+R`)
- **Context Menu:** `formundo-recover-draft` (`contexts: ['editable', 'page']`)
- **Alarms:** `formundo-retention-gc` (`delayInMinutes: 1`, `periodInMinutes: 360`)
- **Firefox Gecko Settings:** `id: 'formundo@local.extension'`, `strict_min_version: '121.0'`, `data_collection_permissions: { required: ['none'] }`

### 2.7 Settings & Storage Keys (`src/core/storage.ts`, `src/core/types.ts`)
- **`browser.storage.local` keys:**
  - `formundo_config` -> `VaultConfig`
  - `formundo_key_meta` -> `VaultKeyMetadata`
- **`browser.storage.session` keys:**
  - `formundo_session_key` -> `JsonWebKey`
  - `formundo_session_unlocked_at` -> `number`
- **`VaultConfig` keys & defaults:**
  - `enabled: true`
  - `showIndicator: true`
  - `showInlineTrigger: true`
  - `autoLearnProfile: true`
  - `enableProfileAutofill: true`
  - `debounceMs: 1200`
  - `retentionDays: 30`
  - `maxSnapshotsPerField: 40`
  - `maxTotalSnapshots: 5000`
  - `wipeGuardMinChars: 80`
  - `wipeGuardDropRatio: 0.35`
  - `passphraseLockEnabled: false`
  - `autoLockMinutes: 15`
  - `exclusions`: `{ blockedDomains: [], pausedDomains: [], customFieldPatterns: [], excludeSearchInputs: true }`

---

## 3. Baseline Verification & Real Command Outputs

All commands were executed locally on Linux against branch `phase-0-audit-baseline`:

1. **`npm run typecheck`** (`tsc --noEmit`): **PASS** (exit 0)
2. **`npm test`** (`vitest run`): **PASS** — 7 test files, **37/37 unit tests passed** in 924ms (`crypto.test.ts` 4, `db.test.ts` 5, `fingerprint.test.ts` 5, `formTracker.test.ts` 3, `restoreEngine.test.ts` 5, `semanticClassifier.test.ts` 7, `sensitiveGuard.test.ts` 8).
3. **`npm run build`** (Chrome MV3): **PASS** — `.output/chrome-mv3` built in 480ms (647.78 kB total).
4. **`npm run build:firefox`** (Firefox MV3): **PASS** — `.output/firefox-mv3` built in 512ms (647.93 kB total). *(Firefox runtime E2E was NOT run — Playwright is configured for Chromium MV3 only.)*
5. **`npm run test:e2e`** (Playwright Chromium MV3 against `.output/chrome-mv3`):
   - **6/6 existing tests** in `tests/e2e/extension.spec.ts`: **PASS**
   - **9/9 baseline tests** in `tests/e2e/baseline.spec.ts`: **8 verified failing baseline gaps** (annotated with `test.fail(...)` after raw failure capture so the suite stays green while asserting each gap still fails today) + **1 passing control** (`B9`).
   - Final combined run: `15 passed (48.6s)`, exit 0.

---

## 4. Baseline Failing Cases (Observed Today)

All 8 cases below were first run **without** `test.fail()` to confirm exact failure output, then marked `test.fail()` in `tests/e2e/baseline.spec.ts`:

| ID | Target Phase | Fixture | Observed Failure Today | Root Cause |
| :--- | :--- | :--- | :--- | :--- |
| **B1** | Phases 2 & 5 | `link-variants.html` | `dv-review-popup` not found (timeout 2500ms); values already written silently to Profile. | `focusout`/`change`/`submit` call `LEARN_PROFILE_FIELDS` directly; no pending store or review popup exists. |
| **B2** | Phases 2 & 3 | `job-multistep.html` | Expected 0 matches for 240-char bio in Options -> Profile, received `1`. | `CANONICAL_RULES` has `bio` with `allowTextarea: true` and `isValidProfileValue` allows up to 1500 chars. |
| **B3** | Phase 3 | `link-variants.html` | `t-li-full` expected `"https://www.linkedin.com/in/hashirsajid"`, received `"linkedin.com/in/hashirsajid/?utm_source=share"`. | Links are stored raw without canonicalization; no target-format detection (`url` vs `in/handle` vs handle vs `maxlength`); `Linked_In` tokenizes to `['linked', 'in']` and misses `linkedin`; `Profile URL` with GitHub placeholder scores `2.09 < 2.2`. |
| **B4** | Phase 4 | `two-people.html` | Expected `2` `[data-testid="dv-profile-list-item"]` elements, received `0`. | Single flat `profile` object store keyed only by `fieldKey`; Person A and Person B merge into one profile. |
| **B5** | Phase 7 | `job-multistep.html` | `dv-reload-prompt` not visible after reload when field mounts at 600ms. | `scheduleReloadPromptCheck()` runs once at 150ms after `document_idle` with no `MutationObserver`. |
| **B6** | Phase 7 | `job-multistep.html` | `dv-reload-prompt` not visible after SPA `history.pushState` transition from Step 1 to Step 2. | `capture.content.ts` listens only to `popstate`, missing SPA `pushState`/`replaceState` navigations. |
| **B7** | Phase 7 | `job-multistep.html` | `dv-reload-prompt` not visible after selecting an option in custom ARIA `role="combobox"` dropdown and reloading. | `isTrackableElement()` only recognizes `<input>`, `<textarea>`, `<select>`, and `contenteditable`. |
| **B8** | Phase 7 | `job-failure-modes.html` | `dv-floating-pill` not visible after rapid fill + immediate HTTP 500 submit that clears DOM values via JS. | No pre-submit flush before 1.2s debounce; programmatic `.value = ''` does not fire `input` (so Pre-Wipe Shield also misses it). |
| **B9** | Control | `job-failure-modes.html` | **PASSED** (1.9s) | Debounced draft survives session-expiry redirect when returning with a new `?session_id=...` query param because `getCanonicalUrl()` strips query strings. |

---

## 5. Additional Weak Spots Found During Audit

1. **Popup-triggered restore/autofill does not suppress profile learning:** In `src/entrypoints/capture.content.ts:612–672`, `RESTORE_PAGE`, `RESTORE_SINGLE`, and `AUTOFILL_PROFILE` wrap calls in `tracker.runSuppressedAsync(...)` instead of `runSuppressedFillAsync(...)`, so `suppressProfileLearn` stays `0` and dispatched `change` events fire `onLearnFieldEvent`.
2. **Duplicate `GET_PAGE_DRAFTS` / decryption work:** `background.ts:96–99` calls both `vaultDb.getFormSnapshot()` (which calls `getSnapshotsByUrl()` internally) and `vaultDb.getSnapshotsByUrl()` in parallel, decrypting every snapshot for the page twice on every load.
3. **Aggressive query stripping in `getCanonicalUrl()`:** Stripping *all* query params works for tracking/session IDs (like B9), but causes two different views/forms on the same path distinguished by a meaningful query param (e.g., `?view=source` vs `?view=targets`, or `?step=2` vs `?step=3`) to collide on the same `canonicalUrl`. We discovered this live during Phase 0 when B3 initially used `/links?view=source` and `/links?view=targets`. Phase 7 should strip only volatile/tracking/session params (or preserve meaningful routing params/hash steps intentionally).
4. **No max-wait save cadence on continuous typing:** `FormTracker` resets its 1.2s debounce timer on every keystroke, meaning a user typing continuously for 3 minutes without pausing 1.2s has zero snapshots until they pause or unload (to be solved in Phase 7 with a ~2s max-wait save interval for long fields).
5. **No backup import path & docs drift:** `EXPORT_BACKUP` exports format version 2, but there is no import flow yet (Phase 6). `README.md` and `SECURITY.md` also have outdated `v1.0.0` details and legacy repo links (Phase 8).

---

## 6. Decisions Needed Before Phase 1

1. **Existing `extension.spec.ts` test #5 (`learns personal profile from Site A...`):** Once Phase 2 stops silent learning and Phase 5 adds the review popup, test #5 in `tests/e2e/extension.spec.ts` will need to confirm the review popup (or trigger the new confirmation flow) since silent learning is intentionally being removed. Confirm you want us to keep test #5 intact through Phase 1, and adapt it in Phase 2/5 to assert the new confirm-before-save flow (while preserving all its cross-site autofill and page-draft-priority assertions).
2. **Backup `downloads` permission (looking ahead to Phase 6):** Confirm whether you're open to requesting the optional or manifest `downloads` permission in Phase 6 for overwriting `formundo-backup.enc` automatically, or prefer making it an optional permission (`optional_permissions: ['downloads']`) requested only when the user turns on auto-backup.
3. **Phase 1 go-ahead:** Ready to start `phase-1-data-model-migration` (`docs/data-model.md`, IndexedDB schema version 3 with resumable crash-tested migration + encrypted safety copy, typed profile/entry/pending storage & message variants, and pure normalizer module)?
