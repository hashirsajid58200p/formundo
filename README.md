# FormUndo — Restore Lost Forms & Encrypted Drafts

<p align="left">
  <img src="./public/icons/icon-128.png" width="72" height="72" alt="FormUndo logo" />
</p>

> Local-first Manifest V3 browser extension (Chrome + Firefox) that continuously snapshots web forms and rich-text drafts with **AES-256-GCM encryption**, **accidental-wipe protection**, **Shadow DOM & React/Lexical recovery**, and **zero network access**.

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

## Security & Privacy Architecture

- **Zero Network Access:** Enforced by Manifest V3 CSP (`connect-src 'none'`). Zero telemetry, zero cloud sync, zero external requests.
- **Encrypted at Rest (IndexedDB):** Every snapshot payload is encrypted locally via WebCrypto **AES-256-GCM** with a unique 96-bit random IV per write.
- **Optional Passphrase Vault Lock:** Derives the encryption key using **PBKDF2-HMAC-SHA256 (310,000 iterations)** with a random 128-bit salt, re-encrypts the IndexedDB store, and keeps the unlocked session key strictly in ephemeral `storage.session` with configurable auto-lock.
- **Hard Sensitive-Field Exclusions:** Never captures `password`, `hidden`, `file`, `autocomplete="cc-*"`, OTP/2FA codes, CVV/CVC, Luhn-validated payment card numbers, SSNs, IBANs, private keys, API tokens, or search boxes.

---

## Tech Stack

- **Extension Framework:** [WXT](https://wxt.dev) (Manifest V3 for Chrome & Firefox)
- **Language & UI:** Strict TypeScript, React 19, Isolated Shadow DOM native `<dialog>` overlay, Astryx-inspired Light & Dark theme (`#111112` / `#1F1F22` / `#3D87FF` & `#F8F4ED` / `#FFFFFF` / `#225BFF`)
- **Crypto & Storage:** WebCrypto API (`AES-256-GCM`, `PBKDF2`), IndexedDB, `storage.local` / `storage.session`
- **Testing:** Vitest + `happy-dom` + `fake-indexeddb` (unit tests) & Playwright Chromium MV3 (real-browser E2E)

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

# Run real-browser Playwright E2E suite against unpacked Chrome MV3
npm run test:e2e
```

### Load Unpacked in Chrome / Brave / Edge
1. Run `npm run build`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.
4. Press `Alt+Shift+R` on any page with saved drafts to open the FormUndo drawer.

---

## Project Structure

```text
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
└── tests/
    ├── unit/                       # Vitest suites (guardrails, crypto, DB, fingerprint, tracker, restore)
    └── e2e/                        # Playwright real-browser MV3 tests + React/ShadowDOM/RichText fixtures
```
