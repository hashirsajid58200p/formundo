# Changelog

All notable changes to **FormUndo** are documented here.

## [1.1.0] — 2026-12-26 (Smart Capture Beta & Store-Ready Release)

### Smart Capture: Allow, Do Not Block
- **Four-gate allowlist pipeline (`captureGate.ts` & `siteLists.ts`):** Every field passes Gate 1 (Site), Gate 2 (Chat & Search), Gate 3 (Secrets & OTP), and Gate 4 (Real Form) in order. One rejection stops capture before anything is written.
- **Off by default on non-form surfaces:** AI chat apps, search engines, webmail, messaging apps, banking sites, code editors, rich-editor widgets outside forms, and Enter-to-clear chat composers are ignored automatically.
- **Hardened secrets & OTP protection:** Reads `getAttribute('autocomplete')`, detects split one-digit OTP inputs, `"code sent"` verification steps, and national IDs (including Pakistan CNIC `00000-0000000-0`). Even **"Always help on this site"** never overrides Gate 3.
- **Long-answer drafts only:** Temporary drafts save only for `>= 30`-character long answers on real application/multi-field forms (default 3-day retention) and never move into your Profile.

### Fixed 16-Key Personal Catalog, Family Keys & Dates
- **Fixed personal catalog:** Name (`full`, `first`, `middle`, `last`), Family (`father's name`, `mother's name`), Birth (`date of birth`), Contact (`email`, `phone`), and Links (`LinkedIn`, `GitHub`, `Instagram`, `Discord`, `Facebook`, `X`, `website/portfolio`).
- **Owner isolation:** Father and Mother names map strictly to their own keys and are never saved as the user's name. Non-user owners (`guardian`, `spouse`, `reference`, `emergency`, `referrer`, `recruiter`, `company`) are ignored.
- **Zero automatic custom fields:** Removed automatic custom field creation; users can opt in explicitly via right-click **"Save this to my profile"**.
- **Strict value & date validation:** Rejects wrong-domain links, half-typed values (waits for blur/change), and ambiguous dates like `03/04/2001` without format clues. Unanswered pending items auto-discard after 24 hours.
- **Corpus benchmark:** `100.0%` precision and `100.0%` recall on both the 42-page dev split (`170` fields) and frozen 25% untouched holdout (`14` pages, `60` fields), with `0` zero-write violations.

### Upgrade Cleanup, Transparency & Store Policy
- **Polluted-vault upgrade cleanup (`vaultCleanup.ts`):** Automatically purges legacy drafts from excluded surfaces and code-like values on upgrade, prompts users to review legacy custom/name entries, and writes cloud tombstones so deleted junk never returns via sync.
- **"Why was this saved?" & "Wrong field":** Every saved draft, pending item, and profile card explains why it was saved and offers a one-click **Wrong field** action to delete and block that field.
- **Agreement before collection:** Fresh installs remain paused with zero collection until the user reviews the in-extension **Before we start — how FormUndo handles your data** card and clicks **I agree — enable FormUndo**.
- **Privacy Policy & Limited Use:** Updated `PRIVACY.md` and `https://formundo.xyz/privacy` with the Google API Services User Data Policy (Limited Use) disclosure and Free vs Pro architecture (`entitlements.ts`).

### Cloud Sync Hardening, Stability & UI Polish
- **Synced "Always help on this site" rules:** Added `allowedDomains` merge and deletion tombstone tracking in `cloudCrypto.ts`, `cloudSyncManager.ts`, and `background.ts`, so per-site allowlist rules sync reliably across devices.
- **URL & badge resilience:** Added `safeHostname()` URL validation in the background service worker and immediate active-tab badge refreshes whenever drafts or pending items are deleted, cleared, accepted, or dismissed.
- **Filled icon system & cleaner UI:** Replaced outline icons with crisp filled SVGs, added a two-tone `FormUndo` wordmark, streamlined popup and options footers (`Report Issue`, `Follow Me`, and direct `formundo.xyz` link), updated the support banner to **Buy me time — Support me on Patreon**, and removed internal divider clutter.

## [1.0.0] — 2026-12-25

### Security & Privacy Hardening
- **Closed Shadow DOM & trusted clicks:** In-page UI runs inside a `mode: 'closed'` Shadow DOM and ignores untrusted synthetic clicks (`event.isTrusted === false`), preventing hostile pages from reading saved suggestions or triggering autofill.
- **Visible-field-only fill:** Refuses to fill hidden, off-screen, or `opacity: 0` honeypot fields.
- **Minimal permissions:** Replaced `tabs` with `activeTab` and narrowed `optional_host_permissions` to Google Drive and Dropbox API origins only (no broad `https://*/*` wildcards).
- **Honest local-key disclosure:** Clearly explains when the local auto-key is stored in `storage.local` versus derived into ephemeral memory via PBKDF2-HMAC-SHA256 Passphrase Lock.
- **Sensitive field hard-exclusions:** Never captures passwords, OTP/2FA codes, payment cards (with Luhn check), CVV, SSN/IBAN, API keys, or login/checkout pages.

### Capture & Recovery
- **All-frame capture:** Runs across cross-origin iframes (common on job boards) while strictly scoping drafts to each frame's origin.
- **Submit detection everywhere:** Captures profile suggestions from native submits, button-only SPA submits, URL changes (via native `window.navigation` with Firefox fallback), and form disappearances; pending items persist across page reloads and wait safely in the toolbar popup.
- **Staggered & crash recovery:** Flushes drafts on tab close/reload/freeze and recovers late-rendering fields cleanly.

### Quiet Interface & Performance
- **Zero bottom-right floating cards:** Replaced floating cards with a 1-line inline recovery bar anchored beside the first recoverable field (`Restore` / `Dismiss` / `Never on this site`).
- **Focused-field icon:** Small icon appears inside a focused empty field only when FormUndo has a matching link or draft, and hides immediately on blur or typing.
- **12-second post-submit save sheet:** Auto-closes after 12 seconds (pauses on hover/focus) while keeping unanswered items in the toolbar popup.
- **Zero-DOM idle footprint:** Lazily mounts the overlay only when there is something to show; ignores non-form DOM churn and avoids interval polling on Chrome/Edge.

### Profile, Suggestions & Temporary Drafts
- **Full link & social support:** Recognizes LinkedIn, GitHub, Portfolio, Instagram, Facebook, X/Twitter, email, phone, and custom links; strips tracking parameters and adapts URLs/usernames to target fields (`100/100` on the 100-field benchmark, `0.0%` wrong matches).
- **Tick-to-save & multi-person management:** Save only checked items across all review UIs; rename, merge, or wipe profiles cleanly.
- **Temporary drafts with expiry:** Defaults to 3 days (`1`, `2`, `3`, `7`, `30` days, custom `1–365`, plus per-site overrides), displays expiry per draft, auto-deletes expired drafts, and enforces sensible size limits (`100k` chars/field, `5,000` snapshots, `20 MB` draft cap) while Profile entries never expire.

### Optional Personal Cloud Sync (E2EE)
- **Fixed extension IDs** for Chromium and Firefox; Chrome uses `identity.getAuthToken`, Edge and Firefox use `launchWebAuthFlow` with silent token renewal.
- **One-time Recovery Key** (`FU-XXXX-…`) for recovering encrypted cloud backups if the Sync Passphrase is forgotten.
- **Deletion-safe two-device merge:** Timestamped encrypted tombstones prevent deleted items from resurrecting across devices, syncing ~1 minute after changes.
- **Quiet reconnect:** Expired cloud sessions prompt only inside the toolbar popup; Dropbox and WebDAV live under Advanced.

### Transparency, Onboarding & Polish
- **Draft search with grouped version history & one-click copy** and a dedicated **"What is saved about me"** screen.
- **3-step first-run onboarding** (interactive demo form, draft retention picker, optional Google Drive sync).
- **Accessibility & i18n:** `:focus-visible` rings, `prefers-reduced-motion`, ARIA live announcements, and 6-language `_locales` (`en`, `es`, `fr`, `de`, `pt_BR`, `ur`).
- **30-site public compatibility report** (`docs/COMPATIBILITY.md`) and updated website (`Privacy`, `Permissions`, `Support`).
