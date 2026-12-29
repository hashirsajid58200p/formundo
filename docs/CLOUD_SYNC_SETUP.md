# Personal Cloud Sync (E2EE) — OAuth Setup Guide

FormUndo runs **zero servers of its own**. When a user opts into **Security → Personal Cloud Sync**, FormUndo encrypts their profiles, drafts, and settings locally with **PBKDF2-HMAC-SHA256 (310,000 iterations) + AES-256-GCM** and writes a single `formundo-vault.enc.json` file into the user's own account.

Permissions (`identity` + provider host origins) are declared in `optional_permissions` / `optional_host_permissions` and requested **only** when a user clicks **Connect**.

---

## 1. Google Drive (`drive.appdata` hidden folder) — Free

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (no billing required).
2. Enable the **Google Drive API**.
3. Go to **APIs & Services → OAuth consent screen**:
   - User Type: **External**.
   - Scopes: add **only** `https://www.googleapis.com/auth/drive.appdata` (Sensitive scope — no paid CASA audit required).
   - Add your live domain (e.g. `formundo.xyz`) and privacy policy URL (`https://formundo.xyz/privacy`).
4. Go to **Credentials → Create Credentials → OAuth client ID → Web application**:
   - Add your extension's Authorized redirect URI shown in FormUndo **Security → Personal Cloud Sync → Google Drive** (`https://<extension-id>.chromiumapp.org/oauth2`).
5. Copy the Client ID into `.env.local` before building for release:

```bash
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

---

## 2. Dropbox App Folder (`/Apps/FormUndo`) — Instant PKCE, Zero Review Wait

1. Open [Dropbox App Console](https://www.dropbox.com/developers/apps) → **Create app**.
2. Choose **Scoped access** → **App folder** (named `FormUndo`).
3. Under **Permissions**, check `files.content.write` and `files.content.read`.
4. Under **Settings → Redirect URIs**, add your extension redirect URI (`https://<extension-id>.chromiumapp.org/oauth2`).
5. Copy the **App key** (no App Secret needed — FormUndo uses OAuth 2.0 PKCE!) into `.env.local`:

```bash
VITE_DROPBOX_APP_KEY=your-dropbox-app-key
```

---

## 3. WebDAV (Nextcloud, Koofr, Synology NAS, Fastmail) — Works Out of the Box

No OAuth app registration required. Users enter their personal WebDAV folder URL, username, and app password directly in **Security → Personal Cloud Sync → WebDAV**.
