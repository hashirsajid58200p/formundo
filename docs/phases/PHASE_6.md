# Phase 6 — Backup Import

Branch: `phase-6-backup-import`  
Product version: `1.0.0` (unchanged)  
Depends on: Phase 5 (`phase-5-review-popup`)

---

## 1. Goals

1. Import FormUndo backup JSON (`formatVersion` **2** or **3**) into the local vault.
2. Surface Import next to Export in Options → Security (`data-testid="dv-import-backup"`).
3. Keep export/import fully local — **no** `downloads` permission (blob download + file picker).

**Explicit non-goals**

- Auto-scheduled backup overwrite / cloud sync.
- SPA / late-DOM / combobox / pre-submit flush → **Phase 7** (B5–B8).
- README / SECURITY doc refresh → **Phase 8**.

---

## 2. Changes

| Path | Change |
| :--- | :--- |
| `src/core/backup.ts` | `parseVaultBackupJson` — validate + normalize v2/v3 |
| `src/core/db.ts` | `importBackupPayload` replaces IDB vault stores |
| `src/core/storage.ts` | `applyImportedKeyMetadata` (passphrase lock or keep device auto key) |
| `src/core/messages.ts` / `background.ts` | `IMPORT_BACKUP`; export now includes passphrase `verifier` |
| `src/entrypoints/options/OptionsApp.tsx` | Import file picker + confirm replace |
| `src/entrypoints/capture.content.ts` | Serialize learn queues so submit popup waits for blur races |
| `tests/unit/backup.test.ts` | Parse + import coverage |

---

## 3. Behavior

```
Export → formatVersion 3 JSON (encrypted blobs + optional salt/iterations/verifier)
Import → confirm replace → parse → wipe vault stores → write blobs → apply key meta
```

| Backup mode | After import |
| :--- | :--- |
| `auto` | Keep/create device auto key; ciphertext only decrypts on the **same device** |
| `passphrase` | Restore salt/iterations/verifier; vault locked until unlock |

v2 backups with flat `profileRecords` become a single default profile + `profileEntries`.

---

## 4. Baseline status after Phase 6

| ID | Status |
| :--- | :--- |
| B1–B4 | Expected pass (unchanged) |
| B5–B8 | Unchanged `test.fail` at Phase 6 ship — finished in Phase 7 |
| B9 | Pass |

---

## 5. Handoff

| Next | Work |
| :--- | :--- |
| Phase 7 | SPA / late DOM / combobox / pre-submit flush (B5–B8) |
| Phase 8 | README / SECURITY docs drift |
