import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isRecoveryKeyFormat } from '@/core/cloudCrypto';
import {
  authorizeDropbox,
  authorizeGoogleDrive,
  getDefaultDropboxAppKey,
  getOAuthRedirectUri,
  prepareWebDavConnection,
} from '@/core/cloudOAuth';
import type { CloudProviderId, CloudSyncPublicStatus, CloudSyncResult } from '@/core/cloudSyncTypes';
import { formatRelativeTime } from '@/core/diff';
import { sendBackgroundMessage, type BackgroundResponse } from '@/core/messages';
import { CopyIcon, DownloadIcon, LockIcon, RestoreIcon, ShieldIcon } from '@/ui/Icons';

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
      recoveryKey?: string;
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
  const [advancedTab, setAdvancedTab] = useState<'dropbox' | 'webdav'>('webdav');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  // Optional custom Dropbox app key (Advanced)
  const [dropboxAppKey, setDropboxAppKey] = useState('');

  // WebDAV credentials (Advanced)
  const [davUrl, setDavUrl] = useState('');
  const [davUser, setDavUser] = useState('');
  const [davPass, setDavPass] = useState('');

  // Sync passphrase or Recovery Key (Step 2)
  const [syncPass, setSyncPass] = useState('');
  const [syncPassConfirm, setSyncPassConfirm] = useState('');

  // One-time Recovery Key displayed right after initial setup or regeneration
  const [freshRecoveryKey, setFreshRecoveryKey] = useState<string | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  const onBannerRef = useRef(onBanner);
  onBannerRef.current = onBanner;
  const onVaultRestoredRef = useRef(onVaultRestored);
  onVaultRestoredRef.current = onVaultRestored;

  const loadStatus = useCallback(async () => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; cloudStatus: CloudSyncPublicStatus }>
    >({ type: 'CLOUD_GET_STATUS' });
    if (res.ok) {
      // Auto-upgrade any half-finished Google Drive connection straight to 1-click synced state!
      if (
        res.cloudStatus.connected &&
        !res.cloudStatus.ready &&
        res.cloudStatus.provider === 'google-drive' &&
        !res.cloudStatus.pendingRemote
      ) {
        setBusy(true);
        try {
          const done = await sendBackgroundMessage<CloudBgResponse>({
            type: 'CLOUD_COMPLETE_1CLICK',
          });
          if (done.ok) {
            setStatus(done.cloudStatus);
            await onVaultRestoredRef.current();
            onBannerRef.current(
              'Google Drive connected — your profile and drafts are backing up automatically.'
            );
            return;
          }
        } finally {
          setBusy(false);
        }
      }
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
      const connection = await authorizeGoogleDrive();
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_CONNECT',
        connection,
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      if (res.cloudStatus.ready) {
        await onVaultRestored();
        if (res.remoteFound) {
          onBanner('Google Drive connected — your saved profile and drafts are back!');
        } else {
          onBanner('Google Drive connected — your profile and drafts are now backing up automatically.');
        }
      } else if (res.remoteFound) {
        onBanner('Existing passphrase-protected backup found in Google Drive.');
      } else {
        onBanner('Google Drive connected. Create a Sync Passphrase to encrypt your backup.');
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
        onBanner('Existing encrypted FormUndo backup found. Enter your Sync Passphrase or Recovery Key to restore.');
      } else {
        onBanner('WebDAV connected. Create a Sync Passphrase to encrypt and upload your vault.');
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

    const secret = syncPass.trim();
    const usingRecoveryKey = Boolean(status.pendingRemote && isRecoveryKeyFormat(secret));
    if (!usingRecoveryKey && secret.length < 8) {
      setLocalError('Sync passphrase must be at least 8 characters.');
      return;
    }
    if (!status.pendingRemote && secret !== syncPassConfirm.trim()) {
      setLocalError('Passphrases do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_COMPLETE_SETUP',
        passphrase: secret,
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      setSyncPass('');
      setSyncPassConfirm('');
      if (res.syncResult?.recoveryKey) {
        setFreshRecoveryKey(res.syncResult.recoveryKey);
      }
      await onVaultRestored();

      const r = res.syncResult;
      if (r && (r.direction === 'restored' || r.direction === 'merged')) {
        onBanner(
          `Restored ${r.restoredProfiles} ${r.restoredProfiles === 1 ? 'profile' : 'profiles'} (${r.restoredProfileEntries} fields) & ${r.restoredSnapshots} drafts from cloud.`
        );
      } else {
        onBanner('Encrypted backup uploaded. Save your Recovery Key below.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete cloud setup';
      setLocalError(msg);
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateRecoveryKey = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError('');
    try {
      const res = await sendBackgroundMessage<CloudBgResponse>({
        type: 'CLOUD_REGENERATE_RECOVERY_KEY',
      });
      if (!res.ok) throw new Error(res.error);
      setStatus(res.cloudStatus);
      if (res.recoveryKey) {
        setFreshRecoveryKey(res.recoveryKey);
        onBanner('Generated a new Recovery Key and updated your cloud backup.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not generate recovery key';
      setLocalError(msg);
      onBanner(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyRecoveryKey = async () => {
    if (!freshRecoveryKey) return;
    try {
      await navigator.clipboard.writeText(freshRecoveryKey);
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 1800);
    } catch {
      setLocalError('Could not copy Recovery Key to clipboard.');
    }
  };

  const handleDownloadRecoveryKey = () => {
    if (!freshRecoveryKey) return;
    const text = [
      'FormUndo Cloud Sync Recovery Key',
      '================================',
      '',
      `Recovery Key: ${freshRecoveryKey}`,
      '',
      'Keep this file in a password manager or offline safe place.',
      'If you forget your Sync Passphrase, this Recovery Key is the ONLY way',
      'to decrypt your FormUndo backup stored in your personal cloud account.',
      '',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'formundo-recovery-key.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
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
        setFreshRecoveryKey(null);
        onBanner('Disconnected cloud sync. Your encrypted backup file remains safe in your account.');
      }
    } finally {
      setBusy(false);
    }
  };

  const redirectUri = getOAuthRedirectUri();
  const hasBuiltInDropbox = Boolean(getDefaultDropboxAppKey());

  return (
    <section className="dv-panel dv-cloud-panel" data-testid="dv-cloud-sync-panel">
      <div className="dv-panel-head">
        <div>
          <h3>Back up to Google Drive</h3>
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
          <span className="dv-badge">Off · This device only</span>
        )}
      </div>

      <div className="dv-muted-note" data-testid="dv-cloud-storage-explainer" style={{ marginBottom: 12, lineHeight: 1.55 }}>
        <p style={{ margin: 0 }}>
          1-click backup directly to <strong>your own Google Drive</strong> (private{' '}
          <span className="dv-mono">drive.appdata</span> folder — FormUndo has no servers and cannot
          see your other files). Uninstalling does <strong>not</strong> delete your backup — just
          click Connect again to get everything back.
        </p>
      </div>

      {localError ? (
        <div className="dv-cloud-alert dv-cloud-alert-error" role="alert">
          {localError}
        </div>
      ) : null}

      {freshRecoveryKey ? (
        <div className="dv-cloud-found-banner" data-testid="dv-recovery-key-box" style={{ marginBottom: 12 }}>
          <strong>Save your one-time Recovery Key</strong>
          <span>
            A forgotten sync passphrase cannot be recovered. Store this key somewhere safe — it is
            the only way to restore your backup if you forget your passphrase:
          </span>
          <code
            className="dv-mono"
            data-testid="dv-recovery-key-value"
            style={{
              display: 'block',
              marginTop: 8,
              padding: '8px 10px',
              background: '#fff',
              border: '1px solid #d6cfc3',
              borderRadius: 6,
              fontSize: 12.5,
              fontWeight: 700,
              letterSpacing: '0.04em',
              userSelect: 'all',
              wordBreak: 'break-all',
            }}
          >
            {freshRecoveryKey}
          </code>
          <div className="dv-backup-actions" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="dv-btn dv-btn-sm"
              onClick={() => void handleCopyRecoveryKey()}
            >
              <CopyIcon size={13} />
              <span>{copiedRecovery ? 'Copied' : 'Copy key'}</span>
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-sm"
              onClick={handleDownloadRecoveryKey}
            >
              <DownloadIcon size={13} />
              <span>Download .txt</span>
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-primary dv-btn-sm"
              onClick={() => setFreshRecoveryKey(null)}
            >
              I&apos;ve saved it
            </button>
          </div>
        </div>
      ) : null}

      {vaultLocked ? (
        <div className="dv-cloud-alert">Unlock your local vault first to configure Cloud Sync.</div>
      ) : !status?.connected ? (
        <>
          <div className="dv-cloud-box">
            <button
              type="button"
              className="dv-btn dv-btn-brand"
              data-testid="dv-connect-google"
              disabled={busy}
              onClick={() => void handleConnectGoogle()}
            >
              <ShieldIcon size={14} />
              <span>{busy ? 'Connecting…' : 'Connect Google Drive'}</span>
            </button>
            <span className="dv-muted-note">
              Prefer not to use Google? Local encrypted file export stays available below.
            </span>
          </div>

          <details className="dv-cloud-details" data-testid="dv-cloud-advanced" style={{ marginTop: 12 }}>
            <summary>Advanced: Dropbox or WebDAV</summary>
            <div className="dv-cloud-details-body" style={{ marginTop: 10 }}>
              <div className="dv-cloud-tabs" role="tablist" aria-label="Advanced cloud providers">
                <button
                  type="button"
                  role="tab"
                  aria-selected={advancedTab === 'webdav'}
                  className={`dv-cloud-tab ${advancedTab === 'webdav' ? 'is-active' : ''}`}
                  onClick={() => {
                    setAdvancedTab('webdav');
                    setLocalError('');
                  }}
                >
                  WebDAV
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={advancedTab === 'dropbox'}
                  className={`dv-cloud-tab ${advancedTab === 'dropbox' ? 'is-active' : ''}`}
                  onClick={() => {
                    setAdvancedTab('dropbox');
                    setLocalError('');
                  }}
                >
                  Dropbox
                </button>
              </div>

              {advancedTab === 'dropbox' ? (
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
                  {!hasBuiltInDropbox ? (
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
                  ) : null}
                </div>
              ) : (
                <form className="dv-cloud-box" onSubmit={handleConnectWebDav}>
                  <p className="dv-muted-note">
                    Works with Nextcloud, Koofr, Synology NAS, Fastmail, or any personal WebDAV
                    folder.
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
            </div>
          </details>
        </>
      ) : !status.ready && status.provider === 'google-drive' && !status.pendingRemote ? (
        <div className="dv-cloud-box" data-testid="dv-cloud-1click-finishing">
          <div className="dv-cloud-found-banner">
            <strong>Connected to Google Drive</strong>
            <span>Finishing your 1-click backup automatically…</span>
          </div>
          <div className="dv-backup-actions">
            <button
              type="button"
              className="dv-btn dv-btn-brand"
              disabled={busy}
              onClick={() => void loadStatus()}
            >
              <RestoreIcon size={14} />
              <span>{busy ? 'Syncing…' : 'Sync now'}</span>
            </button>
            <button
              type="button"
              className="dv-btn"
              disabled={busy}
              onClick={() => void handleDisconnect()}
            >
              Disconnect
            </button>
          </div>
        </div>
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
                Enter your Sync Passphrase
                {status.pendingRemote.hasRecoveryKey ? ' or Recovery Key (FU-…)' : ''} to restore
                your profiles and drafts automatically.
              </span>
            </div>
          ) : (
            <div className="dv-cloud-found-banner">
              <strong>Connected to {status.accountLabel}</strong>
              <span>
                No backup found yet. Create a Sync Passphrase (min 8 chars) to encrypt your vault.
                A forgotten passphrase cannot be recovered, so FormUndo will generate a one-time
                Recovery Key right after you save.
              </span>
            </div>
          )}

          <input
            type={status.pendingRemote && isRecoveryKeyFormat(syncPass) ? 'text' : 'password'}
            className="dv-input"
            data-testid="dv-cloud-passphrase"
            placeholder={
              status.pendingRemote
                ? 'Sync Passphrase or Recovery Key (FU-…)'
                : 'New Sync Passphrase (min 8 chars)'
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
                    ? `Last synced ${formatRelativeTime(status.lastSyncedAt)} · Locked & private`
                    : 'Ready to sync'}
              </span>
            </div>
          </div>

          {status.lastError ? (
            <div className="dv-cloud-alert dv-cloud-alert-error">{status.lastError}</div>
          ) : null}

          <div className="dv-switch-row">
            <span className="dv-switch-label">Auto-sync changes (~1 min after edits)</span>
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
            {status.needsReconnect && status.provider === 'google-drive' ? (
              <button
                type="button"
                className="dv-btn dv-btn-brand"
                disabled={busy}
                onClick={() => void handleConnectGoogle()}
              >
                <ShieldIcon size={14} />
                <span>Reconnect Google Drive</span>
              </button>
            ) : (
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
            )}
            {status.keyMode !== 'account' ? (
              <button
                type="button"
                className="dv-btn"
                data-testid="dv-cloud-regen-recovery"
                disabled={busy}
                onClick={() => void handleRegenerateRecoveryKey()}
              >
                New recovery key
              </button>
            ) : null}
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
            Disconnecting signs out on this browser only — your backup file stays safe in your
            account.
          </p>
        </div>
      )}
    </section>
  );
}
