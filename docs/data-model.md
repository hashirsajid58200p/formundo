# FormUndo Data Model (IndexedDB v3)

Product version: `1.0.0`  
Schema version: **3** (`formundo-db`)  
Introduced in: Phase 1 (`phase-1-data-model-migration`)

---

## 1. Design Goals

1. Keep snapshot (draft time-machine) storage unchanged.
2. Replace the flat v2 `profile` store with **multi-profile** entities + per-profile field entries (foundation for Phase 4 / baseline B4).
3. Add an encrypted **pending review** queue (foundation for Phase 2 & 5 / baseline B1) without changing silent learn behavior yet.
4. Migrate existing installs with a **resumable**, crash-safe path and an **encrypted safety copy** of legacy profile ciphertext.
5. Ship a pure **normalizer** module for link/email/phone values (wired in Phase 3 / baseline B3).

---

## 2. Object Stores

| Store | `keyPath` | Indexes | Purpose |
| :--- | :--- | :--- | :--- |
| `snapshots` | `id` | `by_canonicalUrl`, `by_origin`, `by_fieldKey`, `by_createdAt`, `by_url_field` `[canonicalUrl, fieldKey]` | Encrypted field draft history (unchanged from v2). |
| `profiles` | `id` | `by_updatedAt`, `by_isDefault` | Person/profile entities (`Personal`, `Work`, …). |
| `profileEntries` | `id` | `by_profileId`, `by_fieldKey`, `by_profile_field` `[profileId, fieldKey]`, `by_category`, `by_updatedAt` | Encrypted field values belonging to one profile. |
| `pendingReviews` | `id` | `by_status`, `by_fieldKey`, `by_createdAt` | Encrypted learn candidates awaiting user accept/dismiss. |
| `meta` | `key` | — | Migration state + active profile id. |
| `migrationSafety` | `id` | — | Encrypted copy of v2 `profile` rows during/after migration. |
| `profile` (legacy) | `fieldKey` | v2 indexes | Cleared after successful migration; may still exist empty on upgraded DBs. |

---

## 3. Record Shapes

### 3.1 Snapshots (`EncryptedFieldRecord`)

Unchanged from v2:

- **Plaintext index columns:** `id`, `fieldKey`, `canonicalUrl`, `origin`, `kind`, `reason`, `charCount`, `wordCount`, `contentHash`, `createdAt`, `fingerprintMeta`
- **Encrypted payload (`FieldSnapshotPayload`):** `value`, `htmlValue?`, `selectionStart?`, `selectionEnd?`, `label`, `placeholder`, `name`, `pageTitle`, `fullUrl`

### 3.2 Profiles (`ProfileRecord`)

```ts
{
  id: string;
  name: string;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
  anchorEmail?: string; // normalized email for person matching (Phase 4)
  anchorName?: string;  // full name anchor for person matching
}
```

Exactly one profile should have `isDefault: true`. Fresh installs and migrations create a default profile named **Personal**. Phase 4 renames/forks profiles when learn batches carry distinct identity anchors.

### 3.3 Profile entries (`EncryptedProfileEntryRecord`)

- **Plaintext:** `id`, `profileId`, `fieldKey`, `category`, `isCustom`, `updatedAt`
- **Encrypted payload (`ProfileFieldPayload`):** `label`, `tokens`, `values[]` (`value`, `updatedAt`, `useCount`, `sourceOrigin?`) — max 5 values per field, ranked by `useCount` then `updatedAt`

Decrypted view: `ProfileFieldEntry` (includes `id` + `profileId`).

### 3.4 Pending reviews (`EncryptedPendingReviewRecord`)

- **Plaintext:** `id`, `fieldKey`, `category`, `isCustom`, `status` (`pending` \| `accepted` \| `dismissed`), `createdAt`, `updatedAt`, `sourceOrigin?`
- **Encrypted payload (`PendingReviewPayload`):** `label`, `tokens`, `value`, `sourceOrigin?`, `fullUrl?`, `suggestedProfileId?`

### 3.5 Meta

- `{ key: 'schemaMigration', stage, fromVersion, toVersion, safetyCopyCount, migratedEntryCount, defaultProfileId?, updatedAt, error? }`
- `{ key: 'activeProfileId', value: string, updatedAt }`

### 3.6 Migration safety (`MigrationSafetyRecord`)

Copy of each legacy encrypted profile row: `id` (= `fieldKey`), `fieldKey`, `category`, `isCustom`, `updatedAt`, `encrypted`, `copiedAt`.  
Payload ciphertext is never decrypted during the copy step.

---

## 4. Migration (v2 → v3)

Stages (`SchemaMigrationStage`):

1. `pending` — v3 stores created
2. `safety_copied` — legacy `profile` rows copied into `migrationSafety` (during `onupgradeneeded` cursor and/or resumed async copy)
3. `default_profile_ready` — default `Personal` profile exists; `activeProfileId` set
4. `entries_migrated` — safety rows written into `profileEntries` under the default profile (idempotent by `fieldKey`)
5. `legacy_cleared` — legacy `profile` store cleared
6. `complete` — durable success

`VaultDatabase.ensureSchemaMigrated()` runs on every open and resumes from the last stage. Failures stash `error` on the migration meta row without deleting the safety copy.

**Crypto note:** Safety copy + entry migration remount the same AES-GCM blobs under the new keyPath. No plaintext is written. `reencryptAll` also rotates `migrationSafety` ciphertext when the vault passphrase changes.

---

## 5. Compatibility Layer (Phase 1)

Until Phase 2/4 UX lands, existing callers keep working:

| Legacy API | v3 behavior |
| :--- | :--- |
| `LEARN_PROFILE_FIELDS` | Still writes directly via `upsertProfileValues` into the **active** profile (silent learn unchanged). |
| `GET_PROFILE` / `SAVE_PROFILE_FIELD` / `DELETE_PROFILE_FIELD` / `CLEAR_PROFILE` | Operate on active profile (optional `profileId` override). |
| `getRawProfileRecords()` | Flattens active-profile entries into the v2 `EncryptedProfileRecord` shape for tools that expect it. |
| Export backup | `formatVersion: 3` with `profiles`, `profileEntries`, `pendingReviews`, flattened `profileRecords`, and passphrase `verifier` when locked. |
| Import backup | Phase 6: `IMPORT_BACKUP` accepts v2/v3 JSON and replaces vault IDB stores (same-device for auto keys; unlock after passphrase import). |

New message types (storage ready, UI later):

- Profiles: `LIST_PROFILES`, `CREATE_PROFILE`, `RENAME_PROFILE`, `DELETE_PROFILE`, `SET_ACTIVE_PROFILE`, `GET_ACTIVE_PROFILE`
- Pending: `QUEUE_PENDING_REVIEW`, `GET_PENDING_REVIEWS`, `ACCEPT_PENDING_REVIEW`, `DISMISS_PENDING_REVIEW`
- Ops: `GET_MIGRATION_STATUS`

---

## 6. Normalizer Module (`src/core/normalizer.ts`)

Pure helpers (no DOM / IndexedDB):

- `normalizeLink(fieldKey, value)` → canonical URL, handle, path form, `@handle`
- `formatLinkForTarget(normalized, hints)` → picks URL / `in/handle` / `@handle` / bare handle from input type, label, placeholder, `maxLength`
- `normalizeEmail` / `normalizePhone` / `normalizeProfileValue`

Phase 1 does **not** call these from the learn or autofill paths; Phase 3 will.

---

## 7. Encryption Boundaries (unchanged policy)

- Metadata used for indexing stays plaintext.
- Field values, labels, tokens, URLs inside payloads stay AES-256-GCM encrypted.
- Optional passphrase mode (PBKDF2-HMAC-SHA256, 310k iterations) re-encrypts snapshots, profile entries, pending reviews, and migration safety rows atomically.
