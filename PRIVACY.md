# Privacy Policy — FormUndo

**Effective Date:** December 25, 2026  
**Extension:** FormUndo: Form Saver, Autofill & Form Recovery  
**Developer:** Hashir Sajid  
**Source Code:** https://github.com/hashirsajid58200p/formundo

---

## Summary

**FormUndo collects zero user data and operates 100% locally by default.** There are no FormUndo accounts, no analytics, no telemetry, and no FormUndo backend servers. If you explicitly opt into **Personal Cloud Sync**, FormUndo encrypts your vault end-to-end (`PBKDF2-HMAC-SHA256` 310,000 iterations + `AES-256-GCM`) locally before writing a single encrypted file (`formundo-vault.enc.json`) to **your own** Google Drive hidden app folder (`drive.appdata`), Dropbox App Folder (`/Apps/FormUndo`), or personal WebDAV folder.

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

- **Honest Local Key Model:** Without a passphrase enabled, the auto-generated encryption key is stored alongside your local vault data in your browser (`storage.local`). Enabling **Passphrase Vault Lock** derives the key from your passphrase using PBKDF2-HMAC-SHA256 (310,000 iterations) so the key is never stored on disk.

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
| `activeTab` | Matches the active tab URL to its local saved drafts only when you open the popup or invoke an action (FormUndo does **not** request the broad `tabs` permission). |
| `contextMenus` | Adds the optional right-click menu item to open FormUndo's recovery drawer on the current page. |
| `alarms` | Runs local hourly retention cleanup to purge expired drafts automatically and triggers background cloud sync only when you opt in. |
| `identity` *(optional)* | Requested only when you click Connect Google Drive or Connect Dropbox to authenticate with your own personal cloud account. |
| Cloud API hosts *(optional)* | Narrowly scoped to `https://www.googleapis.com/*`, `https://oauth2.googleapis.com/*`, `https://api.dropboxapi.com/*`, and `https://content.dropboxapi.com/*` — requested only when you connect that provider to read/write your encrypted `formundo-vault.enc.json` file. |
| `http://*/*` & `https://*/*` | Captures non-sensitive form drafts locally on webpages you visit and restores/autofills visible fields only after a real user click. |

---

## 4. Third-Party Services & Remote Code

- FormUndo contains **zero third-party analytics SDKs, trackers, or FormUndo backend servers**.
- Zero network requests are made unless you explicitly enable **Personal Cloud Sync** in Security settings, in which case requests go **only** to your chosen personal cloud storage provider (`drive.appdata`, Dropbox App Folder, or your WebDAV server) carrying AES-256-GCM encrypted ciphertext.
- All code, icons, and classification rules are packaged directly inside the extension bundle; no remote code is ever downloaded or executed.
- Optional support and social links inside the extension (Patreon, X, Discord, GitHub) simply open those websites in a new browser tab when clicked and never transmit data from FormUndo.

---

## 5. Contact

If you have questions about privacy or security, please open an issue at:  
https://github.com/hashirsajid58200p/formundo/issues
