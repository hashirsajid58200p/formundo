import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { authorizeGoogleDrive } from '@/core/cloudOAuth';
import type { CloudSyncPublicStatus } from '@/core/cloudSyncTypes';
import { formatBytes, formatRelativeTime } from '@/core/diff';
import { getCanonicalUrl } from '@/core/fingerprint';
import {
  sendBackgroundMessage,
  type BackgroundResponse,
  type ContentRequest,
  type ContentResponse,
} from '@/core/messages';
import {
  CURRENT_DATA_CONSENT_VERSION,
  hasDataConsent,
  isHostAllowedAlways,
  isHostInList,
} from '@/core/storage';
import { describeWhyDraftSaved, describeWhyProfileSaved } from '@/core/whySaved';
import type {
  DraftSession,
  FieldSnapshot,
  FormSnapshot,
  PendingReviewEntry,
  ProfileFieldEntry,
  VaultConfig,
  VaultLockState,
  VaultStats,
} from '@/core/types';
import {
  BrandMark,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DiscordIcon,
  FlagIcon,
  GitHubIcon,
  GlobeIcon,
  HistoryIcon,
  LockIcon,
  RestoreIcon,
  SettingsIcon,
  SUPPORT_LINKS,
  UserIcon,
  XIcon,
} from '@/ui/Icons';

function formatSessionLabel(canonicalUrl: string, fallbackTitle: string): string {
  try {
    const u = new URL(canonicalUrl);
    const path = u.pathname === '/' ? '' : u.pathname;
    return `${u.hostname}${path}`;
  } catch {
    return fallbackTitle || canonicalUrl;
  }
}

export function PopupApp(): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [tabId, setTabId] = useState<number | null>(null);
  const [hostname, setHostname] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [config, setConfig] = useState<VaultConfig | null>(null);
  const [lockState, setLockState] = useState<VaultLockState>({ mode: 'auto', locked: false });
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [form, setForm] = useState<FormSnapshot | null>(null);
  const [profileFields, setProfileFields] = useState<ProfileFieldEntry[]>([]);
  const [pendingReviews, setPendingReviews] = useState<PendingReviewEntry[]>([]);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Set<string>>(new Set());
  const [cloudStatus, setCloudStatus] = useState<CloudSyncPublicStatus | null>(null);
  const [sessions, setSessions] = useState<DraftSession[]>([]);
  const [expandedUrl, setExpandedUrl] = useState<string | null>(null);
  const [expandedForms, setExpandedForms] = useState<Record<string, FormSnapshot | null>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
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
      const isRestrictedScheme =
        rawUrl.startsWith('chrome://') ||
        rawUrl.startsWith('chrome-extension://') ||
        rawUrl.startsWith('edge://') ||
        rawUrl.startsWith('about:') ||
        rawUrl.startsWith('moz-extension://') ||
        rawUrl.startsWith('https://chromewebstore.google.com/');

      if (
        rawUrl &&
        (rawUrl.startsWith('http://') ||
          rawUrl.startsWith('https://') ||
          rawUrl.startsWith('file://')) &&
        !isRestrictedScheme
      ) {
        const parsed = getCanonicalUrl(rawUrl);
        urlKey = parsed.canonicalUrl;
        try {
          host = new URL(rawUrl).hostname;
        } catch {
          host = '';
        }
      } else if (activeId !== null && !isRestrictedScheme) {
        // Without the broad "tabs" permission, activeTab.url may be absent when popup.html is opened directly.
        try {
          const ping = (await browser.tabs.sendMessage(activeId, {
            type: 'PING_CONTENT',
          })) as ContentResponse;
          if (ping && ping.ok && 'canonicalUrl' in ping) {
            urlKey = ping.canonicalUrl;
            host = ping.hostname;
          }
        } catch {
          // Non-injectable tab (chrome://, options, etc.)
        }
      }
      setCanonicalUrl(urlKey);
      setHostname(host);

      const [cfgRes, listRes, profileRes, pendingRes, cloudRes] = await Promise.all([
        sendBackgroundMessage<
          Extract<
            BackgroundResponse,
            { ok: true; config: VaultConfig; lockState: VaultLockState; stats: VaultStats }
          >
        >({ type: 'GET_CONFIG' }),
        sendBackgroundMessage<
          Extract<
            BackgroundResponse,
            { ok: true; sessions: DraftSession[]; stats: VaultStats; locked: boolean }
          >
        >({ type: 'LIST_SESSIONS' }),
        sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; locked: boolean; fields: ProfileFieldEntry[] }>
        >({ type: 'GET_PROFILE' }),
        sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; locked: boolean; pending: PendingReviewEntry[] }>
        >({ type: 'GET_PENDING_REVIEWS' }),
        sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; cloudStatus: CloudSyncPublicStatus }>
        >({ type: 'CLOUD_GET_STATUS' }),
      ]);

      if (cfgRes.ok) {
        setConfig(cfgRes.config);
        setLockState(cfgRes.lockState);
        setStats(cfgRes.stats);
      }

      if (listRes.ok) {
        setStats(listRes.stats);
        setSessions(listRes.sessions);
        if (listRes.locked) {
          setLockState({ mode: 'passphrase', locked: true });
        }
      }

      if (profileRes.ok && !profileRes.locked) {
        setProfileFields(profileRes.fields);
      } else {
        setProfileFields([]);
      }

      if (pendingRes.ok && !pendingRes.locked) {
        setPendingReviews(pendingRes.pending);
        setSelectedPendingIds(new Set(pendingRes.pending.map((p) => p.id)));
      } else {
        setPendingReviews([]);
        setSelectedPendingIds(new Set());
      }

      if (cloudRes.ok) {
        setCloudStatus(cloudRes.cloudStatus);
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

  useEffect(() => {
    if (!copiedId) return;
    const t = setTimeout(() => setCopiedId(null), 1500);
    return () => clearTimeout(t);
  }, [copiedId]);

  const isPaused = Boolean(
    hostname && config && isHostInList(hostname, config.exclusions.pausedDomains)
  );
  const isBlocked = Boolean(
    hostname && config && isHostInList(hostname, config.exclusions.blockedDomains)
  );
  const isAlwaysAllowed = Boolean(hostname && config && isHostAllowedAlways(hostname, config));

  const recentSessions = useMemo(() => {
    const excludeCurrent = Boolean(form && form.fields.length > 0 && canonicalUrl);
    return sessions
      .filter((s) => !(excludeCurrent && s.canonicalUrl === canonicalUrl))
      .slice(0, 4);
  }, [sessions, form, canonicalUrl]);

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

  const handleCopyField = async (snapshot: FieldSnapshot) => {
    try {
      await navigator.clipboard.writeText(snapshot.payload.value);
      setCopiedId(snapshot.id);
    } catch {
      setErrorMessage('Clipboard access denied');
    }
  };

  const handleOpenOverlay = async () => {
    await sendToActiveTab({ type: 'OPEN_OVERLAY' });
    window.close();
  };

  const handleAutofillProfile = async () => {
    if (!profileFields.length || busy) return;
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await sendToActiveTab({ type: 'AUTOFILL_PROFILE', fields: profileFields });
      if (res && res.ok && 'filledCount' in res) {
        setStatusMessage(
          res.filledCount > 0
            ? `Filled ${res.filledCount} ${res.filledCount === 1 ? 'field' : 'fields'} from Profile`
            : 'No empty matching fields on this page'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleNeverOnSite = async () => {
    if (!hostname || busy) return;
    setBusy(true);
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
      >({
        type: 'ADD_BLOCKED_DOMAIN',
        domain: hostname,
      });
      if (res.ok) {
        setConfig(res.config);
        setStatusMessage(`Never on ${hostname}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAlwaysHelpOnSite = async () => {
    if (!hostname || busy) return;
    setBusy(true);
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
      >({
        type: isAlwaysAllowed ? 'REMOVE_ALLOWED_DOMAIN' : 'ADD_ALLOWED_DOMAIN',
        domain: hostname,
      });
      if (res.ok) {
        setConfig(res.config);
        setStatusMessage(
          isAlwaysAllowed
            ? `Default rules restored on ${hostname}`
            : `Always helping on ${hostname} (secrets still blocked)`
        );
      }
    } finally {
      setBusy(false);
    }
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
      setStatusMessage(res.paused ? `Paused on ${hostname}` : `Active on ${hostname}`);
    }
  };

  const handleToggleExpandSession = async (url: string) => {
    if (expandedUrl === url) {
      setExpandedUrl(null);
      return;
    }
    setExpandedUrl(url);
    if (url in expandedForms) return;

    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; form: FormSnapshot | null; locked: boolean }>
    >({
      type: 'GET_PAGE_DRAFTS',
      canonicalUrl: url,
    });
    if (res.ok && !res.locked) {
      setExpandedForms((prev) => ({ ...prev, [url]: res.form }));
    }
  };

  const handleDeleteSession = async (url: string) => {
    await sendBackgroundMessage({ type: 'DELETE_URL', canonicalUrl: url });
    if (expandedUrl === url) setExpandedUrl(null);
    setExpandedForms((prev) => {
      const next = { ...prev };
      delete next[url];
      return next;
    });
    await refresh();
  };

  const handleReconnectCloud = async () => {
    if (busy || !cloudStatus) return;
    if (cloudStatus.provider !== 'google-drive') {
      await browser.runtime.openOptionsPage();
      window.close();
      return;
    }
    setBusy(true);
    setErrorMessage('');
    try {
      const connection = await authorizeGoogleDrive();
      const res = await sendBackgroundMessage<BackgroundResponse>({
        type: 'CLOUD_CONNECT',
        connection,
      });
      if (!res.ok) throw new Error(res.error);
      setStatusMessage('Reconnected to Google Drive.');
      await refresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not reconnect Google Drive');
    } finally {
      setBusy(false);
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

  const handleSaveSelectedPending = async () => {
    const checkedIds = pendingReviews
      .filter((item) => selectedPendingIds.has(item.id))
      .map((item) => item.id);
    const uncheckedIds = pendingReviews
      .filter((item) => !selectedPendingIds.has(item.id))
      .map((item) => item.id);
    if (!checkedIds.length || busy) return;
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; accepted: number }>
      >({ type: 'ACCEPT_PENDING_REVIEW', ids: checkedIds });
      if (uncheckedIds.length > 0) {
        await sendBackgroundMessage({ type: 'DISMISS_PENDING_REVIEW', ids: uncheckedIds });
      }
      if (res.ok) {
        setStatusMessage(
          `Saved ${res.accepted} ${res.accepted === 1 ? 'item' : 'items'} to Profile`
        );
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptPending = async (ids: string[]) => {
    if (!ids.length || busy) return;
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; accepted: number }>
      >({ type: 'ACCEPT_PENDING_REVIEW', ids });
      if (res.ok) {
        setStatusMessage(
          `Saved ${res.accepted} ${res.accepted === 1 ? 'item' : 'items'} to Profile`
        );
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDismissPending = async (ids: string[]) => {
    if (!ids.length || busy) return;
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await sendBackgroundMessage({ type: 'DISMISS_PENDING_REVIEW', ids });
      setStatusMessage('Pending items discarded');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptConsent = async () => {
    setBusy(true);
    setErrorMessage('');
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
      >({
        type: 'UPDATE_CONFIG',
        patch: {
          dataConsentAccepted: true,
          dataConsentAcceptedAt: Date.now(),
          dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,
        },
      });
      if (res.ok) {
        setConfig(res.config);
        setStatusMessage('FormUndo is now active on real forms.');
        await refresh();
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
          <BrandMark size={22} />
          <h1>
            Form<span className="popup-brand-accent">Undo</span>
          </h1>
        </div>
        <div className="popup-actions">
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
            aria-label="Open settings"
            title="Settings"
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

      {config && !hasDataConsent(config) ? (
        <section
          className="popup-card"
          aria-label="Data handling agreement"
          data-testid="popup-data-consent-card"
          style={{ border: '1.5px solid #000000', background: '#F6F4F1' }}
        >
          <div className="popup-card-head">
            <span className="popup-host">Before we start</span>
            <span className="dv-badge dv-badge-warn">Paused</span>
          </div>
          <p className="dv-muted-note" style={{ margin: '6px 0 8px', fontSize: 12, lineHeight: 1.45 }}>
            FormUndo stays paused until you agree:
          </p>
          <ul
            style={{
              margin: '0 0 10px',
              paddingLeft: 16,
              fontSize: 11.5,
              lineHeight: 1.45,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <li>Saves long form answers locally (encrypted, 3-day default).</li>
            <li>Saves profile links only when you tick and confirm.</li>
            <li>Never saves passwords, OTP codes, cards, CNIC, AI chats, or searches.</li>
            <li>Zero FormUndo servers or tracking. Optional Google Drive sync uses only your own hidden app folder.</li>
          </ul>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              data-testid="popup-accept-consent-btn"
              disabled={busy}
              onClick={() => void handleAcceptConsent()}
            >
              I agree — enable FormUndo
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm"
              onClick={openExplorer}
            >
              Details
            </button>
          </div>
        </section>
      ) : null}

      {cloudStatus?.connected && cloudStatus.needsReconnect ? (
        <section
          className="popup-card"
          aria-label="Cloud sync reconnect"
          data-testid="popup-cloud-reconnect"
        >
          <div className="popup-card-head">
            <span className="popup-host">Cloud sync paused</span>
            <span className="dv-badge dv-badge-warn">Reconnect</span>
          </div>
          <p className="dv-muted-note" style={{ margin: '4px 0 8px', fontSize: 12 }}>
            Your {cloudStatus.provider === 'google-drive' ? 'Google Drive' : 'cloud'} session
            expired. Reconnect to resume background sync.
          </p>
          <div className="popup-cta-row">
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              disabled={busy}
              onClick={() => void handleReconnectCloud()}
            >
              Reconnect
            </button>
          </div>
        </section>
      ) : null}

      {!lockState.locked && pendingReviews.length > 0 ? (
        <section
          className="popup-card"
          aria-label="Pending profile items"
          data-testid="popup-pending-reviews"
        >
          <div className="popup-card-head">
            <span className="popup-host">Save to Profile?</span>
            <span className="dv-badge dv-badge-brand dv-num">{pendingReviews.length} pending</span>
          </div>
          <div className="popup-field-list">
            {pendingReviews.map((item) => (
              <div key={item.id} className="popup-field-row">
                <input
                  type="checkbox"
                  checked={selectedPendingIds.has(item.id)}
                  aria-label={`Select ${item.label || item.fieldKey}`}
                  onChange={(e) => {
                    setSelectedPendingIds((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(item.id);
                      else next.delete(item.id);
                      return next;
                    });
                  }}
                  style={{ flexShrink: 0, width: 14, height: 14, cursor: 'pointer' }}
                />
                <div className="popup-field-copy">
                  <span className="popup-field-name">{item.label || item.fieldKey}</span>
                  <span className="popup-field-preview" title={item.value}>
                    {item.value.length > 60 ? `${item.value.slice(0, 57)}…` : item.value}
                  </span>
                  <span className="popup-field-meta">
                    Why: {describeWhyProfileSaved(item)}
                  </span>
                </div>
                <div className="popup-field-actions">
                  <button
                    type="button"
                    className="dv-btn dv-btn-sm"
                    disabled={busy}
                    onClick={() => void handleAcceptPending([item.id])}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="dv-btn dv-btn-ghost dv-btn-sm"
                    aria-label={`Wrong field ${item.label || item.fieldKey}`}
                    disabled={busy}
                    onClick={() => void handleDismissPending([item.id])}
                  >
                    Wrong field
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="popup-cta-row">
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              disabled={busy || selectedPendingIds.size === 0}
              onClick={() => void handleSaveSelectedPending()}
            >
              {selectedPendingIds.size === pendingReviews.length
                ? `Save all (${pendingReviews.length})`
                : `Save selected (${selectedPendingIds.size})`}
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-sm"
              disabled={busy}
              onClick={() => void handleDismissPending(pendingReviews.map((item) => item.id))}
            >
              Discard
            </button>
          </div>
        </section>
      ) : null}

      <main className="popup-card">
        <div className="popup-card-head">
          <span className="popup-host">{hostname || 'Current tab'}</span>
          <div className="popup-head-right">
            {lockState.locked ? (
              <span className="popup-status popup-status-warn">Locked</span>
            ) : isBlocked ? (
              <span className="popup-status popup-status-danger">Blocked</span>
            ) : hostname ? (
              <>
                <button
                  type="button"
                  className="popup-link-btn"
                  data-testid="popup-always-site"
                  title={
                    isAlwaysAllowed
                      ? `Stop always helping on ${hostname}`
                      : `Always help on ${hostname} (never overrides secrets/OTP/card protection)`
                  }
                  onClick={() => void handleAlwaysHelpOnSite()}
                  disabled={busy}
                >
                  {isAlwaysAllowed ? 'Always helping ✓' : 'Always help on this site'}
                </button>
                <button
                  type="button"
                  className="popup-link-btn"
                  data-testid="popup-never-site"
                  title={`Block FormUndo permanently on ${hostname}`}
                  onClick={() => void handleNeverOnSite()}
                  disabled={busy}
                >
                  Never on this site
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!isPaused}
                  aria-label="Auto-save on this site"
                  className="dv-switch"
                  onClick={handleTogglePause}
                >
                  <span className="dv-switch-thumb" aria-hidden="true" />
                </button>
              </>
            ) : (
              <span className="popup-status">Ready</span>
            )}
          </div>
        </div>

        {loading ? (
          <div className="popup-empty">Loading drafts…</div>
        ) : lockState.locked ? (
          <form onSubmit={handleUnlock} className="popup-lock-form">
            <div className="popup-mascot-row">
              <img
                src="/icons/mascot-security.png"
                alt=""
                width={38}
                height={38}
                className="popup-mascot-img"
              />
              <span className="popup-empty">FormUndo is locked</span>
            </div>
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
                <span>Restore all ({form.fields.length})</span>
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
                  `${field.kind || 'field'} #${Number.isFinite(field.fingerprintMeta?.fieldIndex) ? field.fingerprintMeta.fieldIndex + 1 : 1}`;
                const preview = field.payload.value.slice(0, 60);
                return (
                  <div key={field.fieldKey} className="popup-field-row">
                    <div className="popup-field-copy">
                      <div className="popup-field-title">
                        <span className="popup-field-name">{label}</span>
                        {field.reason === 'pre-wipe' ? (
                          <span className="dv-badge dv-badge-warn">Saved before clear</span>
                        ) : null}
                      </div>
                      <div className="popup-field-preview">
                        {preview}
                        {field.payload.value.length > 60 ? '…' : ''}
                      </div>
                      <div className="popup-field-meta">
                        Why: {describeWhyDraftSaved(field)}
                      </div>
                    </div>
                    <div className="popup-field-actions">
                      <button
                        type="button"
                        className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                        aria-label={`Copy ${label}`}
                        title="Copy"
                        onClick={() => void handleCopyField(field)}
                      >
                        {copiedId === field.id ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                      </button>
                      <button
                        type="button"
                        className="dv-btn dv-btn-sm"
                        onClick={() => handleRestoreOne(field)}
                        disabled={busy}
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        className="dv-btn dv-btn-ghost dv-btn-sm"
                        disabled={busy}
                        onClick={async () => {
                          await sendBackgroundMessage({ type: 'DELETE_SNAPSHOT', id: field.id });
                          setStatusMessage('Marked wrong field & removed');
                          await refresh();
                        }}
                      >
                        Wrong field
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {canonicalUrl && isPaused && !isBlocked ? (
              <div className="popup-mascot-row">
                <img
                  src="/icons/mascot-sleeping.png"
                  alt=""
                  width={34}
                  height={34}
                  className="popup-mascot-img"
                />
                <span className="popup-empty">Paused on this site</span>
              </div>
            ) : (
              <div className="popup-empty">
                {!canonicalUrl
                  ? 'Open any webpage to save drafts'
                  : isBlocked
                    ? 'Off on this site'
                    : 'Ready — saves automatically as you type'}
              </div>
            )}
            {canonicalUrl && !isBlocked && profileFields.length > 0 ? (
              <button
                type="button"
                className="dv-btn dv-btn-brand"
                onClick={() => void handleAutofillProfile()}
                disabled={busy}
              >
                <UserIcon size={14} />
                <span>Fill my details</span>
              </button>
            ) : null}
          </>
        )}
      </main>

      {!lockState.locked && recentSessions.length > 0 ? (
        <section className="popup-card" aria-label="Saved sites">
          <div className="popup-card-head">
            <span className="popup-host">Saved sites</span>
            <span className="popup-status">{recentSessions.length}</span>
          </div>

          <div className="popup-site-list">
            {recentSessions.map((session) => {
              const expanded = expandedUrl === session.canonicalUrl;
              const sessionForm = expandedForms[session.canonicalUrl];
              return (
                <div key={session.canonicalUrl} className="popup-site-block">
                  <div className="popup-site-row">
                    <button
                      type="button"
                      className="popup-site-toggle"
                      aria-expanded={expanded}
                      onClick={() => void handleToggleExpandSession(session.canonicalUrl)}
                    >
                      {expanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
                      <div className="popup-site-info">
                        <span className="popup-site-path">
                          {formatSessionLabel(session.canonicalUrl, session.pageTitle)}
                        </span>
                        <span className="popup-site-meta">
                          {session.fieldCount} {session.fieldCount === 1 ? 'field' : 'fields'},{' '}
                          {formatRelativeTime(session.lastUpdatedAt)}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                      aria-label={`Delete drafts for ${session.pageTitle}`}
                      title="Delete page drafts"
                      onClick={() => void handleDeleteSession(session.canonicalUrl)}
                    >
                      <CloseIcon size={13} />
                    </button>
                  </div>

                  {expanded ? (
                    <div className="popup-site-fields">
                      {sessionForm === undefined ? (
                        <span className="popup-empty">Loading…</span>
                      ) : sessionForm?.fields.length ? (
                        sessionForm.fields.map((field) => {
                          const label =
                            field.payload.label ||
                            field.payload.name ||
                            field.payload.placeholder ||
                            `${field.kind || 'field'} #${Number.isFinite(field.fingerprintMeta?.fieldIndex) ? field.fingerprintMeta.fieldIndex + 1 : 1}`;
                          return (
                            <div key={field.fieldKey} className="popup-site-field">
                              <div className="popup-field-copy">
                                <span className="popup-field-name">{label}</span>
                                <span className="popup-field-preview">
                                  {field.payload.value.slice(0, 48)}
                                  {field.payload.value.length > 48 ? '…' : ''}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                                aria-label={`Copy ${label}`}
                                title="Copy"
                                onClick={() => void handleCopyField(field)}
                              >
                                {copiedId === field.id ? (
                                  <CheckIcon size={13} />
                                ) : (
                                  <CopyIcon size={13} />
                                )}
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <span className="popup-empty">No saved fields</span>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="popup-footer">
        <span className="popup-footer-meta">
          {stats
            ? `${stats.totalSnapshots} ${stats.totalSnapshots === 1 ? 'draft' : 'drafts'} (${formatBytes(stats.estimatedBytes)})`
            : '0 drafts (0 B)'}
        </span>
        <button type="button" className="popup-link-btn" onClick={openExplorer}>
          All drafts
        </button>
      </div>

      <footer className="popup-support-footer" aria-label="Support and social links">
        <a
          href={SUPPORT_LINKS.patreon}
          target="_blank"
          rel="noopener noreferrer"
          className="tip-banner-link"
          aria-label="Buy me time — Support me on Patreon"
          data-testid="link-patreon"
        >
          <img
            src="/icons/tip-patreon-banner.png"
            alt="Buy me time — Support me on Patreon"
            width={1380}
            height={300}
            className="tip-banner-img"
          />
        </a>

        <div className="follow-row">
          <a
            href={SUPPORT_LINKS.issues}
            target="_blank"
            rel="noopener noreferrer"
            className="popup-report-link"
            data-testid="link-report-issue"
          >
            <FlagIcon size={12} />
            <span>Report Issue</span>
          </a>
          <div className="follow-links">
            <a
              href={SUPPORT_LINKS.website}
              target="_blank"
              rel="noopener noreferrer"
              className="social-icon-link social-website"
              aria-label="Visit FormUndo website"
              title="formundo.xyz"
              data-testid="link-website"
            >
              <GlobeIcon size={14} />
            </a>
            <a
              href={SUPPORT_LINKS.x}
              target="_blank"
              rel="noopener noreferrer"
              className="social-icon-link social-x"
              aria-label="Follow on X"
              title="X (@hs58200p)"
              data-testid="link-x"
            >
              <XIcon size={13} />
            </a>
            <a
              href={SUPPORT_LINKS.discord}
              target="_blank"
              rel="noopener noreferrer"
              className="social-icon-link social-discord"
              aria-label="Connect on Discord"
              title="Discord"
              data-testid="link-discord"
            >
              <DiscordIcon size={14} />
            </a>
            <a
              href={SUPPORT_LINKS.github}
              target="_blank"
              rel="noopener noreferrer"
              className="social-icon-link social-github"
              aria-label="Follow on GitHub"
              title="GitHub"
              data-testid="link-github"
            >
              <GitHubIcon size={14} />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
