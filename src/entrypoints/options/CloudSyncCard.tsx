import React, { useCallback, useEffect, useState } from 'react';
import {
  authorizeDropbox,
  authorizeGoogleDrive,
  getDefaultDropboxAppKey,
  getDefaultGoogleClientId,
  getOAuthRedirectUri,
  prepareWebDavConnection,
} from '@/core/cloudOAuth';
import type { CloudProviderId, CloudSyncPublicStatus, CloudSyncResult } from '@/core/cloudSyncTypes';
import { formatRelativeTime } from '@/core/diff';
import { sendBackgroundMessage, type BackgroundResponse } from '@/core/messages';
import { LockIcon, RestoreIcon, ShieldIcon } from '@/ui/Icons';

interface CloudSyncCardProps {
  vaultLocked: boolean;
  onVaultRestored: () => Promise<void>;
  onBanner: (msg: string, isError?: boolean) => void;
}

type CloudBgResponse =
  | { ok: false; error: string }
  | {
      ok: true;
      cloudStatus: CloudSyncPublicStatus;
      remoteFound?: boolean;
      syncResult?: CloudSyncResult;
    };

const PROVIDER_LABELS: Record<CloudProviderId, string> = {
  'google-drive': 'Google Drive',
  dropbox: 'Dropbox',
  webdav: 'WebDAV',
};

export function CloudSyncCard({
  vaultLocked,
  onVaultRestored,
  onBanner,
}: CloudSyncCardProps): React.ReactElement {
  const [status, setStatus] = useState<CloudSyncPublicStatus | null>(null);
  const [providerTab, setProviderTab] = useState<CloudProviderId>('google-drive');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  // Optional custom OAuth keys for dev/unpacked testing
  const [googleClientId, setGoogleClientId] = useState('');
  const [dropboxAppKey, setDropboxAppKey] = useState('');

  // WebDAV credentials
  const [davUrl, setDavUrl] = useState('');
  const [davUser, setDavUser] = useState('');
  const [davPass, setDavPass] = useState('');

  // Sync passphrase (Step 2)
  const [syncPass, setSyncPass] = useState('');
  const [syncPassConfirm, setSyncPassConfirm] = useState('');

  const loadStatus = useCallback(async () => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; cloudStatus: CloudSyncPublicStatus }>
    >({ type: 'CLOUD_GET_STATUS' });
    if (res.ok) {
      setStatus(res.cloudStatus);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleConnectGoogle = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError('');
    try {
      const connection = await authorizeGoogleDrive(googleClientId);
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_CONNECT',
        connection,
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      if (res.cloudStatus.ready) {
        onBanner('Reconnected to Google Drive.');
      } else if (res.remoteFound) {
        onBanner('Existing encrypted FormUndo backup found in Google Drive.');
      } else {
        onBanner('Google Drive connected. Set a Sync Passphrase to encrypt your backup.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive connection failed';
      setLocalError(msg);
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectDropbox = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError('');
    try {
      const connection = await authorizeDropbox(dropboxAppKey);
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_CONNECT',
        connection,
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      if (res.cloudStatus.ready) {
        onBanner('Reconnected to Dropbox.');
      } else if (res.remoteFound) {
        onBanner('Existing encrypted FormUndo backup found in Dropbox.');
      } else {
        onBanner('Dropbox connected. Set a Sync Passphrase to encrypt your backup.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Dropbox connection failed';
      setLocalError(msg);
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectWebDav = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setLocalError('');
    try {
      const connection = await prepareWebDavConnection(davUrl, davUser, davPass);
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_CONNECT',
        connection,
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      setDavPass('');
      if (res.remoteFound) {
        onBanner('Existing encrypted FormUndo backup found. Enter your Sync Passphrase to restore.');
      } else {
        onBanner('WebDAV connected. Set a Sync Passphrase to encrypt and upload your vault.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WebDAV connection failed';
      setLocalError(msg);
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleCompletePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !status) return;
    setLocalError('');

    if (syncPass.length < 8) {
      setLocalError('Sync passphrase must be at least 8 characters.');
      return;
    }
    if (!status.pendingRemote && syncPass !== syncPassConfirm) {
      setLocalError('Passphrases do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_COMPLETE_SETUP',
        passphrase: syncPass,
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      setSyncPass('');
      setSyncPassConfirm('');
      await onVaultRestored();

      const r = res.syncResult;
      if (r && (r.direction === 'restored' || r.direction === 'merged')) {
        onBanner(
          `Restored ${r.restoredProfiles} ${r.restoredProfiles === 1 ? 'profile' : 'profiles'} (${r.restoredProfileEntries} fields) & ${r.restoredSnapshots} drafts from cloud.`
        );
      } else {
        onBanner('Encrypted backup uploaded. Auto-sync is now active.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete cloud setup';
      setLocalError(msg);
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError('');
    try {
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_SYNC_NOW',
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      await onVaultRestored();
      onBanner('Cloud vault synced cleanly.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      setLocalError(msg);
      await loadStatus();
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutoSync = async (enabled: boolean) => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; cloudStatus: CloudSyncPublicStatus }>
    >({ type: 'CLOUD_SET_AUTO_SYNC', enabled });
    if (res.ok) setStatus(res.cloudStatus);
  };

  const handleDisconnect = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError('');
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; cloudStatus: CloudSyncPublicStatus }>
      >({ type: 'CLOUD_DISCONNECT' });
      if (res.ok) {
        setStatus(res.cloudStatus);
        setSyncPass('');
        setSyncPassConfirm('');
        onBanner('Disconnected cloud sync. Your encrypted backup file remains safe in your account.');
      }
    } finally {
      setBusy(false);
    }
  };

  const redirectUri = getOAuthRedirectUri();
  const hasBuiltInGoogle = Boolean(getDefaultGoogleClientId());
  const hasBuiltInDropbox = Boolean(getDefaultDropboxAppKey());

  return (
    <section className="dv-panel dv-cloud-panel" data-testid="dv-cloud-sync-panel">
      <div className="dv-panel-head">
        <div>
          <h3>Personal Cloud Sync (E2EE)</h3>
        </div>
        {status?.ready ? (
          <span className="dv-badge dv-badge-success" data-testid="dv-cloud-badge">
            {status.provider ? PROVIDER_LABELS[status.provider] : 'Connected'}
          </span>
        ) : status?.connected ? (
          <span className="dv-badge dv-badge-brand" data-testid="dv-cloud-badge">
            {status.pendingRemote ? 'Backup found' : 'Finish setup'}
          </span>
        ) : (
          <span className="dv-badge">Off · Local only</span>
        )}
      </div>

      <p className="dv-panel-sub">
        Save an end-to-end encrypted copy of your profiles, drafts, and settings in{' '}
        <strong>your own</strong> cloud account so deleting the browser or switching devices never
        loses your data. FormUndo runs zero servers — only AES-256-GCM ciphertext ever leaves your
        device.
      </p>

      {localError ? (
        <div className="dv-cloud-alert dv-cloud-alert-error" role="alert">
          {localError}
        </div>
      ) : null}

      {vaultLocked ? (
        <div className="dv-cloud-alert">Unlock your local vault first to configure Cloud Sync.</div>
      ) : !status?.connected ? (
        <>
          <div className="dv-cloud-tabs" role="tablist" aria-label="Cloud provider">
            {(['google-drive', 'dropbox', 'webdav'] as CloudProviderId[]).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={providerTab === id}
                className={`dv-cloud-tab ${providerTab === id ? 'is-active' : ''}`}
                onClick={() => {
                  setProviderTab(id);
                  setLocalError('');
                }}
              >
                {PROVIDER_LABELS[id]}
              </button>
            ))}
          </div>

          {providerTab === 'google-drive' ? (
            <div className="dv-cloud-box">
              <p className="dv-muted-note">
                Stores one encrypted file inside Google Drive&apos;s hidden{' '}
                <code className="dv-mono">appDataFolder</code>. FormUndo cannot see or access any of
                your other Drive files.
              </p>
              <button
                type="button"
                className="dv-btn dv-btn-brand"
                disabled={busy}
                onClick={() => void handleConnectGoogle()}
              >
                <ShieldIcon size={14} />
                <span>{busy ? 'Connecting…' : 'Connect Google Drive'}</span>
              </button>
              <details className="dv-cloud-details" open={!hasBuiltInGoogle}>
                <summary>
                  {hasBuiltInGoogle ? 'Use custom Google OAuth Client ID' : 'Configure Google OAuth Client ID'}
                </summary>
                <div className="dv-cloud-details-body">
                  <input
                    type="text"
                    className="dv-input"
                    placeholder="xxxx.apps.googleusercontent.com"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.target.value)}
                  />
                  <span className="dv-muted-note">
                    Authorized redirect URI:{' '}
                    <code className="dv-mono">{redirectUri}</code>
                  </span>
                </div>
              </details>
            </div>
          ) : providerTab === 'dropbox' ? (
            <div className="dv-cloud-box">
              <p className="dv-muted-note">
                Uses OAuth 2.0 PKCE scoped exclusively to{' '}
                <code className="dv-mono">/Apps/FormUndo</code> in your Dropbox account with
                automatic token refresh.
              </p>
              <button
                type="button"
                className="dv-btn dv-btn-brand"
                disabled={busy}
                onClick={() => void handleConnectDropbox()}
              >
                <ShieldIcon size={14} />
                <span>{busy ? 'Connecting…' : 'Connect Dropbox'}</span>
              </button>
              <details className="dv-cloud-details" open={!hasBuiltInDropbox}>
                <summary>
                  {hasBuiltInDropbox ? 'Use custom Dropbox App Key' : 'Configure Dropbox App Key'}
                </summary>
                <div className="dv-cloud-details-body">
                  <input
                    type="text"
                    className="dv-input"
                    placeholder="Dropbox App Key"
                    value={dropboxAppKey}
                    onChange={(e) => setDropboxAppKey(e.target.value)}
                  />
                  <span className="dv-muted-note">
                    Redirect URI: <code className="dv-mono">{redirectUri}</code>
                  </span>
                </div>
              </details>
            </div>
          ) : (
            <form className="dv-cloud-box" onSubmit={handleConnectWebDav}>
              <p className="dv-muted-note">
                Works with Nextcloud, Koofr, Synology NAS, Fastmail, or any personal WebDAV folder.
              </p>
              <input
                type="url"
                className="dv-input"
                data-testid="dv-webdav-url"
                placeholder="https://cloud.example.com/remote.php/dav/files/you/FormUndo"
                value={davUrl}
                onChange={(e) => setDavUrl(e.target.value)}
                required
              />
              <div className="dv-cloud-row-2">
                <input
                  type="text"
                  className="dv-input"
                  data-testid="dv-webdav-user"
                  placeholder="Username"
                  value={davUser}
                  onChange={(e) => setDavUser(e.target.value)}
                  required
                />
                <input
                  type="password"
                  className="dv-input"
                  data-testid="dv-webdav-pass"
                  placeholder="App password"
                  value={davPass}
                  onChange={(e) => setDavPass(e.target.value)}
                  required
                />
              </div>
              <button
                type="submit"
                className="dv-btn dv-btn-brand"
                data-testid="dv-webdav-connect"
                disabled={busy}
              >
                <ShieldIcon size={14} />
                <span>{busy ? 'Checking account…' : 'Connect & Check Backup'}</span>
              </button>
            </form>
          )}
        </>
      ) : !status.ready ? (
        <form
          className="dv-cloud-box"
          data-testid="dv-cloud-passphrase-form"
          onSubmit={handleCompletePassphrase}
        >
          {status.pendingRemote ? (
            <div className="dv-cloud-found-banner" data-testid="dv-cloud-remote-found">
              <strong>Existing encrypted backup found</strong>
              <span>
                {status.accountLabel} · updated {formatRelativeTime(status.pendingRemote.updatedAt)}.
                Enter your Sync Passphrase to restore your profiles and drafts automatically.
              </span>
            </div>
          ) : (
            <div className="dv-cloud-found-banner">
              <strong>Connected to {status.accountLabel}</strong>
              <span>
                No backup found yet. Create a Sync Passphrase (min 8 chars) to encrypt and upload
                your first backup. Remember it — FormUndo never stores or sees this passphrase.
              </span>
            </div>
          )}

          <input
            type="password"
            className="dv-input"
            data-testid="dv-cloud-passphrase"
            placeholder={
              status.pendingRemote ? 'Enter your Sync Passphrase' : 'New Sync Passphrase (min 8 chars)'
            }
            value={syncPass}
            onChange={(e) => setSyncPass(e.target.value)}
            autoFocus
            required
          />

          {!status.pendingRemote ? (
            <input
              type="password"
              className="dv-input"
              data-testid="dv-cloud-passphrase-confirm"
              placeholder="Confirm Sync Passphrase"
              value={syncPassConfirm}
              onChange={(e) => setSyncPassConfirm(e.target.value)}
              required
            />
          ) : null}

          <div className="dv-backup-actions">
            <button
              type="submit"
              className="dv-btn dv-btn-brand"
              data-testid="dv-cloud-complete-btn"
              disabled={busy}
            >
              <LockIcon size={14} />
              <span>
                {busy
                  ? status.pendingRemote
                    ? 'Decrypting & restoring…'
                    : 'Encrypting & uploading…'
                  : status.pendingRemote
                    ? 'Restore & Enable Sync'
                    : 'Encrypt & Upload Backup'}
              </span>
            </button>
            <button
              type="button"
              className="dv-btn"
              disabled={busy}
              onClick={() => void handleDisconnect()}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="dv-cloud-box" data-testid="dv-cloud-connected-box">
          <div className="dv-cloud-status-row">
            <div>
              <strong>{status.accountLabel}</strong>
              <span className="dv-muted-note">
                {status.needsReconnect
                  ? 'Session expired — reconnect your account to resume syncing.'
                  : status.lastSyncedAt
                    ? `Last synced ${formatRelativeTime(status.lastSyncedAt)} · AES-256-GCM E2EE`
                    : 'Ready to sync'}
              </span>
            </div>
          </div>

          {status.lastError ? (
            <div className="dv-cloud-alert dv-cloud-alert-error">{status.lastError}</div>
          ) : null}

          <div className="dv-switch-row">
            <span className="dv-switch-label">Auto-sync changes in background</span>
            <button
              type="button"
              role="switch"
              aria-checked={status.autoSync}
              className="dv-switch"
              onClick={() => void handleToggleAutoSync(!status.autoSync)}
            >
              <span className="dv-switch-thumb" aria-hidden="true" />
            </button>
          </div>

          <div className="dv-backup-actions">
            <button
              type="button"
              className="dv-btn dv-btn-brand"
              data-testid="dv-cloud-sync-now"
              disabled={busy || status.syncing}
              onClick={() => void handleSyncNow()}
            >
              <RestoreIcon size={14} />
              <span>{busy || status.syncing ? 'Syncing…' : 'Sync now'}</span>
            </button>
            <button
              type="button"
              className="dv-btn"
              data-testid="dv-cloud-disconnect"
              disabled={busy}
              onClick={() => void handleDisconnect()}
            >
              Disconnect
            </button>
          </div>
          <p className="dv-muted-note">
            Disconnecting removes tokens from this browser only — your encrypted{' '}
            <code className="dv-mono">formundo-vault.enc.json</code> file stays safe in your account.
          </p>
        </div>
      )}
    </section>
  );
}
