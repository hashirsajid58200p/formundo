# Security Policy

## Local-First Security Architecture

FormUndo is designed to run **local-first** inside your browser with zero FormUndo backend servers, zero analytics, and zero telemetry:

- **Narrow Host Permissions & Optional Cloud Sync Only:** Manifest `optional_host_permissions` is narrowly scoped to `googleapis.com` and `dropboxapi.com` (no `tabs` permission and no blanket `https://*/*` optional host wildcard). Zero network requests are made unless you explicitly enable optional Personal Cloud Sync.
- **Hostile-Page Isolation:** In-page UI mounts inside a **closed Shadow DOM** (`mode: 'closed'`), rejects synthetic untrusted clicks (`isTrusted === false`), and only fills visible fields (`isElementVisibleForFill`).
- **Encryption at Rest (AES-256-GCM):** Snapshot payloads, profile field values, and pending-review values in IndexedDB are encrypted via WebCrypto `AES-256-GCM` (`src/core/crypto.ts`) with a unique random 96-bit IV per write. Indexing metadata (field keys, URLs, categories, timestamps) stays plaintext so the vault can list/search without decrypting everything.
- **Optional Passphrase Vault Lock:** When enabled, the encryption key is derived via **PBKDF2-HMAC-SHA256 (310,000 iterations)** with a random 128-bit salt (`PBKDF2_ITERATIONS = 310_000`). The unlocked session key lives only in ephemeral `browser.storage.session` and clears on browser exit or auto-lock timeout.
- **Device auto key (Honest Disclosure):** Without a passphrase, FormUndo stores the auto-generated JWK key beside your local data in `storage.local`. That protects against casual inspection of IndexedDB files, not against someone with full access to your browser profile on disk. Auto-mode backups intentionally **do not** export that key — imported auto ciphertext only decrypts on the same browser profile.
- **Review-before-save Profile:** Capture queues learn candidates into encrypted `pendingReviews`. Pending items persist across page navigation and appear on the next page, in the toolbar popup, and in Settings until you explicitly save or discard them. Long free-text bios stay draft-only.
- **Local & Personal Cloud Backups:** `EXPORT_BACKUP` / `IMPORT_BACKUP` move encrypted blobs as JSON (`formatVersion` 3; v2 import supported) with no `downloads` permission. Optional Personal Cloud Sync encrypts the vault locally (`PBKDF2` 310,000 iterations + `AES-256-GCM` + gzip) before writing `formundo-vault.enc.json` to the user's own Google Drive (`drive.appdata`), Dropbox (`/Apps/FormUndo`), or WebDAV account.
- **Hard Sensitive-Field Exclusions (`src/core/sensitiveGuard.ts`):** FormUndo refuses to capture `password`, `hidden`, `file`, `autocomplete="cc-*"`, CVV/CVC, OTP/2FA fields, Luhn-valid payment card numbers, SSNs, IBANs, private keys, API tokens, and search boxes.

## Threat Notes (Honest Scope)

| In scope | Out of scope |
| :--- | :--- |
| Malicious websites reading extension page CSP / storage directly | A compromised OS or unlocked browser profile with DevTools access to IndexedDB |
| Accidental capture of secrets via field heuristics | User who exports a backup and stores it insecurely |
| Network exfiltration by the extension itself | Extensions with `debugger` / broad host permissions installed beside FormUndo |

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` | Yes |

## Reporting a Vulnerability

If you discover a security issue (for example, a bypass in `sensitiveGuard.ts`, a cryptographic flaw in `crypto.ts`, backup import integrity bug, or an extension privilege boundary issue):

1. Please **do not** open a public issue with exploit details.
2. Report privately via GitHub Security Advisories on [`hashirsajid58200p/formundo`](https://github.com/hashirsajid58200p/formundo/security/advisories) or contact the maintainer directly.
3. Include reproduction steps, browser/version, and impact so a fix can be verified and released promptly.
