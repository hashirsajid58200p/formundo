# FormUndo — Store Listing Kit (Chrome Web Store, Edge Add-ons, Firefox AMO)

---

## Title & Short Summary

- **Store Title:** `FormUndo: Form Saver, Autofill & Form Recovery`
- **Short Summary (132 chars max):**
  `Never retype a form again. Recover lost answers and fill your saved links in one click. Stored in your own space.` *(113 chars)*
- **Category:** Productivity
- **Homepage URL:** `https://formundo.app/`
- **Privacy Policy URL:** `https://formundo.app/privacy`
- **Support URL:** `https://formundo.app/support`
- **Permissions Page:** `https://formundo.app/permissions`

---

## Full Store Description

**That long answer is still here.**

You spend twenty minutes writing a job application, support ticket, or detailed reply — then the tab reloads, the session times out, or a form resets blank. FormUndo is a quiet **form saver**, **form recovery** vault, and one-click link **autofill** extension built so you never retype a form again and never lose what you typed.

### What FormUndo does
- **Smart local form recovery:** Saves long answers (30+ characters) on real forms locally on your device with AES-256-GCM encryption — including inside job-board iframes and single-page apps — while staying off by default on AI chats, search boxes, webmail, messaging apps, banking sites, and code editors.
- **Quiet by design:** Nothing floats on your screen when there is nothing to offer. After a reload, one compact bar appears beside the first empty field (`Restore` / `Dismiss` / `Never on this site`). On empty recognised fields, a small icon appears only when FormUndo has a matching draft or saved link, and disappears the moment you type or blur.
- **One-click personal profile autofill:** Fixed 16-field personal catalog (name, father's name, mother's name, date of birth with smart format detection, email, phone, LinkedIn, GitHub, Instagram, Discord, Facebook, X, and portfolio) — even on a page with just one field — with right-click "Save this to my profile" for intentional additions.
- **Save only what you tick:** Submitted details queue for your explicit confirmation in a 12-second save sheet (unanswered items wait in the toolbar popup for 24 hours, then auto-discard). Every item shows "Why was this saved?" and a "Wrong field" button.
- **Agreement before collection:** Stays paused after installation until you review the in-extension disclosure and click "I agree — enable FormUndo".
- **Temporary drafts, permanent links:** Drafts expire automatically (3 days by default, customizable to 1, 2, 3, 7, 30 days, custom values, or per-site rules). Saved Profile links stay until you edit or delete them.
- **What is saved about me:** Inspect every stored field, draft expiry date, and site rule in plain English, search drafts with full version history and one-click copy, or wipe everything in two clicks.

### Stored in your own space (Zero FormUndo servers)
- **Local first:** Encrypted locally in browser `IndexedDB` with AES-256-GCM. Without a vault passphrase, the local key lives alongside browser data (`storage.local`); turn on Passphrase Lock to derive the key into session memory only.
- **Optional personal cloud sync:** Connect your own Google Drive hidden app folder (`drive.appdata` — FormUndo cannot see any other Drive files), encrypted end-to-end with your Sync Passphrase and a one-time Recovery Key so reinstalling never loses your data.
- **Sensitive fields hard-blocked:** Passwords, OTP / 2FA verification codes and split digit boxes, payment cards (including Luhn detection), CVV, national IDs (including CNIC and SSN), IBANs, API keys, AI chats, search engines, and login or checkout pages are never saved.
- **Google API Limited Use:** FormUndo's use and transfer to any other app of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.

---

## Screenshots Ready for Store Upload (1280×800 @ 2x)

All screenshots are captured from real Chromium builds with worldwide neutral data:
1. `website/public/images/quiet/03-inline-reload-bar.png` — One-line reload recovery bar beside the first field (`That long answer is still here`).
2. `website/public/images/quiet/02-focused-field-icon.png` — Focused-field single-field link suggestion icon (quiet UI).
3. `website/public/images/quiet/04-post-submit-save-sheet.png` — Tick-to-save 12-second post-submit sheet.
4. `website/public/images/options-drafts.png` — Encrypted Drafts Explorer with word diff & expiry countdown.
5. `website/public/images/options-mydata.png` — `"What is saved about me"` transparency ledger.
6. `website/public/images/options-security.png` — Optional Google Drive `drive.appdata` E2EE sync & Passphrase Lock.

---

## Reviewer Permission Justifications (Copy/Paste for Store Submission)

- **Single Purpose Description:** FormUndo saves non-sensitive web form drafts locally so users can recover lost answers after reloads or wipes, and fills user-approved profile links on click.
- **`storage`:** Stores user preferences (retention window, per-site rules, blocked domains) and local vault metadata.
- **`unlimitedStorage`:** Stores AES-256-GCM encrypted form snapshots and version history in local IndexedDB without hitting small extension quotas.
- **`activeTab`:** Reads the active tab URL only when the user clicks the toolbar popup, enabling one-click restore, autofill, or "Never on this site".
- **`contextMenus`:** Provides the right-click menu entry "Restore lost form with FormUndo".
- **`alarms`:** Runs hourly cleanup of expired temporary drafts and optional ~1-minute debounced cloud sync when enabled by the user.
- **Optional `identity` & Google/Dropbox host permissions:** Requested strictly at runtime when the user explicitly clicks Connect Google Drive (or Dropbox under Advanced) to store one end-to-end encrypted vault file in their own hidden app folder (`drive.appdata`).
- **Host / Content Script (`http://*/*`, `https://*/*`):** Required to capture non-sensitive drafts as users type across websites (including job-board iframes) and restore fields upon explicit user click. Runs lazily with zero overlay DOM on pages without forms; never reads passwords, cards, OTPs, or login/checkout pages; runs inside a closed Shadow DOM rejecting untrusted page clicks.
- **Remote Code:** None. All scripts are bundled in the extension package (`script-src 'self'`).

---

## Honest Review Policy

- FormUndo never rewards, gates features behind, or incentivizes reviews.
- Users who find FormUndo useful are invited plainly on the website Support page and closing section to leave an honest store review.
