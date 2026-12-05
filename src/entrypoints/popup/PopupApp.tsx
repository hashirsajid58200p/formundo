import React, { useCallback, useEffect, useState } from 'react';
import { formatRelativeTime } from '@/core/diff';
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
  VaultTheme,
} from '@/core/types';
import {
  ExternalIcon,
  LockIcon,
  MoonIcon,
  PauseIcon,
  RestoreIcon,
  ShieldIcon,
  SunIcon,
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

  const applyTheme = (theme: VaultTheme) => {
    document.documentElement.setAttribute('data-theme', theme);
  };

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
        applyTheme(cfgRes.config.theme);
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
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read active tab');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const currentTheme: VaultTheme = config?.theme ?? 'dark';
  const isPaused = Boolean(
    hostname && config && isHostInList(hostname, config.exclusions.pausedDomains)
  );
  const isBlocked = Boolean(
    hostname && config && isHostInList(hostname, config.exclusions.blockedDomains)
  );

  const handleToggleTheme = async () => {
    const next: VaultTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
    >({
      type: 'UPDATE_CONFIG',
      patch: { theme: next },
    });
    if (res.ok) setConfig(res.config);
  };

  const sendToActiveTab = async (req: ContentRequest): Promise<ContentResponse | null> => {
    if (tabId === null) return null;
    try {
      return (await browser.tabs.sendMessage(tabId, req)) as ContentResponse;
    } catch {
      setErrorMessage('Content script unavailable on this page.');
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
        setStatusMessage(
          `Restored ${res.result.restoredCount} of ${form.fields.length} ${
            form.fields.length === 1 ? 'field' : 'fields'
          }`
        );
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
            ? `Restored "${snapshot.payload.label || snapshot.payload.name || 'field'}"`
            : 'Field not currently present on page'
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
      setStatusMessage(
        res.paused ? `Paused capture on ${hostname}` : `Resumed capture on ${hostname}`
      );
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
        setErrorMessage('Incorrect passphrase.');
      }
    } finally {
      setBusy(false);
    }
  };

  const openVaultExplorer = async () => {
    await browser.runtime.openOptionsPage();
    window.close();
  };

  return (
    <div style={{ width: 372, background: 'var(--dv-bg)', color: 'var(--dv-text)' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '13px 16px',
          borderBottom: '1px solid var(--dv-border)',
          background: 'var(--dv-surface)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <VaultLogoIcon size={26} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 650, fontSize: 14.5, letterSpacing: '-0.02em' }}>
              Form<span style={{ color: 'var(--dv-brand)' }}>Undo</span>
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--dv-text-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {hostname || 'Local Encrypted Drafts'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {lockState.locked ? (
            <span className="dv-badge dv-badge-amber">
              <LockIcon size={11} /> Locked
            </span>
          ) : isBlocked ? (
            <span className="dv-badge dv-badge-rose">Blocked</span>
          ) : isPaused ? (
            <span className="dv-badge dv-badge-amber">Paused</span>
          ) : (
            <span className="dv-badge dv-badge-brand">Protected</span>
          )}
          <button
            type="button"
            className="dv-btn dv-btn-ghost dv-icon-btn"
            aria-label={`Switch to ${currentTheme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${currentTheme === 'dark' ? 'light' : 'dark'} theme`}
            onClick={handleToggleTheme}
          >
            {currentTheme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
          </button>
        </div>
      </header>

      <main style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {statusMessage && (
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 12,
              background: 'var(--dv-feature-tint)',
              border: '1px solid var(--dv-brand-border)',
              color: 'var(--dv-text)',
              fontSize: 12,
            }}
          >
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 12,
              background: 'var(--dv-rose-bg)',
              border: '1px solid rgba(251, 113, 133, 0.35)',
              color: 'var(--dv-rose)',
              fontSize: 12,
            }}
          >
            {errorMessage}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '22px 0', textAlign: 'center', color: 'var(--dv-text-muted)' }}>
            Decrypting page drafts...
          </div>
        ) : lockState.locked ? (
          <form
            onSubmit={handleUnlock}
            className="dv-card"
            style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
              <LockIcon size={14} /> Vault Passphrase Required
            </div>
            <input
              type="password"
              className="dv-input"
              placeholder="Enter vault passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoFocus
            />
            <button type="submit" className="dv-btn dv-btn-primary" disabled={busy || !passphrase}>
              {busy ? 'Unlocking...' : 'Unlock Vault'}
            </button>
          </form>
        ) : form && form.fields.length > 0 ? (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="dv-btn dv-btn-primary"
                style={{ flex: 1 }}
                onClick={handleRestoreEntireForm}
                disabled={busy}
              >
                <RestoreIcon size={14} /> Restore Form ({form.fields.length})
              </button>
              <button
                type="button"
                className="dv-btn"
                onClick={handleOpenOverlay}
                title="Open Timeline Scrubber (Alt+Shift+R)"
              >
                Timeline
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: 244,
                overflowY: 'auto',
              }}
            >
              {form.fields.map((field) => {
                const label =
                  field.payload.label ||
                  field.payload.name ||
                  field.payload.placeholder ||
                  `${field.kind} #${field.fingerprintMeta.fieldIndex + 1}`;
                const preview = field.payload.value.slice(0, 72);
                return (
                  <div
                    key={field.fieldKey}
                    className="dv-card"
                    style={{
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 12.5,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {label}
                        </span>
                        {field.reason === 'pre-wipe' && (
                          <span className="dv-badge dv-badge-amber">
                            <ShieldIcon size={10} /> Pre-wipe
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--dv-text-secondary)',
                          marginTop: 2,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {preview}
                        {field.payload.value.length > 72 ? '...' : ''}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--dv-text-muted)', marginTop: 3 }}>
                        {field.wordCount}w · {field.charCount}c ·{' '}
                        {formatRelativeTime(field.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="dv-btn dv-btn-brand"
                      style={{ padding: '5px 11px', fontSize: 11.5 }}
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
          <div className="dv-card" style={{ padding: 15 }}>
            <div style={{ fontWeight: 600, fontSize: 13.5 }}>No drafts captured on this page</div>
            <p style={{ margin: '5px 0 0', fontSize: 12, color: 'var(--dv-text-secondary)' }}>
              {canonicalUrl
                ? 'Type in any non-sensitive form field or rich-text editor. Press Alt+Shift+R anytime to undo lost text.'
                : 'Open any webpage to start local AES-256-GCM form protection.'}
            </p>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {hostname && !isBlocked && (
            <button type="button" className="dv-btn" style={{ flex: 1 }} onClick={handleTogglePause}>
              <PauseIcon size={13} /> {isPaused ? 'Resume Site' : 'Pause Site'}
            </button>
          )}
          {lockState.mode === 'passphrase' && !lockState.locked && (
            <button type="button" className="dv-btn" onClick={handleLock}>
              <LockIcon size={13} /> Lock
            </button>
          )}
          <button
            type="button"
            className="dv-btn"
            style={{ flex: 1 }}
            onClick={openVaultExplorer}
          >
            <ExternalIcon size={13} /> Explorer
          </button>
        </div>
      </main>

      <footer
        style={{
          padding: '9px 16px',
          borderTop: '1px solid var(--dv-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--dv-text-muted)',
          background: 'var(--dv-surface)',
        }}
      >
        <span>AES-256-GCM · Local-only</span>
        <span>
          {stats ? `${stats.totalSnapshots} snapshots · ${stats.uniqueUrls} pages` : ''}
        </span>
      </footer>
    </div>
  );
}
