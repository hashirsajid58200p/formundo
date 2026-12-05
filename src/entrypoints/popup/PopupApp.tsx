import React, { useCallback, useEffect, useState } from 'react';
import { formatBytes, formatRelativeTime } from '@/core/diff';
import { getCanonicalUrl } from '@/core/fingerprint';
import {
  sendBackgroundMessage,
  type BackgroundResponse,
  type ContentRequest,
  type ContentResponse,
} from '@/core/messages';
import { isHostInList } from '@/core/storage';
import type {
  FieldSnapshot,
  FormSnapshot,
  VaultConfig,
  VaultLockState,
  VaultStats,
} from '@/core/types';
import {
  HistoryIcon,
  LockIcon,
  PauseIcon,
  PlayIcon,
  RestoreIcon,
  SettingsIcon,
  VaultLogoIcon,
} from '@/ui/Icons';

export function PopupApp(): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [tabId, setTabId] = useState<number | null>(null);
  const [hostname, setHostname] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [config, setConfig] = useState<VaultConfig | null>(null);
  const [lockState, setLockState] = useState<VaultLockState>({ mode: 'auto', locked: false });
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [form, setForm] = useState<FormSnapshot | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      const activeId = typeof activeTab?.id === 'number' ? activeTab.id : null;
      const rawUrl = activeTab?.url ?? '';
      setTabId(activeId);

      let urlKey = '';
      let host = '';
      if (
        rawUrl &&
        (rawUrl.startsWith('http://') ||
          rawUrl.startsWith('https://') ||
          rawUrl.startsWith('file://'))
      ) {
        const parsed = getCanonicalUrl(rawUrl);
        urlKey = parsed.canonicalUrl;
        try {
          host = new URL(rawUrl).hostname;
        } catch {
          host = '';
        }
      }
      setCanonicalUrl(urlKey);
      setHostname(host);

      const cfgRes = await sendBackgroundMessage<
        Extract<
          BackgroundResponse,
          { ok: true; config: VaultConfig; lockState: VaultLockState; stats: VaultStats }
        >
      >({ type: 'GET_CONFIG' });

      if (cfgRes.ok) {
        setConfig(cfgRes.config);
        setLockState(cfgRes.lockState);
        setStats(cfgRes.stats);
      }

      if (urlKey) {
        const pageRes = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; form: FormSnapshot | null; locked: boolean }>
        >({
          type: 'GET_PAGE_DRAFTS',
          canonicalUrl: urlKey,
        });
        if (pageRes.ok) {
          setForm(pageRes.form);
          if (pageRes.locked) {
            setLockState({ mode: 'passphrase', locked: true });
          }
        }
      } else {
        setForm(null);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read tab');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const isPaused = Boolean(
    hostname && config && isHostInList(hostname, config.exclusions.pausedDomains)
  );
  const isBlocked = Boolean(
    hostname && config && isHostInList(hostname, config.exclusions.blockedDomains)
  );

  const sendToActiveTab = async (req: ContentRequest): Promise<ContentResponse | null> => {
    if (tabId === null) return null;
    try {
      return (await browser.tabs.sendMessage(tabId, req)) as ContentResponse;
    } catch {
      setErrorMessage('Unavailable on this page');
      return null;
    }
  };

  const handleRestoreEntireForm = async () => {
    if (!form?.fields.length || busy) return;
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await sendToActiveTab({ type: 'RESTORE_PAGE', snapshots: form.fields });
      if (res && res.ok && 'result' in res) {
        setStatusMessage(`Restored ${res.result.restoredCount} of ${form.fields.length}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreOne = async (snapshot: FieldSnapshot) => {
    if (busy) return;
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await sendToActiveTab({ type: 'RESTORE_SINGLE', snapshot });
      if (res && res.ok && 'fieldResult' in res) {
        setStatusMessage(
          res.fieldResult.restored
            ? `Restored ${snapshot.payload.label || snapshot.payload.name || 'field'}`
            : 'Field not found on page'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenOverlay = async () => {
    await sendToActiveTab({ type: 'OPEN_OVERLAY' });
    window.close();
  };

  const handleTogglePause = async () => {
    if (!hostname) return;
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; config: VaultConfig; paused: boolean }>
    >({
      type: 'TOGGLE_SITE_PAUSE',
      hostname,
    });
    if (res.ok) {
      setConfig(res.config);
      setStatusMessage(res.paused ? `Paused on ${hostname}` : `Resumed on ${hostname}`);
    }
  };

  const handleLock = async () => {
    await sendBackgroundMessage({ type: 'LOCK_VAULT' });
    await refresh();
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; unlocked: boolean }>
      >({
        type: 'UNLOCK_VAULT',
        passphrase,
      });
      if (res.ok && res.unlocked) {
        setPassphrase('');
        await refresh();
      } else {
        setErrorMessage('Incorrect passphrase');
      }
    } finally {
      setBusy(false);
    }
  };

  const openExplorer = async () => {
    await browser.runtime.openOptionsPage();
    window.close();
  };

  return (
    <div className="popup-shell">
      <header className="popup-header">
        <div className="popup-brand">
          <VaultLogoIcon size={20} />
          <h1>FormUndo</h1>
        </div>
        <div className="popup-actions">
          {hostname && !isBlocked ? (
            <button
              type="button"
              className={`dv-btn dv-btn-sm ${isPaused ? 'dv-btn-primary' : 'dv-btn-ghost'}`}
              onClick={handleTogglePause}
            >
              {isPaused ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
              <span>{isPaused ? 'Resume' : 'Pause'}</span>
            </button>
          ) : null}
          {lockState.mode === 'passphrase' && !lockState.locked ? (
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
              aria-label="Lock vault"
              title="Lock vault"
              onClick={handleLock}
            >
              <LockIcon size={15} />
            </button>
          ) : null}
          <button
            type="button"
            className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
            aria-label="Open explorer and settings"
            title="Explorer & Settings"
            onClick={openExplorer}
          >
            <SettingsIcon size={15} />
          </button>
        </div>
      </header>

      {statusMessage ? (
        <div className="dv-banner" role="status">
          {statusMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div className="dv-banner dv-banner-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      <main className="popup-card">
        <div className="popup-card-head">
          <span className="popup-host">{hostname || 'Current tab'}</span>
          {lockState.locked ? (
            <span className="popup-status popup-status-warn">Locked</span>
          ) : isBlocked ? (
            <span className="popup-status popup-status-danger">Blocked</span>
          ) : isPaused ? (
            <span className="popup-status popup-status-warn">Paused</span>
          ) : form && form.fields.length > 0 ? (
            <span className="popup-status">
              <strong>{form.fields.length}</strong> {form.fields.length === 1 ? 'field' : 'fields'}
            </span>
          ) : (
            <span className="popup-status">Ready</span>
          )}
        </div>

        {loading ? (
          <div className="popup-empty">
            <span className="popup-empty-sub">Loading drafts…</span>
          </div>
        ) : lockState.locked ? (
          <form onSubmit={handleUnlock} className="popup-lock-form">
            <input
              type="password"
              className="dv-input"
              placeholder="Vault passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoFocus
            />
            <button type="submit" className="dv-btn dv-btn-primary" disabled={busy || !passphrase}>
              <LockIcon size={14} />
              <span>{busy ? 'Unlocking…' : 'Unlock Vault'}</span>
            </button>
          </form>
        ) : form && form.fields.length > 0 ? (
          <>
            <div className="popup-cta-row">
              <button
                type="button"
                className="dv-btn dv-btn-brand"
                onClick={handleRestoreEntireForm}
                disabled={busy}
              >
                <RestoreIcon size={14} />
                <span>Restore form ({form.fields.length})</span>
              </button>
              <button
                type="button"
                className="dv-btn"
                onClick={handleOpenOverlay}
                title="Open timeline (Alt+Shift+R)"
              >
                <HistoryIcon size={14} />
                <span>Timeline</span>
              </button>
            </div>

            <div className="popup-field-list">
              {form.fields.map((field) => {
                const label =
                  field.payload.label ||
                  field.payload.name ||
                  field.payload.placeholder ||
                  `${field.kind} #${field.fingerprintMeta.fieldIndex + 1}`;
                const preview = field.payload.value.slice(0, 68);
                return (
                  <div key={field.fieldKey} className="popup-field-row">
                    <div className="popup-field-copy">
                      <div className="popup-field-title">
                        <span className="popup-field-name">{label}</span>
                        {field.reason === 'pre-wipe' ? (
                          <span className="dv-badge dv-badge-warn">Pre-wipe</span>
                        ) : null}
                      </div>
                      <div className="popup-field-preview">
                        {preview}
                        {field.payload.value.length > 68 ? '…' : ''}
                      </div>
                      <div className="popup-field-meta">
                        {field.wordCount}w · {formatRelativeTime(field.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="dv-btn dv-btn-sm"
                      onClick={() => handleRestoreOne(field)}
                      disabled={busy}
                    >
                      Undo
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="popup-empty">
            <div className="popup-empty-title">No drafts on this page</div>
            <div className="popup-empty-sub">
              {canonicalUrl
                ? 'Drafts save automatically while you type'
                : 'Open a webpage to capture form drafts'}
            </div>
          </div>
        )}
      </main>

      <section aria-label="Vault totals">
        <div className="popup-stats-bar">
          <div className="popup-stats-cell">
            <span className="popup-stats-value">{stats ? stats.totalSnapshots : 0}</span>
            <span className="popup-stats-label">Snapshots</span>
          </div>
          <div className="popup-stats-cell">
            <span className="popup-stats-value">{stats ? stats.uniqueUrls : 0}</span>
            <span className="popup-stats-label">Pages</span>
          </div>
          <div className="popup-stats-cell">
            <span className="popup-stats-value">
              {stats ? formatBytes(stats.estimatedBytes) : '0 B'}
            </span>
            <span className="popup-stats-label">Storage</span>
          </div>
        </div>
      </section>
    </div>
  );
}
