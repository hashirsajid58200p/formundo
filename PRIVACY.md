# Privacy Policy — FormUndo

**Effective Date:** December 17, 2026  
**Extension:** FormUndo — Restore Lost Forms & Encrypted Drafts  
**Developer:** Hashir Sajid  
**Source Code:** https://github.com/hashirsajid58200p/formundo

---

## Summary

**FormUndo collects zero user data and makes zero network requests.** Everything runs 100% locally inside your browser, enforced by Manifest V3 Content Security Policy (`connect-src 'none'`). There are no accounts, no analytics, no telemetry, no cloud sync, and no external servers.

---

## 1. Data We Do Not Collect

FormUndo does **not** collect, transmit, store remotely, sell, or share any of the following:

- Form drafts, rich-text content, or saved profile fields
- Browsing history or visited URLs
- Personal information, IP addresses, or device identifiers
- Usage analytics, crash reports, or telemetry events
- Cookies, authentication tokens, passwords, payment cards, or OTP codes

---

## 2. Local Encrypted Storage Only

All data saved by FormUndo stays strictly on your device inside your browser's local IndexedDB (`formundo-db`) and `storage.local` API, encrypted at rest with **AES-256-GCM** (unique 96-bit IV per write):

- **Page Drafts:** Non-sensitive text inputs, textareas, selects, ARIA comboboxes, and rich-text composers saved to recover accidental wipes, crashes, or reloads.
- **Review-Before-Save Profiles:** Optional local autofill fields (such as name, email, links) that are queued for your explicit confirmation before saving — never written silently.
- **Preferences & Exclusions:** Retention period, per-site pause/block lists, and optional PBKDF2-HMAC-SHA256 (310,000 iterations) Passphrase Vault Lock metadata.

### Hard Sensitive-Data Exclusions
FormUndo automatically skips and never captures:
- Password fields (`type="password"`, password-manager ignore attributes)
- OTP / 2FA / verification codes
- Credit/debit card numbers (Luhn-validated), CVV/CVC, and expiration fields
- SSN, IBAN, private keys, and API tokens
- Search boxes and sensitive login/checkout/banking URLs

You can inspect, delete individual fields/pages, clear your profile, export/import encrypted local JSON backups, or wipe all drafts anytime from **FormUndo Settings**. Uninstalling the extension removes all local storage automatically.

---

## 3. Permissions Explained

FormUndo requests only the minimum permissions required for local form recovery and autofill:

| Permission | Purpose |
| :--- | :--- |
| `storage` | Saves your local preferences, exclusion lists, and optional vault lock verifier on your device. |
| `unlimitedStorage` | Stores AES-256-GCM encrypted form snapshots and version history locally in IndexedDB without premature eviction. |
| `tabs` | Matches the active tab URL to its local saved drafts and updates the toolbar badge count for the current page. |
| `contextMenus` | Adds the optional right-click menu item to open FormUndo's recovery drawer on the current page. |
| `alarms` | Runs local hourly retention cleanup to purge expired drafts automatically. |
| `http://*/*` & `https://*/*` | Captures non-sensitive form drafts locally on webpages you visit and restores/autofills fields when you click Restore or Fill. |

---

## 4. Third-Party Services & Remote Code

- FormUndo contains **zero third-party SDKs, trackers, or external API calls** (`connect-src 'none'`).
- All code, icons, and classification rules are packaged directly inside the extension bundle; no remote code is ever downloaded or executed.
- Optional support and social links inside the extension (Patreon, X, Discord, GitHub) simply open those websites in a new browser tab when clicked and never transmit data from FormUndo.

---

## 5. Contact

If you have questions about privacy or security, please open an issue at:  
https://github.com/hashirsajid58200p/formundo/issues
