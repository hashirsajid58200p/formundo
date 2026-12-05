<p align="center">
  <img src="./public/icons/icon-128.png" width="84" height="84" alt="FormUndo logo" />
</p>

<h1 align="center">FormUndo — Restore Lost Forms &amp; Encrypted Drafts</h1>

<p align="center">
  Local-first Manifest V3 browser extension (Chrome &amp; Firefox) that continuously snapshots web forms and rich-text drafts with <strong>AES-256-GCM encryption</strong>, <strong>accidental-wipe protection</strong>, <strong>Shadow DOM &amp; React/Lexical recovery</strong>, and <strong>zero network access</strong>.
</p>

<p align="center">
  <a href="https://github.com/hashirsajid58200p/Rock-Paper-Scissors/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/release-v1.0.0-225BFF?style=flat-square" alt="Release v1.0.0" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-10B981?style=flat-square" alt="License MIT" /></a>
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
| *Warm cream light theme with full snapshot inspection and one-click copy.* | *Optional PBKDF2-HMAC-SHA256 (310,000 iterations) vault lock &amp; encrypted JSON export.* |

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

---

## Architecture

```mermaid
flowchart LR
  A["Web Page / SPA / Shadow DOM"] -->|"Capture-phase listeners (composedPath)"| B["formTracker.ts\n1.2s debounce + Pre-Wipe Shield"]
  B -->|"Hard exclusions"| C["sensitiveGuard.ts\nPasswords, CC/Luhn, OTP, SSN, Tokens"]
  B -->|"Semantic ID"| D["fingerprint.ts\nLabel + Shadow host + Ordinal"]
  D -->|"Typed message bridge"| E["background.ts\nMV3 Service Worker"]
  E -->|"WebCrypto AES-256-GCM\n+ PBKDF2 (310k)"| F["crypto.ts & db.ts\nEncrypted IndexedDB Vault"]
  F -->|"Decrypt on unlock"| G["TimeMachineOverlay.tsx\nIsolated Shadow DOM &lt;dialog&gt;"]
  F -->|"Inspect & manage"| H["Popup &amp; Options Explorer\nVault Search, Diff, Security Rules"]
  G -->|"Native setter + synthetic paste"| I["restoreEngine.ts\nReact &amp; Rich-Text Recovery"]
```

---

## Security &amp; Privacy Architecture

- **Zero Network Access:** Enforced by Manifest V3 CSP (`connect-src 'none'`). Zero telemetry, zero cloud sync, zero external requests.
- **Encrypted at Rest (IndexedDB):** Every snapshot payload is encrypted locally via WebCrypto **AES-256-GCM** with a unique 96-bit random IV per write.
- **Optional Passphrase Vault Lock:** Derives the encryption key using **PBKDF2-HMAC-SHA256 (310,000 iterations)** with a random 128-bit salt, re-encrypts the IndexedDB store, and keeps the unlocked session key strictly in ephemeral `storage.session` with configurable auto-lock.
- **Hard Sensitive-Field Exclusions:** Never captures `password`, `hidden`, `file`, `autocomplete="cc-*"`, OTP/2FA codes, CVV/CVC, Luhn-validated payment card numbers, SSNs, IBANs, private keys, API tokens, or search boxes.

See [SECURITY.md](./SECURITY.md) for the full security model and vulnerability reporting instructions.

---

## Tech Stack

- **Extension Framework:** [WXT](https://wxt.dev) (Manifest V3 for Chrome &amp; Firefox)
- **Language &amp; UI:** Strict TypeScript 5.8, React 19, Isolated Shadow DOM native `<dialog>` overlay, Astryx-inspired Dark &amp; Light themes (`#111112` / `#1F1F22` / `#3D87FF` &amp; `#F8F4ED` / `#FFFFFF` / `#225BFF`)
- **Crypto &amp; Storage:** WebCrypto API (`AES-256-GCM`, `PBKDF2`), IndexedDB, `storage.local` / `storage.session`
- **Testing:** Vitest + `happy-dom` + `fake-indexeddb` (28 unit tests across 6 suites) &amp; Playwright Chromium MV3 (real-browser E2E)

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
1. Run `npm run build` (or download the Chrome MV3 zip from [Releases](https://github.com/hashirsajid58200p/Rock-Paper-Scissors/releases)).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.
4. Press `Alt+Shift+R` on any page with saved drafts to open the FormUndo drawer.

### Load Temporary Add-on in Firefox
1. Run `npm run build:firefox`.
2. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `.output/firefox-mv3/manifest.json`.

---

## Project Structure

```text
├── docs/screenshots/               # Live Chromium MV3 screenshots (Dark/Light Explorer, Drawer, Lock)
├── public/icons/                   # Vector logo.svg + 16, 32, 48, 128px PNG icons
├── src/
│   ├── core/
│   │   ├── types.ts                # Core domain & encrypted record interfaces
│   │   ├── sensitiveGuard.ts       # Hard exclusion rules + Luhn/SSN/IBAN/secret checks
│   │   ├── fingerprint.ts          # Semantic dynamic-ID-proof fingerprinting + Shadow DOM walker
│   │   ├── crypto.ts               # WebCrypto AES-256-GCM + PBKDF2 (310k) verifier
│   │   ├── db.ts                   # Encrypted IndexedDB store + retention GC + re-encryption
│   │   ├── restoreEngine.ts        # React native setter + synthetic paste + batch restore
│   │   ├── storage.ts              # Settings, domain denylist/pause, session lock lifecycle
│   │   ├── messages.ts             # Strictly typed extension message protocol
│   │   └── diff.ts                 # Word-level LCS diff utility
│   ├── capture/
│   │   └── formTracker.ts          # Capture-phase tracker, 1.2s debounce, Pre-Wipe Shield, pagehide flush
│   ├── ui/
│   │   ├── theme.css               # Astryx-inspired Light & Dark design tokens
│   │   ├── Icons.tsx               # FormUndo logo + monochrome SVG icon set
│   │   └── TimeMachineOverlay.tsx  # Shadow DOM native <dialog> timeline recovery drawer
│   └── entrypoints/
│       ├── background.ts           # MV3 service worker: DB bridge, context menu, badge, retention alarm
│       ├── capture.content.ts      # Content script + Shadow DOM UI host
│       ├── popup/                  # Quick-recovery popup with theme toggle
│       └── options/                # Full responsive Vault Explorer, Security Lock & Rules dashboard
├── tests/
│   ├── unit/                       # Vitest suites (guardrails, crypto, DB, fingerprint, tracker, restore)
│   └── e2e/                        # Playwright real-browser MV3 tests + React/ShadowDOM/RichText fixtures
├── LICENSE                         # MIT License
└── SECURITY.md                     # Local-first security guarantees & reporting policy
```

---

## License

Released under the [MIT License](./LICENSE) — Copyright (c) 2026 Hashir Sajid.
