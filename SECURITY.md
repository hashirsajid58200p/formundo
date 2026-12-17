# Security Policy

## Local-First Security Architecture

FormUndo is designed to run **100% locally** inside your browser with zero external network access:

- **Strict CSP (`connect-src 'none'`):** Extension pages block all outbound HTTP, WebSocket, and telemetry requests at the Manifest V3 CSP layer (`wxt.config.ts`).
- **Encryption at Rest (AES-256-GCM):** Snapshot payloads, profile field values, and pending-review values in IndexedDB are encrypted via WebCrypto `AES-256-GCM` (`src/core/crypto.ts`) with a unique random 96-bit IV per write. Indexing metadata (field keys, URLs, categories, timestamps) stays plaintext so the vault can list/search without decrypting everything.
- **Optional Passphrase Vault Lock:** When enabled, the encryption key is derived via **PBKDF2-HMAC-SHA256 (310,000 iterations)** with a random 128-bit salt (`PBKDF2_ITERATIONS = 310_000`). The unlocked session key lives only in ephemeral `browser.storage.session` and clears on browser exit or auto-lock timeout.
- **Device auto key:** Without a passphrase, FormUndo keeps a non-extractable-style auto key in `storage.local` (JWK). Auto-mode backups intentionally **do not** export that key — imported auto ciphertext only decrypts on the same browser profile.
- **Review-before-save Profile:** Capture queues learn candidates into encrypted `pendingReviews`. Values enter a profile only after `ACCEPT_PENDING_REVIEW` (in-page popup or Options tooling). Long free-text bios stay draft-only.
- **Local backups:** `EXPORT_BACKUP` / `IMPORT_BACKUP` move encrypted blobs as JSON (`formatVersion` 3; v2 import supported). Passphrase exports include `salt`, `iterations`, and `verifier` so unlock works after import. Import **replaces** vault stores after an Options confirm — there is no cloud sync and no `downloads` permission.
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
