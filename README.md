<p align="center">
  <img src="./public/icons/icon-128.png" width="84" height="84" alt="FormUndo logo" />
</p>

<h1 align="center">FormUndo: Form Saver, Autofill &amp; Form Recovery</h1>

<p align="center">
  Never retype a form again. Recover lost answers and fill your saved links in one click. Stored in your own space — local-first Manifest V3 extension (Chrome &amp; Firefox) with <strong>AES-256-GCM encryption</strong>, <strong>accidental-wipe protection</strong>, <strong>Shadow DOM &amp; React/Lexical recovery</strong>, and <strong>optional end-to-end encrypted personal cloud sync</strong>.
</p>

<p align="center">
  <a href="https://formundo.xyz"><img src="https://img.shields.io/badge/Website-formundo.xyz-F95C4B?style=flat-square" alt="Website formundo.xyz" /></a>
  <img src="https://img.shields.io/badge/version-v1.1.0-F95C4B?style=flat-square" alt="Version v1.1.0" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-000000?style=flat-square" alt="License MIT" /></a>
  <img src="https://img.shields.io/badge/Manifest-V3%20(Chrome%20%26%20Firefox)-000000?style=flat-square" alt="Manifest V3" />
  <a href="./PRIVACY.md"><img src="https://img.shields.io/badge/Privacy-Zero%20Data%20Collected-F95C4B?style=flat-square" alt="Privacy Policy" /></a>
</p>

<p align="center">
  <a href="https://formundo.xyz"><img src="https://img.shields.io/badge/Website-formundo.xyz-F95C4B?style=for-the-badge&logo=google-chrome&logoColor=white" alt="Visit formundo.xyz" /></a>
  <a href="https://www.patreon.com/c/HashirSajid"><img src="https://img.shields.io/badge/Buy%20Me%20Time-Patreon-FF424D?style=for-the-badge&logo=patreon&logoColor=white" alt="Buy me time on Patreon" /></a>
  <a href="https://x.com/hs58200p"><img src="https://img.shields.io/badge/Follow%20on%20X-%40hs58200p-000000?style=for-the-badge&logo=x&logoColor=white" alt="Follow on X" /></a>
  <a href="https://discord.com/users/1348037205976940547"><img src="https://img.shields.io/badge/Discord-Connect-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

---

## Screenshots

| Quick Control Popup | Encrypted Drafts Explorer |
| :---: | :---: |
| <img src="./docs/screenshots/popup-overview.png" width="320" alt="FormUndo v1.1 toolbar popup with saved sites, quick restore, Buy me time support card, and Report Issue" /> | <img src="./docs/screenshots/options-drafts.png" alt="FormUndo domain-grouped Drafts explorer with Pre-Wipe Shield badges and 1-click copy" /> |
| *Saved sites, quick restore, per-site controls, and Report Issue.* | *Domain-grouped encrypted draft history with Pre-Wipe badges and instant copy.* |

| Multi-Person Profile &amp; Autofill | Security, Passphrase Lock &amp; Encrypted Backup |
| :---: | :---: |
| <img src="./docs/screenshots/options-profile.png" alt="FormUndo multi-person local profile manager" /> | <img src="./docs/screenshots/options-security.png" alt="FormUndo PBKDF2 passphrase lock and local encrypted JSON backup" /> |
| *Review-before-save local profiles with multi-person switcher and format-aware link autofill.* | *Optional PBKDF2-HMAC-SHA256 (310,000 iterations) vault lock &amp; encrypted JSON export/import.* |

---

## Features

- **Encrypted page drafts** with 1.2s debounce, ~2s max-wait while typing, pre-submit flush, and Pre-Wipe Shield
- **Reload / SPA recovery** for late-rendered fields, `pushState` step transitions, and ARIA comboboxes
- **Review-before-save Profile** — learn candidates queue into `pendingReviews`; in-page popup confirms before writing
- **Multi-person profiles** with email/name identity anchors and Options people switcher
- **Link normalization** (LinkedIn / GitHub / X / website) on accept + target-aware autofill formats
- **Local backup export/import** (`formatVersion` 2 & 3) — no `downloads` permission; file picker + confirm replace
- **Optional Personal Cloud Sync (E2EE)** — store one `PBKDF2` + `AES-256-GCM` encrypted backup in your own Google Drive (`drive.appdata`), Dropbox (`/Apps/FormUndo`), or WebDAV account so deleting the browser or switching devices restores automatically ([setup guide](./docs/CLOUD_SYNC_SETUP.md))
- **Quiet by default** — zero floating webpage widgets while typing; clean toolbar badge + `Alt+Shift+R` Time Machine

---

## Why FormUndo Exists

Browser crashes, expired SSO sessions, accidental `Ctrl+A` → `Backspace`, and SPA route resets silently destroy hours of writing in job portals, issue trackers, and rich-text composers. Existing recovery extensions break on modern web stacks:

| Hard Engineering Problem | Why Naive Extensions Break | How FormUndo Solves It |
| :--- | :--- | :--- |
| **React / Next.js Controlled Inputs** | Assigning `el.value = ...` is silently overwritten by React's internal value tracker. | Calls native prototype setters (`HTMLInputElement`/`HTMLTextAreaElement`/`HTMLSelectElement`), resets `_valueTracker`, and dispatches bubbling/composed `InputEvent` + `change`. |
| **Lexical / ProseMirror / TipTap / Slate (`contenteditable`)** | Mutating `innerHTML` desyncs editor AST models and breaks undo history. | Focuses + selects range and dispatches a synthetic `ClipboardEvent("paste", { clipboardData })` so the editor's native paste pipeline updates its AST cleanly, with `execCommand("insertText")` and `textContent` fallbacks. |
| **Shadow DOM Web Components** | `document.querySelectorAll` cannot see inside open shadow roots (Workday, Greenhouse, Stripe). | Capture-phase `composedPath()[0]` event listeners + recursive `shadowRoot` walker for whole-form matching and restoration. |
| **Dynamic Regenerated IDs** | Job portals randomize `id="input-4812"` on every reload. | Semantic multi-signal field fingerprinting (`canonicalUrl` + associated `<label>`/`aria-label` + `placeholder` + `name` + Shadow DOM host path + ordinal index). |
| **Accidental Draft Wipes** | Debounced autosave misses sudden `Ctrl+A` → `Backspace` before the timer fires. | **Pre-Wipe Shield** detects `>35%` text drops on `≥80`-character drafts and freezes an immediate `"pre-wipe"` snapshot before deletion. |
| **SPA / late DOM / custom dropdowns** | One-shot reload checks and `<input>`-only trackers miss Workday-style flows. | MutationObserver + `history.pushState` hooks, pre-submit flush, and ARIA `role="combobox"` capture/restore. |

---

## Architecture

```mermaid
flowchart LR
  A["Web Page / SPA / Shadow DOM"] -->|"Capture-phase listeners"| B["formTracker.ts\ndebounce + max-wait + Pre-Wipe + submit flush"]
  B -->|"Hard exclusions"| C["sensitiveGuard.ts"]
  B -->|"Semantic ID"| D["fingerprint.ts"]
  D -->|"Typed messages"| E["background.ts"]
  E -->|"AES-256-GCM + PBKDF2"| F["db.ts IndexedDB v3\nsnapshots · profiles · pendingReviews"]
  F -->|"Decrypt on unlock"| G["TimeMachineOverlay\nreload · autofill · review popup"]
  F -->|"Options"| H["Vault Explorer · People · Backup import"]
  G -->|"Native setter + paste"| I["restoreEngine.ts"]
```

Vault schema and migration notes: [docs/data-model.md](./docs/data-model.md). Phase write-ups: [docs/phases/](./docs/phases/).

---

## Security &amp; Privacy Architecture

- **No FormUndo Servers or Telemetry:** Zero analytics, zero crash reporting, and no FormUndo backend servers. Zero network requests are made unless you explicitly enable optional Personal Cloud Sync — and then requests go **only** to the personal storage provider you chose (Google Drive `drive.appdata`, Dropbox `/Apps/FormUndo`, or your WebDAV server).
- **Encrypted at Rest (IndexedDB v3):** Snapshots, profile entries, and pending reviews are AES-256-GCM encrypted with a unique 96-bit IV per write.
- **Honest Local Key Model:** Without a passphrase, the local auto-generated encryption key is stored alongside your local vault data in your browser (`storage.local`). That protects against casual inspection of IndexedDB files, **not** against someone with full access to your browser profile. Enable **Passphrase Vault Lock** (PBKDF2-HMAC-SHA256, 310,000 iterations, random 128-bit salt) to remove the key from disk so it exists only in ephemeral `storage.session` while unlocked.
- **Hostile-Page Hardening:** In-page UI runs inside a **closed Shadow DOM** (`mode: 'closed'`), ignores untrusted synthetic clicks (`isTrusted === false`), and refuses to fill hidden, offscreen, or zero-opacity fields.
- **Review-before-save Profile:** Capture never silently writes the profile; pending items persist across page navigation and appear on the next page, in the toolbar popup, and in Settings until you save or discard them.
- **Local backups:** Export/import encrypted JSON (`formatVersion` 3, with v2 import compat). Passphrase backups include salt/iterations/verifier; auto-mode ciphertext only decrypts on the same device.
- **Hard Sensitive-Field Exclusions:** Never captures passwords, OTP/2FA, payment cards (Luhn), SSN/IBAN, private keys, API tokens, or search boxes.

See [SECURITY.md](./SECURITY.md) for the full threat model and [PRIVACY.md](./PRIVACY.md) for our zero-collection privacy policy.

### Permissions Explained

| Permission | Purpose |
| :--- | :--- |
| `storage` | Saves local preferences, per-site exclusions, and optional passphrase lock verifier. |
| `unlimitedStorage` | Stores AES-256-GCM encrypted drafts and version history locally in IndexedDB. |
| `activeTab` | Reads the active tab's URL only when you open the toolbar popup or trigger an action (no broad `tabs` browsing-history permission). |
| `contextMenus` | Adds the right-click menu item to open FormUndo's recovery drawer on the current page. |
| `alarms` | Runs local retention cleanup to purge expired drafts automatically and schedules optional background cloud sync. |
| `identity` *(optional)* | Requested only when you connect Google Drive or Dropbox for personal E2EE cloud sync. |
| Cloud API hosts *(optional)* | Narrowly scoped to `googleapis.com` and `dropboxapi.com`, requested only when you connect that provider. |
| `http://*/*` &amp; `https://*/*` | Captures non-sensitive drafts locally and restores/autofills visible fields only after a real user click. |

---

## Tech Stack

- **Extension Framework:** [WXT](https://wxt.dev) (Manifest V3 for Chrome &amp; Firefox)
- **Language &amp; UI:** Strict TypeScript 5.8, React 19, isolated Shadow DOM overlay, crisp light theme with Iconify icons
- **Crypto &amp; Storage:** WebCrypto (`AES-256-GCM`, `PBKDF2`), IndexedDB v3, `storage.local` / `storage.session`
- **Testing:** Vitest + `happy-dom` + `fake-indexeddb` (61 unit tests) &amp; Playwright Chromium MV3 (15 E2E tests, baseline B1–B9)

---

## Quick Start

```bash
# Install dependencies
npm install

# Run strict typecheck & unit test suite
npm run typecheck
npm test

# Build production MV3 bundles
npm run build           # Chrome MV3 -> .output/chrome-mv3
npm run build:firefox   # Firefox MV3 -> .output/firefox-mv3

# Create distributable .zip extension packages
npm run zip             # Chrome MV3 zip -> .output/formundo-1.0.0-chrome.zip
npm run zip:firefox     # Firefox MV3 zip -> .output/formundo-1.0.0-firefox.zip

# Run real-browser Playwright E2E suite against unpacked Chrome MV3
npm run test:e2e
```

### Load Unpacked in Chrome / Brave / Edge
1. Run `npm run build` (or download a Chrome MV3 zip from [Releases](https://github.com/hashirsajid58200p/formundo/releases) when published).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.
4. Press `Alt+Shift+R` on any page with saved drafts to open the FormUndo drawer.

### Load Temporary Add-on in Firefox
1. Run `npm run build:firefox`.
2. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `.output/firefox-mv3/manifest.json`.

---

## Project Structure

```text
├── docs/
│   ├── data-model.md               # IndexedDB v3 schema, migration, backup format
│   ├── phases/                     # Phase 0–8 implementation notes
│   └── screenshots/                # Live Chromium MV3 screenshots
├── public/icons/                   # 16–128px PNG mascot icons, tab mascots & Patreon banner
├── src/
│   ├── core/
│   │   ├── types.ts                # Domain + encrypted record interfaces
│   │   ├── sensitiveGuard.ts       # Hard exclusions + Luhn/SSN/IBAN/secret checks
│   │   ├── fingerprint.ts          # Semantic fingerprinting + Shadow DOM walker
│   │   ├── crypto.ts               # AES-256-GCM + PBKDF2 verifier
│   │   ├── db.ts                   # IndexedDB v3 vault (snapshots, profiles, pending)
│   │   ├── backup.ts               # Parse/normalize backup JSON v2/v3
│   │   ├── normalizer.ts           # Link/email/phone normalize + target format
│   │   ├── semanticClassifier.ts   # Field classification + profile suggestions
│   │   ├── restoreEngine.ts        # React setter + paste + combobox restore
│   │   ├── storage.ts              # Config, lock lifecycle, backup key meta
│   │   ├── messages.ts             # Typed extension message protocol
│   │   └── diff.ts                 # Word-level LCS diff
│   ├── capture/
│   │   └── formTracker.ts          # Debounce, max-wait, Pre-Wipe, submit flush, combobox
│   ├── ui/
│   │   ├── theme.css               # Light & Dark design tokens
│   │   ├── Icons.tsx
│   │   └── TimeMachineOverlay.tsx  # Drawer, reload/autofill prompts, review popup
│   └── entrypoints/
│       ├── background.ts           # SW: DB bridge, badge, backup import/export
│       ├── capture.content.ts      # Content script + SPA/late-DOM hooks
│       ├── popup/
│       └── options/                # Vault Explorer, People, Security, backup import
├── tests/
│   ├── unit/
│   └── e2e/                        # Playwright MV3 + job/link/profile fixtures
├── LICENSE
├── PRIVACY.md
└── SECURITY.md
```

---

## Support &amp; Follow

FormUndo is 100% free and open source with zero tracking. If it saves your work, you can support development on [Patreon](https://www.patreon.com/c/HashirSajid) or follow on [X](https://x.com/hs58200p), [Discord](https://discord.com/users/1348037205976940547), and [GitHub](https://github.com/hashirsajid58200p).

## License

Released under the [MIT License](./LICENSE) — Copyright (c) 2026 Hashir Sajid.
