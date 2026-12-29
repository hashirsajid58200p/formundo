# Google OAuth Consent Screen & Branding Verification Checklist (Phase 9)

FormUndo uses ONLY the non-sensitive Google Drive App Data scope:

- `https://www.googleapis.com/auth/drive.appdata`

Because `drive.appdata` is **non-sensitive** and **non-restricted**, FormUndo does **not** require a paid CASA security assessment — only standard **Google OAuth Branding Verification** so users see the FormUndo name and logo without an "unverified app" warning.

---

## Pre-Submission Checklist (Owner Action in Google Cloud Console)

1. **Verified Domain Ownership (Google Search Console):**
   - [ ] Point `https://formundo.xyz` to the deployed static site (from the separate private `formundo-website` repo `dist/`).
   - [ ] Verify ownership of `formundo.xyz` in [Google Search Console](https://search.google.com/search-console) using the same Google account that owns the Google Cloud project.
2. **Public Pages Live & Accessible Without Login:**
   - [ ] Homepage: `https://formundo.xyz/` (clearly explains what FormUndo does and links to Privacy Policy)
   - [ ] Privacy Policy: `https://formundo.xyz/privacy` (explains `drive.appdata` usage, E2EE, zero FormUndo servers, and how to delete app data)
   - [ ] Permissions: `https://formundo.xyz/permissions`
   - [ ] Support: `https://formundo.xyz/support`
3. **OAuth Consent Screen / Branding Fields (Google Cloud Console → Google Auth Platform → Branding):**
   - [ ] App name: `FormUndo`
   - [ ] App logo: upload `public/icons/icon-128.png` (128×128 PNG, clean transparent background)
   - [ ] User support email: your monitored support email
   - [ ] Authorized domains: `formundo.xyz`
   - [ ] Application home page: `https://formundo.xyz/`
   - [ ] Application privacy policy link: `https://formundo.xyz/privacy`
   - [ ] Developer contact email: your email
4. **Data Access / Scopes:**
   - [ ] Confirm ONLY `https://www.googleapis.com/auth/drive.appdata` is listed (remove any unused profile/email/drive scopes).
   - [ ] Scope justification text: *"FormUndo stores a single client-side AES-256-GCM encrypted backup file (formundo-vault.enc.json) in the user's hidden appDataFolder so users can restore their saved form drafts and link profile after reinstalling the browser extension. FormUndo has no servers and never accesses any other Google Drive files."*
5. **Clients & Publishing Status:**
   - [ ] Chrome Extension client ID (`VITE_GOOGLE_CHROME_CLIENT_ID`) matches the published Chrome Web Store extension ID (or `ebnmlfhnibdcnghildoilmkaaaiaemca` during unpacked testing).
   - [ ] Web Application client ID (`VITE_GOOGLE_WEB_CLIENT_ID`) lists exact redirect URIs for Edge and Firefox.
   - [ ] Switch Publishing Status from **Testing** → **In production** and submit Branding Verification.
6. **Optional Demo Video (if requested by Google Trust & Safety):**
   - Record a 30-second screen capture showing: clicking **Connect Google Drive** → Google OAuth consent showing `drive.appdata` → entering Sync Passphrase → seeing **Last synced just now** → showing the encrypted file cannot access other Drive files.
