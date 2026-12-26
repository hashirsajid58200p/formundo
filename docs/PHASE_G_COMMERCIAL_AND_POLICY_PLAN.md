# Phase G — Sync, Licensing, Pricing & Privacy Approval Pack

**Prepared:** December 26, 2026  
**Branch:** `smart-capture-phase-g`  
**Exit Requirement:** Owner explicitly approves **Pricing**, **License**, and **Privacy / Store Policy text** before turning on paid licensing (`VITE_ENFORCE_PRO_LICENSE=1`) or submitting to public stores.

---

## 1. Google Drive Sync Status

All Google Drive sync pieces from the plan are built and wired:
- **Fixed Extension ID:** `ebnmlfhnibdcnghildoilmkaaaiaemca` (Chrome/Edge) and `formundo@hashirsajid58200p.github.io` (Firefox).
- **Zero Client-ID Paste UX:** Users never paste a Client ID. Build injects `VITE_GOOGLE_CHROME_CLIENT_ID` (for Chrome `chrome.identity.getAuthToken`) and `VITE_GOOGLE_WEB_CLIENT_ID` (for Edge & Firefox `launchWebAuthFlow` + silent `prompt=none` renewal).
- **Non-Sensitive Scope:** `https://www.googleapis.com/auth/drive.appdata` only (hidden app folder; cannot read or list any other Google Drive files).
- **End-to-End Encryption:** `PBKDF2-HMAC-SHA256` (310,000 iterations) + `AES-256-GCM`, plus a one-time Recovery Key for forgotten passphrases.
- **Sync & Merge:** Debounced ~1 minute after edits + periodic alarm; merges two devices without losing deletions via tombstones and filters legacy junk on merge (`src/core/cloudCrypto.ts`).
- **Quiet Reconnect:** Reconnect prompt appears **only** inside the toolbar popup (`popup-cloud-reconnect`), never injected onto webpages.
- **Owner Action Required Before Release:** Follow [GOOGLE_OAUTH_SETUP.md](./GOOGLE_OAUTH_SETUP.md) to create the Chrome + Web OAuth Client IDs in Google Cloud Console, complete Branding Verification, and test real-account uninstall/reinstall restore on Chrome, Edge, and Firefox.

---

## 2. Licensing Decision (Owner Approval Required)

### Current Reality
- The GitHub repository (`hashirsajid58200p/formundo`) is currently **public under the MIT License**.
- **Important legal fact:** You cannot retroactively revoke the MIT license on commits already published under MIT — anyone may legally copy, fork, and sell those already-published versions.

### Options for Future Versions (Before Selling Pro)
| Option | How it works | Pros | Trade-offs |
|---|---|---|---|
| **A. Keep Core MIT + Commercial/Source-Available Pro (Recommended if selling)** | Keep the public MIT repo as the community base (or keep core local recovery MIT) and move future paid Pro features / release builds into a private repo or source-available license (e.g., BSL / proprietary commercial license for new commits). | Protects paid sync/multi-profile work from direct re-packaging under your brand; still lets users audit core security if open-core. | Requires maintaining a clean license boundary; consult a software IP lawyer before changing license headers. |
| **B. Stay 100% MIT (Open Source + Paid Convenience / Official Store Build)** | Keep everything MIT and charge for convenience, official signed store releases, and support. | Maximum user trust for a privacy extension; zero dual-license friction. | Competitors can legally clone and re-list the exact extension (though they cannot use your trademark/name if registered). |

> **Note:** This summary is operational guidance, not legal advice. Consult a qualified attorney before finalizing a commercial license change.

---

## 3. Payment Provider Verification (Pakistan Payouts — Checked Dec 2026)

FormUndo must use an **external Merchant of Record (MoR)** that handles global sales tax/VAT, pays out reliably to **Pakistan**, and requires **no FormUndo backend server** (only a single optional HTTPS license-check origin in `src/core/entitlements.ts`).

| Provider | Pays Out to Pakistan? | Payout Methods to Pakistan | Built-in License Key API (No Custom Server) | Recommendation |
|---|---|---|---|---|
| **Polar.sh** | **Yes** (supported seller country via Stripe Connect Express) | Local bank account via Stripe Connect Express | **Yes** (`https://api.polar.sh/v1/customer-portal/license-keys/validate`) | **Top candidate #1** — modern developer MoR, clean single-endpoint license validation. |
| **Paddle** | **Yes** | **Payoneer** (USD/EUR) & Direct Bank Wire ($100 min) | Requires Paddle Billing API / lightweight webhook or checkout key | **Top candidate #2** — established MoR, strong Payoneer + wire support in Pakistan. |
| **Freemius** | **Yes** | **Payoneer**, **Wise**, & SWIFT Bank Wire ($100 min) | **Yes** (`https://api.freemius.com/*`) | **Top candidate #3** — purpose-built for browser/WP plugins with built-in licensing. |
| **Gumroad** | **Yes** | Direct local Pakistani bank transfer in **PKR** ($100 min; no Payoneer/USD) | **Yes** (`https://api.gumroad.com/v2/licenses/verify`) | Simple fallback if you prefer PKR local bank payouts & fastest setup. |
| **Lemon Squeezy** | **No — Do NOT use** | Shut down new sign-ups / winding down payment processing | N/A | **Avoid.** |
| **Dodo Payments** | **No** (for Pakistan-domiciled sellers) | Not supported for Pakistan merchant onboarding | N/A | **Avoid.** |

> **Mandatory Owner Step Before Coding Checkout:** Create and verify your seller payout account on your chosen provider (**Polar.sh**, **Paddle**, **Freemius**, or **Gumroad**) and confirm a test payout method to Pakistan is approved *before* enabling `VITE_ENFORCE_PRO_LICENSE=1`.

### Minimal Network Footprint Rule
- `src/core/entitlements.ts` enforces that license verification contacts **only** the single chosen provider's API origin (never wildcards, never a FormUndo server, zero telemetry).
- Until you approve pricing and verify your payout account, `VITE_ENFORCE_PRO_LICENSE` stays **off** (`false`) so all features remain unlocked during testing and beta.

---

## 4. Proposed Free vs Pro Split & Pricing (Owner Approval Required)

| Feature | Free | FormUndo Pro (Suggested) |
|---|---|---|
| Temporary long-answer Drafts & instant recovery | Included | Included |
| Configurable retention (1, 2, 3, 7, 30 days + custom + per-site) | Included | Included |
| Smart Capture privacy gates (zero AI chat / search / OTP / CNIC / card) | Included | Included |
| Saved Personal Profile (16-field catalog + one-click autofill) | **1 Profile** | **Unlimited Profiles** (Personal, Work, Family, etc.) |
| Local encrypted JSON export & import backup | Included | Included |
| **Personal Cloud Sync** (Google Drive `drive.appdata`, Dropbox, WebDAV + auto-restore on reinstall) | — | **Included** |

**Suggested launch pricing (for owner sign-off):**
- **Annual:** `$12 / year` (or `$9 / year` launch discount)
- **Lifetime (optional):** `$29 one-time` (strong converter for privacy browser extensions)

---

## 5. Store Policy, In-Extension Consent & Privacy Text (Owner Approval Required)

Implemented in this branch:
1. **In-Extension Agreement Before Collection (`src/core/storage.ts`, `OptionsApp.tsx`, `PopupApp.tsx`, `background.ts`, `captureGate.ts`):**
   - Fresh installs default to `dataConsentAccepted: false` (fail-closed).
   - Zero drafts and zero pending profile items are captured until the user reads the plain-English **Before we start — how FormUndo handles your data** disclosure card and clicks **I agree — enable FormUndo**.
   - Verified in both unit tests (`tests/unit/dataConsent.test.ts`) and live Chromium E2E (`tests/e2e/smart-capture-gates.spec.ts`).
2. **Matching Privacy Policy + Google Limited Use Statement:**
   - Updated [PRIVACY.md](../PRIVACY.md) and [website/src/pages/privacy.astro](../website/src/pages/privacy.astro) so both contain:
     - Exact Smart Capture data boundaries (what is saved locally vs always excluded).
     - Explicit **Agreement Before Collection** section.
     - Required verbatim **Google API Services User Data Policy (including Limited Use requirements)** disclosure.
     - Honest local encryption key disclosure + zero-telemetry optional license-check disclosure.

---

## Owner Sign-Off Checklist (Phase G Exit)
- [ ] Approve **Pricing & Free/Pro Split** (Section 4)
- [ ] Approve **License Direction** (Option A vs Option B in Section 2)
- [ ] Confirm **Payment Provider** with verified Pakistan payout account (Section 3)
- [ ] Approve **Privacy Policy & Limited Use text** (`PRIVACY.md` + `website/src/pages/privacy.astro`)
- [ ] Provide / configure **Google OAuth Client IDs** (`VITE_GOOGLE_CHROME_CLIENT_ID` and `VITE_GOOGLE_WEB_CLIENT_ID`) for real-account sync testing
