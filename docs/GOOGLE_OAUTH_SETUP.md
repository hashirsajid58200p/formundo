# Google Drive OAuth Setup for FormUndo (Phase 6)

FormUndo stores one end-to-end encrypted file (`formundo-vault.enc.json`) inside the user's own hidden Google Drive app folder using the non-sensitive scope:

- `https://www.googleapis.com/auth/drive.appdata`

Users **never** paste a Client ID. Instead, register your own OAuth clients once in Google Cloud Console and inject them at build time.

---

## Fixed Extension IDs

- **Chrome / Edge Fixed Extension ID:** `ebnmlfhnibdcnghildoilmkaaaiaemca`
  - Redirect URI (for `launchWebAuthFlow` in Edge/Chromium):
    `https://ebnmlfhnibdcnghildoilmkaaaiaemca.chromiumapp.org/oauth2`
- **Firefox Add-on ID:** `formundo@hashirsajid58200p.github.io`
  - Get the Firefox redirect URI once in Firefox (`about:debugging` → Inspect background script → `browser.identity.getRedirectURL('oauth2')`).

---

## Step 1: Google Cloud Project & Consent Screen

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project (e.g. **FormUndo**).
2. Enable **Google Drive API** under **APIs & Services → Library**.
3. Configure **Google Auth Platform → Branding / OAuth consent screen**:
   - User type: **External**
   - Scopes: add ONLY `https://www.googleapis.com/auth/drive.appdata` (non-sensitive scope — no CASA security audit required).
   - Add your Google account as a Test User while in Testing mode (and submit branding verification in Phase 9 before public launch).

---

## Step 2: Create the Two OAuth Client IDs

1. **Chrome Client (for `chrome.identity.getAuthToken` in Chrome):**
   - Go to **Clients → Create Client → Chrome Extension**.
   - Application ID: `ebnmlfhnibdcnghildoilmkaaaiaemca` (or your Chrome Web Store ID after Phase 10 upload).
   - Copy the generated Client ID as `VITE_GOOGLE_CHROME_CLIENT_ID`.

2. **Web Application Client (for `launchWebAuthFlow` in Edge and Firefox):**
   - Go to **Clients → Create Client → Web application**.
   - Authorized redirect URIs:
     - `https://ebnmlfhnibdcnghildoilmkaaaiaemca.chromiumapp.org/oauth2`
     - `<your Firefox browser.identity.getRedirectURL('oauth2') value>`
   - Copy the generated Client ID as `VITE_GOOGLE_WEB_CLIENT_ID`.

---

## Step 3: Build with Your OAuth Clients

Create a `.env.local` file in the repository root (gitignored) or pass them as environment variables when building:

```bash
VITE_GOOGLE_CHROME_CLIENT_ID=1234567890-xxxx.apps.googleusercontent.com
VITE_GOOGLE_WEB_CLIENT_ID=1234567890-yyyy.apps.googleusercontent.com
```

Then build both targets:

```bash
npm run build
npm run build:firefox
```

> **Note for Chrome Web Store submission (Phase 10):** Chrome Web Store strips/rejects the `key` manifest field on upload. Build your CWS upload zip with `STRIP_MANIFEST_KEY=1 npm run build`, then copy the CWS-assigned public key from the Chrome Web Store Dashboard into `VITE_CHROME_MANIFEST_KEY` (or `wxt.config.ts`) and update the Chrome Extension OAuth Client's Application ID to match your CWS item ID.
