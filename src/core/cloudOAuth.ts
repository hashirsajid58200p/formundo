import type { DropboxConnection, GoogleDriveConnection, WebDavConnection } from './cloudSyncTypes';
import { generateRandomBytes } from './crypto';

const GOOGLE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

const DEFAULT_GOOGLE_WEB_CLIENT_ID = (
  (import.meta.env?.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined) ||
  (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ||
  ''
).trim();

const DEFAULT_GOOGLE_CHROME_CLIENT_ID = (
  (import.meta.env?.VITE_GOOGLE_CHROME_CLIENT_ID as string | undefined) ||
  (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ||
  ''
).trim();

const DEFAULT_DROPBOX_APP_KEY =
  (import.meta.env?.VITE_DROPBOX_APP_KEY as string | undefined)?.trim() ?? '';

export function getDefaultGoogleClientId(): string {
  return shouldUseChromeGetAuthToken()
    ? DEFAULT_GOOGLE_CHROME_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID
    : DEFAULT_GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_CHROME_CLIENT_ID;
}

export function getDefaultDropboxAppKey(): string {
  return DEFAULT_DROPBOX_APP_KEY;
}

function getChromeIdentityApi(): {
  getAuthToken?: (
    details: { interactive?: boolean; scopes?: string[] },
    cb?: (token?: string | { token?: string }) => void
  ) => Promise<string | { token?: string }> | void;
  removeCachedAuthToken?: (details: { token: string }, cb?: () => void) => Promise<void> | void;
} | null {
  const g = globalThis as unknown as {
    chrome?: { identity?: ReturnType<typeof getChromeIdentityApi> };
  };
  return g.chrome?.identity ?? null;
}

function getManifestOAuth2ClientId(): string {
  try {
    const manifest = (
      typeof browser !== 'undefined' ? browser.runtime?.getManifest?.() : undefined
    ) as { oauth2?: { client_id?: string } } | undefined;
    return manifest?.oauth2?.client_id?.trim() ?? '';
  } catch {
    return '';
  }
}

/**
 * Chrome supports `chrome.identity.getAuthToken` seamlessly when `manifest.oauth2.client_id`
 * is configured. Edge (Chromium with `Edg/` UA) and Firefox do not support Google's native
 * Chrome token broker, so they use `launchWebAuthFlow` + silent `prompt=none` renewal.
 */
export function shouldUseChromeGetAuthToken(): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isEdge = /\bEdg\//i.test(ua);
  const isFirefox = /\bFirefox\//i.test(ua);
  if (isEdge || isFirefox) return false;
  const chromeIdentity = getChromeIdentityApi();
  return Boolean(chromeIdentity?.getAuthToken && getManifestOAuth2ClientId());
}

function callChromeGetAuthToken(interactive: boolean): Promise<string | null> {
  const chromeIdentity = getChromeIdentityApi();
  if (!chromeIdentity?.getAuthToken) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    try {
      const maybePromise = chromeIdentity.getAuthToken!(
        { interactive, scopes: [GOOGLE_APPDATA_SCOPE] },
        (result) => {
          const lastErr = (
            globalThis as unknown as { chrome?: { runtime?: { lastError?: { message?: string } } } }
          ).chrome?.runtime?.lastError;
          if (lastErr?.message) {
            if (!interactive) resolve(null);
            else reject(new Error(lastErr.message));
            return;
          }
          const token = typeof result === 'string' ? result : result?.token ?? null;
          resolve(token);
        }
      );
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<string | { token?: string }>)
          .then((result) => {
            const token = typeof result === 'string' ? result : result?.token ?? null;
            resolve(token);
          })
          .catch((err) => {
            if (!interactive) resolve(null);
            else reject(err);
          });
      }
    } catch (err) {
      if (!interactive) resolve(null);
      else reject(err);
    }
  });
}

async function removeChromeCachedToken(token: string): Promise<void> {
  const chromeIdentity = getChromeIdentityApi();
  if (!chromeIdentity?.removeCachedAuthToken || !token) return;
  await new Promise<void>((resolve) => {
    try {
      const maybePromise = chromeIdentity.removeCachedAuthToken!({ token }, () => resolve());
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<void>).then(() => resolve()).catch(() => resolve());
      }
    } catch {
      resolve();
    }
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = toBase64Url(generateRandomBytes(32));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

export function getOAuthRedirectUri(): string {
  if (typeof browser !== 'undefined' && browser.identity?.getRedirectURL) {
    return browser.identity.getRedirectURL('oauth2');
  }
  return 'https://ebnmlfhnibdcnghildoilmkaaaiaemca.chromiumapp.org/oauth2';
}

export async function requestOptionalPermissions(
  permissions: string[],
  origins: string[]
): Promise<boolean> {
  if (typeof browser === 'undefined' || !browser.permissions?.request) {
    return true;
  }
  const query = {
    permissions: permissions.length > 0 ? (permissions as never) : undefined,
    origins: origins.length > 0 ? origins : undefined,
  };
  try {
    if (browser.permissions.contains) {
      const alreadyGranted = await browser.permissions.contains(query).catch(() => false);
      if (alreadyGranted) return true;
    }
    const granted = await browser.permissions.request(query);
    return Boolean(granted);
  } catch (err) {
    throw new Error(
      err instanceof Error ? err.message : 'Could not request optional cloud permissions'
    );
  }
}

async function runGoogleWebAuthFlow(
  clientId: string,
  interactive: boolean
): Promise<{ accessToken: string; expiresAt: number }> {
  if (!browser.identity?.launchWebAuthFlow) {
    throw new Error('Browser identity API is unavailable in this environment.');
  }
  const redirectUri = browser.identity.getRedirectURL('oauth2');
  const state = toBase64Url(generateRandomBytes(16));
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', GOOGLE_APPDATA_SCOPE);
  authUrl.searchParams.set('prompt', interactive ? 'select_account' : 'none');
  authUrl.searchParams.set('state', state);

  const callbackUrl = await browser.identity.launchWebAuthFlow({
    url: authUrl.toString(),
    interactive,
  });

  if (!callbackUrl) {
    throw new Error('Google sign-in was cancelled.');
  }

  const hash = new URL(callbackUrl).hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  if (params.get('state') !== state) {
    throw new Error('OAuth state mismatch. Please try connecting again.');
  }
  const accessToken = params.get('access_token');
  if (!accessToken) {
    throw new Error(
      params.get('error_description') || params.get('error') || 'No access token returned'
    );
  }

  const expiresIn = Number(params.get('expires_in') || '3600');
  return {
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
  };
}

/**
 * Interactive Google Drive (drive.appdata) sign-in:
 * - On Chrome (with manifest oauth2 client): uses native `chrome.identity.getAuthToken`.
 * - On Edge & Firefox (or web OAuth builds): uses `browser.identity.launchWebAuthFlow`.
 */
export async function authorizeGoogleDrive(): Promise<GoogleDriveConnection> {
  const useChromeNative = shouldUseChromeGetAuthToken();
  const webClientId = DEFAULT_GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_CHROME_CLIENT_ID;

  if (!useChromeNative && !webClientId) {
    throw new Error(
      'Google OAuth Client ID is not configured yet in this build. Set VITE_GOOGLE_CHROME_CLIENT_ID / VITE_GOOGLE_WEB_CLIENT_ID before building.'
    );
  }

  const granted = await requestOptionalPermissions(
    ['identity'],
    ['https://www.googleapis.com/*', 'https://oauth2.googleapis.com/*']
  );
  if (!granted) {
    throw new Error('Google Drive permission was declined.');
  }

  if (useChromeNative) {
    try {
      const token = await callChromeGetAuthToken(true);
      if (token) {
        return {
          provider: 'google-drive',
          accessToken: token,
          expiresAt: Date.now() + 55 * 60 * 1000,
          clientId: getManifestOAuth2ClientId(),
          authMethod: 'getAuthToken',
          accountLabel: 'Google Drive',
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const userCancelled = /cancel|denied|did not approve/i.test(msg);
      if (userCancelled || !webClientId) {
        throw err;
      }
      // Fallback cleanly to standard web OAuth flow (covers Brave, Arc, Vivaldi, un-signed-in Chrome profiles)
    }
  }

  const { accessToken, expiresAt } = await runGoogleWebAuthFlow(webClientId, true);
  return {
    provider: 'google-drive',
    accessToken,
    expiresAt,
    clientId: webClientId,
    authMethod: 'webAuthFlow',
    accountLabel: 'Google Drive',
  };
}

/**
 * Attempts silent, non-interactive Google token renewal when a token expires:
 * - Chrome (`getAuthToken`): clears cached token and requests a fresh one silently.
 * - Edge / Firefox (`webAuthFlow`): attempts `launchWebAuthFlow({ interactive: false, prompt: 'none' })`.
 * Returns null if Google requires interactive sign-in (caller shows reconnect notice in popup only).
 */
export async function trySilentRefreshGoogleToken(
  conn: GoogleDriveConnection
): Promise<{ accessToken: string; expiresAt?: number } | null> {
  if (conn.authMethod === 'getAuthToken' || shouldUseChromeGetAuthToken()) {
    try {
      if (conn.accessToken) {
        await removeChromeCachedToken(conn.accessToken);
      }
      const freshToken = await callChromeGetAuthToken(false);
      if (freshToken) {
        return {
          accessToken: freshToken,
          expiresAt: Date.now() + 55 * 60 * 1000,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  const clientId = (conn.clientId || DEFAULT_GOOGLE_WEB_CLIENT_ID).trim();
  if (!clientId) return null;

  try {
    return await runGoogleWebAuthFlow(clientId, false);
  } catch {
    return null;
  }
}

/**
 * Interactive Dropbox App Folder sign-in using OAuth 2.0 PKCE (no client secret needed).
 * Requests offline refresh_token so background sync keeps working automatically.
 */
export async function authorizeDropbox(customAppKey?: string): Promise<DropboxConnection> {
  const appKey = (customAppKey?.trim() || DEFAULT_DROPBOX_APP_KEY).trim();
  if (!appKey) {
    throw new Error(
      'Dropbox App Key is not configured yet. Expand "Custom App Key" below or set VITE_DROPBOX_APP_KEY when building.'
    );
  }

  const granted = await requestOptionalPermissions(
    ['identity'],
    ['https://api.dropboxapi.com/*', 'https://content.dropboxapi.com/*']
  );
  if (!granted) {
    throw new Error('Dropbox permission was declined.');
  }

  if (!browser.identity?.launchWebAuthFlow) {
    throw new Error('Browser identity API is unavailable in this environment.');
  }

  const redirectUri = browser.identity.getRedirectURL('oauth2');
  const state = toBase64Url(generateRandomBytes(16));
  const pkce = await createPkcePair();

  const authUrl = new URL('https://www.dropbox.com/oauth2/authorize');
  authUrl.searchParams.set('client_id', appKey);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('token_access_type', 'offline');
  authUrl.searchParams.set('code_challenge', pkce.challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);

  const callbackUrl = await browser.identity.launchWebAuthFlow({
    url: authUrl.toString(),
    interactive: true,
  });

  if (!callbackUrl) {
    throw new Error('Dropbox sign-in was cancelled.');
  }

  const params = new URL(callbackUrl).searchParams;
  if (params.get('state') !== state) {
    throw new Error('OAuth state mismatch. Please try connecting again.');
  }
  const code = params.get('code');
  if (!code) {
    throw new Error(
      params.get('error_description') || params.get('error') || 'No authorization code returned'
    );
  }

  const tokenForm = new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    client_id: appKey,
    redirect_uri: redirectUri,
    code_verifier: pkce.verifier,
  });

  const tokenRes = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenForm.toString(),
  });
  if (!tokenRes.ok) {
    throw new Error(`Dropbox token exchange failed (HTTP ${tokenRes.status})`);
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenData.access_token) {
    throw new Error('Dropbox did not return an access token');
  }

  return {
    provider: 'dropbox',
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: tokenData.expires_in ? Date.now() + tokenData.expires_in * 1000 : undefined,
    appKey,
    accountLabel: 'Dropbox (/Apps/FormUndo)',
  };
}

/**
 * Requests host permission ONLY for the exact WebDAV origin the user entered.
 */
export async function prepareWebDavConnection(
  folderUrl: string,
  username: string,
  password: string
): Promise<WebDavConnection> {
  const trimmed = folderUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid https:// WebDAV folder URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('WebDAV URL must start with https:// or http://');
  }
  if (!username.trim() || !password) {
    throw new Error('Enter your WebDAV username and app password');
  }

  const originPattern = `${parsed.origin}/*`;
  try {
    const granted = await requestOptionalPermissions([], [originPattern]);
    if (!granted) {
      throw new Error(`Permission for ${parsed.origin} was declined.`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!/optional_host_permissions|not specified in|cannot request|must be declared/i.test(msg)) {
      throw err;
    }
  }

  return {
    provider: 'webdav',
    folderUrl: trimmed.replace(/\/+$/, ''),
    username: username.trim(),
    password,
    accountLabel: `${username.trim()} @ ${parsed.host}`,
  };
}
