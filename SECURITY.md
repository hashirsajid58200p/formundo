# Security Policy

## Local-First Security Architecture

FormUndo is designed to run **100% locally** inside your browser with zero external network access:

- **Strict CSP (`connect-src 'none'`):** Extension pages block all outbound HTTP, WebSocket, and telemetry requests at the browser Manifest V3 CSP layer (`wxt.config.ts`).
- **Encryption at Rest (AES-256-GCM):** Every captured form/field snapshot payload in IndexedDB is encrypted via WebCrypto `AES-256-GCM` (`src/core/crypto.ts`) using a unique random 96-bit IV per write.
- **Optional Passphrase Vault Lock:** When enabled, the encryption key is derived via **PBKDF2-HMAC-SHA256 (310,000 iterations)** with a random 128-bit salt (`PBKDF2_ITERATIONS = 310_000`). The unlocked session key lives only in ephemeral `browser.storage.session` and clears automatically on browser exit or auto-lock timeout.
- **Hard Sensitive-Field Exclusions (`src/core/sensitiveGuard.ts`):** FormUndo refuses to capture `password`, `hidden`, `file`, `autocomplete="cc-*"`, CVV/CVC, OTP/2FA fields, Luhn-valid payment card numbers, SSNs, IBANs, private keys, API tokens, and search boxes.

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` | Yes |

## Reporting a Vulnerability

If you discover a security issue (for example, a bypass in `sensitiveGuard.ts`, a cryptographic flaw in `crypto.ts`, or an extension privilege boundary bug):

1. Please **do not** open a public issue with exploit details.
2. Report privately via GitHub Security Advisories on [`hashirsajid58200p/Rock-Paper-Scissors`](https://github.com/hashirsajid58200p/Rock-Paper-Scissors/security/advisories) or contact the maintainer directly.
3. Include reproduction steps, browser/version, and impact so a fix can be verified and released promptly.
