import { parseCloudEnvelopeJson } from './cloudCrypto';
import type {
  CloudConnection,
  CloudVaultEnvelopeV1,
  DropboxConnection,
  GoogleDriveConnection,
  WebDavConnection,
} from './cloudSyncTypes';

export const CLOUD_VAULT_FILENAME = 'formundo-vault.enc.json';

export class CloudAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudAuthError';
  }
}

export class CloudProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudProviderError';
  }
}

export interface CloudStorageAdapter {
  download(): Promise<CloudVaultEnvelopeV1 | null>;
  upload(envelope: CloudVaultEnvelopeV1): Promise<void>;
  /** Returns updated connection if access token was refreshed. */
  getUpdatedConnection?(): CloudConnection | null;
}

function encodeBasicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return `Basic ${btoa(binary)}`;
}

export function normalizeWebDavFileUrl(folderUrl: string): string {
  const trimmed = folderUrl.trim();
  if (!trimmed) {
    throw new CloudProviderError('WebDAV folder URL is required');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CloudProviderError('Enter a valid https:// WebDAV URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new CloudProviderError('WebDAV URL must start with https:// or http://');
  }
  const clean = trimmed.replace(/\/+$/, '');
  if (clean.endsWith(`/${CLOUD_VAULT_FILENAME}`)) {
    return clean;
  }
  return `${clean}/${CLOUD_VAULT_FILENAME}`;
}

function bindFetch(fetchImpl?: typeof fetch): typeof fetch {
  if (!fetchImpl || fetchImpl === globalThis.fetch) {
    return (...args) => globalThis.fetch(...args);
  }
  return (...args) => fetchImpl(...args);
}

export class WebDavAdapter implements CloudStorageAdapter {
  private readonly fileUrl: string;
  private readonly authHeader: string;
  private readonly fetchImpl: typeof fetch;

  constructor(conn: WebDavConnection, fetchImpl?: typeof fetch) {
    this.fileUrl = normalizeWebDavFileUrl(conn.folderUrl);
    this.authHeader = encodeBasicAuth(conn.username, conn.password);
    this.fetchImpl = bindFetch(fetchImpl);
  }

  async download(): Promise<CloudVaultEnvelopeV1 | null> {
    const res = await this.fetchImpl(this.fileUrl, {
      method: 'GET',
      headers: {
        Authorization: this.authHeader,
        Accept: 'application/json',
      },
    });

    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      throw new CloudAuthError('WebDAV authentication failed. Check username and app password.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`WebDAV download failed (HTTP ${res.status})`);
    }
    const text = await res.text();
    if (!text.trim()) return null;
    return parseCloudEnvelopeJson(text);
  }

  async upload(envelope: CloudVaultEnvelopeV1): Promise<void> {
    const res = await this.fetchImpl(this.fileUrl, {
      method: 'PUT',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(envelope),
    });

    if (res.status === 401 || res.status === 403) {
      throw new CloudAuthError('WebDAV authentication failed. Check username and app password.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`WebDAV upload failed (HTTP ${res.status})`);
    }
  }
}

export type GoogleTokenRefresher = (
  conn: GoogleDriveConnection
) => Promise<{ accessToken: string; expiresAt?: number } | null>;

export class GoogleDriveAppDataAdapter implements CloudStorageAdapter {
  private conn: GoogleDriveConnection;
  private updated: GoogleDriveConnection | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly onTokenExpired?: GoogleTokenRefresher;
  private cachedFileId: string | null = null;
  private attemptedRefresh = false;

  constructor(
    conn: GoogleDriveConnection,
    fetchImpl?: typeof fetch,
    onTokenExpired?: GoogleTokenRefresher
  ) {
    this.conn = { ...conn };
    this.fetchImpl = bindFetch(fetchImpl);
    this.onTokenExpired = onTokenExpired;
  }

  getUpdatedConnection(): CloudConnection | null {
    return this.updated;
  }

  private async tryRefreshToken(): Promise<boolean> {
    if (this.attemptedRefresh || !this.onTokenExpired) return false;
    this.attemptedRefresh = true;
    const refreshed = await this.onTokenExpired(this.conn).catch(() => null);
    if (!refreshed?.accessToken) return false;
    this.conn = {
      ...this.conn,
      accessToken: refreshed.accessToken,
      expiresAt: refreshed.expiresAt ?? this.conn.expiresAt,
    };
    this.updated = this.conn;
    return true;
  }

  private async authedFetch(url: string, init: RequestInit = {}): Promise<Response> {
    if (
      this.conn.expiresAt &&
      Date.now() > this.conn.expiresAt - 60_000 &&
      !this.attemptedRefresh
    ) {
      await this.tryRefreshToken();
    }

    const run = () =>
      this.fetchImpl(url, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string> | undefined),
          Authorization: `Bearer ${this.conn.accessToken}`,
        },
      });

    let res = await run();
    if ((res.status === 401 || res.status === 403) && (await this.tryRefreshToken())) {
      res = await run();
    }
    return res;
  }

  private async findFileId(): Promise<string | null> {
    if (this.cachedFileId) return this.cachedFileId;
    const query = encodeURIComponent(`name='${CLOUD_VAULT_FILENAME}' and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&fields=files(id,name,modifiedTime)&pageSize=1`;
    const res = await this.authedFetch(url);

    if (res.status === 401 || res.status === 403) {
      throw new CloudAuthError('Google Drive session expired. Reconnect from the FormUndo toolbar popup.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`Google Drive lookup failed (HTTP ${res.status})`);
    }

    const data = (await res.json()) as { files?: Array<{ id?: string }> };
    const id = data.files?.[0]?.id ?? null;
    this.cachedFileId = id;
    return id;
  }

  async download(): Promise<CloudVaultEnvelopeV1 | null> {
    const fileId = await this.findFileId();
    if (!fileId) return null;

    const res = await this.authedFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
    );

    if (res.status === 404) {
      this.cachedFileId = null;
      return null;
    }
    if (res.status === 401 || res.status === 403) {
      throw new CloudAuthError('Google Drive session expired. Reconnect from the FormUndo toolbar popup.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`Google Drive download failed (HTTP ${res.status})`);
    }

    const text = await res.text();
    if (!text.trim()) return null;
    return parseCloudEnvelopeJson(text);
  }

  async upload(envelope: CloudVaultEnvelopeV1): Promise<void> {
    const fileId = await this.findFileId();
    const jsonBody = JSON.stringify(envelope);

    if (fileId) {
      const res = await this.authedFetch(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
          },
          body: jsonBody,
        }
      );
      if (res.status === 401 || res.status === 403) {
        throw new CloudAuthError('Google Drive session expired. Reconnect from the FormUndo toolbar popup.');
      }
      if (!res.ok) {
        throw new CloudProviderError(`Google Drive update failed (HTTP ${res.status})`);
      }
      return;
    }

    const boundary = `formundo_${Date.now().toString(36)}`;
    const metadata = JSON.stringify({
      name: CLOUD_VAULT_FILENAME,
      parents: ['appDataFolder'],
      mimeType: 'application/json',
    });
    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      metadata,
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      jsonBody,
      `--${boundary}--`,
    ].join('\r\n');

    const res = await this.authedFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );

    if (res.status === 401 || res.status === 403) {
      throw new CloudAuthError('Google Drive session expired. Reconnect from the FormUndo toolbar popup.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`Google Drive upload failed (HTTP ${res.status})`);
    }
    const created = (await res.json()) as { id?: string };
    if (created.id) this.cachedFileId = created.id;
  }
}

export class DropboxAppFolderAdapter implements CloudStorageAdapter {
  private conn: DropboxConnection;
  private updated: DropboxConnection | null = null;
  private readonly fetchImpl: typeof fetch;

  constructor(conn: DropboxConnection, fetchImpl?: typeof fetch) {
    this.conn = { ...conn };
    this.fetchImpl = bindFetch(fetchImpl);
  }

  getUpdatedConnection(): CloudConnection | null {
    return this.updated;
  }

  private async ensureFreshToken(): Promise<string> {
    if (
      this.conn.refreshToken &&
      this.conn.appKey &&
      this.conn.expiresAt &&
      Date.now() > this.conn.expiresAt - 60_000
    ) {
      const form = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.conn.refreshToken,
        client_id: this.conn.appKey,
      });
      const res = await this.fetchImpl('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (!res.ok) {
        throw new CloudAuthError('Dropbox session expired. Please reconnect your Dropbox account.');
      }
      const data = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) {
        throw new CloudAuthError('Dropbox token refresh failed. Please reconnect.');
      }
      this.conn = {
        ...this.conn,
        accessToken: data.access_token,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
      };
      this.updated = this.conn;
    }
    return this.conn.accessToken;
  }

  async download(): Promise<CloudVaultEnvelopeV1 | null> {
    const token = await this.ensureFreshToken();
    const res = await this.fetchImpl('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': JSON.stringify({ path: `/${CLOUD_VAULT_FILENAME}` }),
      },
    });

    if (res.status === 409) {
      // path/not_found on Dropbox API v2 returns 409
      const errText = await res.text().catch(() => '');
      if (errText.includes('not_found')) return null;
      throw new CloudProviderError(`Dropbox download conflict: ${errText || 'HTTP 409'}`);
    }
    if (res.status === 401) {
      throw new CloudAuthError('Dropbox session expired. Please reconnect your Dropbox account.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`Dropbox download failed (HTTP ${res.status})`);
    }
    const text = await res.text();
    if (!text.trim()) return null;
    return parseCloudEnvelopeJson(text);
  }

  async upload(envelope: CloudVaultEnvelopeV1): Promise<void> {
    const token = await this.ensureFreshToken();
    const res = await this.fetchImpl('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': JSON.stringify({
          path: `/${CLOUD_VAULT_FILENAME}`,
          mode: 'overwrite',
          autorename: false,
          mute: true,
        }),
      },
      body: JSON.stringify(envelope),
    });

    if (res.status === 401) {
      throw new CloudAuthError('Dropbox session expired. Please reconnect your Dropbox account.');
    }
    if (!res.ok) {
      throw new CloudProviderError(`Dropbox upload failed (HTTP ${res.status})`);
    }
  }
}

export function createCloudAdapter(
  connection: CloudConnection,
  fetchImpl?: typeof fetch,
  onGoogleTokenExpired?: GoogleTokenRefresher
): CloudStorageAdapter {
  switch (connection.provider) {
    case 'google-drive':
      return new GoogleDriveAppDataAdapter(connection, fetchImpl, onGoogleTokenExpired);
    case 'dropbox':
      return new DropboxAppFolderAdapter(connection, fetchImpl);
    case 'webdav':
      return new WebDavAdapter(connection, fetchImpl);
  }
}
