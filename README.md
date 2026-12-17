<p align="center">
  <img src="./public/icons/icon-128.png" width="84" height="84" alt="FormUndo logo" />
</p>

<h1 align="center">FormUndo — Restore Lost Forms &amp; Encrypted Drafts</h1>

<p align="center">
  Local-first Manifest V3 browser extension (Chrome &amp; Firefox) that continuously snapshots web forms and rich-text drafts with <strong>AES-256-GCM encryption</strong>, <strong>accidental-wipe protection</strong>, <strong>Shadow DOM &amp; React/Lexical recovery</strong>, and <strong>zero network access</strong>.
</p>

<p align="center">
  <a href="https://github.com/hashirsajid58200p/formundo"><img src="https://img.shields.io/badge/repo-formundo-225BFF?style=flat-square" alt="formundo repository" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-10B981?style=flat-square" alt="License MIT" /></a>
  <img src="https://img.shields.io/badge/version-1.0.0-225BFF?style=flat-square" alt="Version 1.0.0" />
  <img src="https://img.shields.io/badge/Manifest-V3%20(Chrome%20%26%20Firefox)-3D87FF?style=flat-square" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Network-connect--src%20'none'-111112?style=flat-square" alt="Zero Network Access" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111112" alt="React 19" />
  <img src="https://img.shields.io/badge/WXT-0.20-1F1F22?style=flat-square" alt="WXT" />
</p>

---

## Screenshots

| In-Page TimeMachine Drawer (Shadow DOM `<dialog>`) | Vault Explorer (Astryx Dark Theme) |
| :---: | :---: |
| <img src="./docs/screenshots/timemachine-drawer.png" alt="FormUndo TimeMachine overlay drawer restoring fields while excluding passwords and card numbers" /> | <img src="./docs/screenshots/vault-explorer-dark.png" alt="FormUndo Vault Explorer in dark theme" /> |
| *Floating recovery drawer (`Alt+Shift+R`) with field version tabs and 1-click full-form restore.* | *Searchable encrypted draft timeline across all protected pages and rich-text editors.* |

| Vault Explorer (Astryx Light Theme) | Security, Passphrase Lock &amp; Zero-Leak Controls |
| :---: | :---: |
| <img src="./docs/screenshots/vault-explorer-light.png" alt="FormUndo Vault Explorer in light theme" /> | <img src="./docs/screenshots/security-lock-dark.png" alt="FormUndo PBKDF2 passphrase vault lock and hard exclusion rules" /> |
| *Warm cream light theme with full snapshot inspection and one-click copy.* | *Optional PBKDF2-HMAC-SHA256 (310,000 iterations) vault lock &amp; encrypted JSON export/import.* |

---

## Features

- **Encrypted page drafts** with 1.2s debounce, ~2s max-wait while typing, pre-submit flush, and Pre-Wipe Shield
- **Reload / SPA recovery** for late-rendered fields, `pushState` step transitions, and ARIA comboboxes
- **Review-before-save Profile** — learn candidates queue into `pendingReviews`; in-page popup confirms before writing
- **Multi-person profiles** with email/name identity anchors and Options people switcher
- **Link normalization** (LinkedIn / GitHub / X / website) on accept + target-aware autofill formats
- **Local backup export/import** (`formatVersion` 2 & 3) — no `downloads` permission; file picker + confirm replace
- **Zero network** — Manifest V3 CSP `connect-src 'none'`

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

- **Zero Network Access:** Enforced by Manifest V3 CSP (`connect-src 'none'`). Zero telemetry, zero cloud sync, zero external requests.
- **Encrypted at Rest (IndexedDB v3):** Snapshots, profile entries, and pending reviews are AES-256-GCM encrypted with a unique 96-bit IV per write.
- **Optional Passphrase Vault Lock:** PBKDF2-HMAC-SHA256 (310,000 iterations), random 128-bit salt, verifier blob; session key only in ephemeral `storage.session`.
- **Review-before-save Profile:** Capture never silently writes the profile; users confirm via `dv-review-popup` or dismiss.
- **Local backups:** Export/import encrypted JSON (`formatVersion` 3, with v2 import compat). Passphrase backups include salt/iterations/verifier; auto-mode ciphertext only decrypts on the same device.
- **Hard Sensitive-Field Exclusions:** Never captures passwords, OTP/2FA, payment cards (Luhn), SSN/IBAN, private keys, API tokens, or search boxes.

See [SECURITY.md](./SECURITY.md) for the full model and vulnerability reporting.

---

## Tech Stack

- **Extension Framework:** [WXT](https://wxt.dev) (Manifest V3 for Chrome &amp; Firefox)
- **Language &amp; UI:** Strict TypeScript 5.8, React 19, isolated Shadow DOM overlay, Astryx-inspired Dark &amp; Light themes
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
├── public/icons/                   # logo.svg + 16–128px PNG icons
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
└── SECURITY.md
```

---

## License

Released under the [MIT License](./LICENSE) — Copyright (c) 2026 Hashir Sajid.
