import type { DropboxConnection, GoogleDriveConnection, WebDavConnection } from './cloudSyncTypes';
import { generateRandomBytes } from './crypto';

const DEFAULT_GOOGLE_CLIENT_ID =
  (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
const DEFAULT_DROPBOX_APP_KEY =
  (import.meta.env?.VITE_DROPBOX_APP_KEY as string | undefined)?.trim() ?? '';

export function getDefaultGoogleClientId(): string {
  return DEFAULT_GOOGLE_CLIENT_ID;
}

export function getDefaultDropboxAppKey(): string {
  return DEFAULT_DROPBOX_APP_KEY;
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
  return 'https://<extension-id>.chromiumapp.org/oauth2';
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

/**
 * Interactive Google Drive (drive.appdata) sign-in using cross-browser OAuth2
 * via browser.identity.launchWebAuthFlow (works on Chrome, Edge, Brave, Firefox).
 */
export async function authorizeGoogleDrive(customClientId?: string): Promise<GoogleDriveConnection> {
  const clientId = (customClientId?.trim() || DEFAULT_GOOGLE_CLIENT_ID).trim();
  if (!clientId) {
    throw new Error(
      'Google OAuth Client ID is not configured yet. Expand "Custom Client ID" below or set VITE_GOOGLE_CLIENT_ID when building.'
    );
  }

  const granted = await requestOptionalPermissions(
    ['identity'],
    ['https://www.googleapis.com/*', 'https://oauth2.googleapis.com/*']
  );
  if (!granted) {
    throw new Error('Google Drive permission was declined.');
  }

  if (!browser.identity?.launchWebAuthFlow) {
    throw new Error('Browser identity API is unavailable in this environment.');
  }

  const redirectUri = browser.identity.getRedirectURL('oauth2');
  const state = toBase64Url(generateRandomBytes(16));
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.appdata');
  authUrl.searchParams.set('prompt', 'select_account');
  authUrl.searchParams.set('state', state);

  const callbackUrl = await browser.identity.launchWebAuthFlow({
    url: authUrl.toString(),
    interactive: true,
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
    throw new Error(params.get('error_description') || params.get('error') || 'No access token returned');
  }

  const expiresIn = Number(params.get('expires_in') || '3600');
  return {
    provider: 'google-drive',
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
    clientId,
    accountLabel: 'Google Drive (Hidden App Folder)',
  };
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
    throw new Error(params.get('error_description') || params.get('error') || 'No authorization code returned');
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

  // WebDAV uses user-hosted servers; avoid requesting blanket https://*/* host permissions.
  // If the origin is covered by optional_host_permissions we request it; otherwise standard CORS fetch is used.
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
