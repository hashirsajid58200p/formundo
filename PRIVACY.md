# Privacy Policy — FormUndo

**Effective Date:** December 26, 2026  
**Extension:** FormUndo: Form Saver, Autofill & Form Recovery  
**Developer:** Hashir Sajid  
**Website:** https://formundo.xyz  
**Source Code:** https://github.com/hashirsajid58200p/formundo

---

## Summary

**FormUndo collects zero user data on any FormUndo server and operates 100% locally by default.** There are no FormUndo accounts, no analytics, no crash trackers, and no telemetry. FormUndo stays paused after installation until you review the in-extension Data Handling disclosure and explicitly agree to turn it on.

If you explicitly opt into **Personal Cloud Sync**, FormUndo encrypts your vault end-to-end (`PBKDF2-HMAC-SHA256` 310,000 iterations + `AES-256-GCM`) locally before writing a single encrypted file (`formundo-vault.enc.json`) to **your own** Google Drive hidden app folder (`drive.appdata`), Dropbox App Folder (`/Apps/FormUndo`), or personal WebDAV folder.

---

## 1. Agreement Before Collection

When you first install FormUndo, form capture and profile suggestions remain **off** until you review what data FormUndo handles inside the extension (Popup or Settings) and click **"I agree — enable FormUndo"**. You can pause, block individual websites (**Never on this site**), or wipe all stored data at any time.

---

## 2. Data We Do Not Collect

FormUndo does **not** collect, transmit to FormUndo servers, sell, or share any of the following:

- Form drafts, long answers, or saved profile details
- Browsing history or visited URLs
- Personal information, IP addresses, or device identifiers
- Usage analytics, crash reports, or telemetry events
- Cookies, authentication tokens, passwords, payment cards, OTP / 2FA codes, or national IDs (including CNIC)

---

## 3. What Stays Locally on Your Device

All saved items remain strictly inside your browser's local `IndexedDB` (`formundo-db`) and `storage.local`, encrypted at rest with **AES-256-GCM** (unique 96-bit IV per write):

- **Honest Local Key Model:** Without a passphrase enabled, the auto-generated local encryption key is stored alongside your local vault data in your browser (`storage.local`). Enabling **Passphrase Lock** derives the key from your passphrase using `PBKDF2-HMAC-SHA256` (310,000 iterations) into ephemeral session memory only, so the key is never stored on disk.
- **Temporary Drafts (Long Answers Only):** Saved only for long answers (30+ characters) typed into real forms (such as job applications or multi-field forms). Drafts expire automatically after **3 days** by default (configurable to 1, 2, 3, 7, 30 days, or a custom window, with per-site overrides) and are never moved into your Profile or reused on other websites.
- **Permanent Personal Profile (Review Before Save):** Limited to a fixed 16-field personal catalog (name, father's name, mother's name, date of birth, email, phone, and personal social/portfolio links). Items are queued for your explicit confirmation (tick box) before saving — never saved silently. Unanswered pending items are automatically discarded after 24 hours.
- **Preferences & Exclusions:** Draft retention window, per-site **Never on this site** / **Always help on this site** rules, and optional Passphrase Lock metadata.

### Hard-Excluded Surfaces & Sensitive Data (Never Saved)
Even if you enable **Always help on this site**, FormUndo's security boundary **never** captures:
- Password inputs (`type="password"`, `autocomplete="current-password"` / `"new-password"`)
- One-time passcodes (OTP / 2FA / verification screens, split one-digit boxes, and `"code sent"` steps)
- Credit/debit card numbers (attribute and Luhn checks), CVV/CVC, and expiry fields
- National IDs (including CNIC `00000-0000000-0` / SSN), passport numbers, bank accounts, IBANs, private keys, and API tokens
- AI chat apps, search engines, webmail, messaging apps, banking sites, code editors, and plain-text search/composer widgets (off by default)

You can inspect every saved item under **What's saved**, see **"Why was this saved?"** on every entry, click **"Wrong field"** to delete and block a field, export/import encrypted local backups, or use **Delete everything** at any time.

---

## 4. Google API Services User Data Policy — Limited Use Disclosure

If you choose to connect **Google Drive** for Personal Cloud Sync:

- FormUndo requests only the single non-sensitive scope `https://www.googleapis.com/auth/drive.appdata`. This scope grants access **exclusively** to FormUndo's own hidden app folder inside your Google Drive and cannot read, list, modify, or delete any of your other Google Drive files.
- Only one end-to-end encrypted ciphertext file (`formundo-vault.enc.json`) is stored there. Your Sync Passphrase and Recovery Key never leave your browser.
- Uninstalling FormUndo or your browser does **not** delete the encrypted backup in your Google Drive so you can restore it after reinstalling. Deleting FormUndo's app data inside your Google Drive settings permanently deletes the cloud copy.
- **Limited Use Requirement:** FormUndo's use and transfer to any other app of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

---

## 5. Optional Pro License Verification

FormUndo's local draft recovery and primary personal profile are free. When optional paid **Pro** licensing is enabled through an external Merchant of Record, activating a Pro license key sends **only** the license key to that external payment provider's single verification endpoint to confirm license validity. No drafts, profile fields, URLs, or usage telemetry are ever sent.

---

## 6. Permissions Explained

| Permission | Purpose |
| :--- | :--- |
| `storage` | Saves your local preferences, consent state, site rules, and optional vault lock verifier on your device. |
| `unlimitedStorage` | Stores AES-256-GCM encrypted temporary drafts and profile items locally in IndexedDB without premature browser eviction. |
| `activeTab` | Matches the active tab URL to local saved drafts only when you open the popup or trigger an action (FormUndo does **not** request the broad `tabs` permission). |
| `contextMenus` | Provides the right-click **Restore lost form with FormUndo** and **Save this to my profile** menu items. |
| `alarms` | Runs local hourly cleanup to purge expired drafts and pending reviews automatically, and triggers debounced cloud sync (~1 minute after edits) only if you opted into sync. |
| `identity` *(optional)* | Requested only when you click Connect Google Drive or Connect Dropbox to authenticate with your own cloud account. |
| Cloud API hosts *(optional)* | Narrowly scoped to `https://www.googleapis.com/*`, `https://oauth2.googleapis.com/*`, `https://api.dropboxapi.com/*`, and `https://content.dropboxapi.com/*` — requested only when you connect that provider. |
| `http://*/*` & `https://*/*` | Runs Smart Capture locally on real forms (after you agree) and fills visible fields only after a real user click. |

---

## 7. Contact

If you have questions about privacy, security, or data deletion, open an issue at:  
https://github.com/hashirsajid58200p/formundo/issues
