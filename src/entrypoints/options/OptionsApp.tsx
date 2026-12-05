import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { computeWordDiff, formatBytes, formatRelativeTime } from '@/core/diff';
import { sendBackgroundMessage, type BackgroundResponse } from '@/core/messages';
import type {
  DraftSession,
  FieldSnapshot,
  FormSnapshot,
  VaultConfig,
  VaultLockState,
  VaultStats,
  VaultTheme,
} from '@/core/types';
import {
  CloseIcon,
  CopyIcon,
  LockIcon,
  MoonIcon,
  SearchIcon,
  ShieldIcon,
  SunIcon,
  TrashIcon,
  UnlockIcon,
  VaultLogoIcon,
} from '@/ui/Icons';

type TabKey = 'explorer' | 'security' | 'rules';

export function OptionsApp(): React.ReactElement {
  const [tab, setTab] = useState<TabKey>('explorer');
  const [config, setConfig] = useState<VaultConfig | null>(null);
  const [lockState, setLockState] = useState<VaultLockState>({ mode: 'auto', locked: false });
  const [stats, setStats] = useState<VaultStats>({
    totalSnapshots: 0,
    uniqueUrls: 0,
    uniqueOrigins: 0,
    estimatedBytes: 0,
  });

  const [sessions, setSessions] = useState<DraftSession[]>([]);
  const [selectedUrl, setSelectedUrl] = useState<string>('');
  const [pageHistory, setPageHistory] = useState<FieldSnapshot[]>([]);
  const [pageForm, setPageForm] = useState<FormSnapshot | null>(null);
  const [selectedFieldKey, setSelectedFieldKey] = useState<string>('');
  const [versionIndex, setVersionIndex] = useState<number>(0);
  const [showDiff, setShowDiff] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<FieldSnapshot[] | null>(null);

  const [notice, setNotice] = useState<string>('');
  const [error, setError] = useState<string>('');

  const [unlockPass, setUnlockPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [disablePass, setDisablePass] = useState('');

  const [newDomain, setNewDomain] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const applyTheme = (theme: VaultTheme) => {
    document.documentElement.setAttribute('data-theme', theme);
  };

  const flashNotice = (msg: string) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? '' : curr)), 4500);
  };

  const loadVaultOverview = useCallback(async () => {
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

    const listRes = await sendBackgroundMessage<
      Extract<
        BackgroundResponse,
        { ok: true; sessions: DraftSession[]; stats: VaultStats; locked: boolean }
      >
    >({ type: 'LIST_SESSIONS' });

    if (listRes.ok) {
      setStats(listRes.stats);
      setSessions(listRes.sessions);
      if (listRes.locked) {
        setLockState({ mode: 'passphrase', locked: true });
      }
      if (listRes.sessions.length > 0) {
        setSelectedUrl((prev) =>
          listRes.sessions.some((s) => s.canonicalUrl === prev)
            ? prev
            : listRes.sessions[0]!.canonicalUrl
        );
      } else {
        setSelectedUrl('');
        setPageForm(null);
        setPageHistory([]);
      }
    }
  }, []);

  const loadSelectedPage = useCallback(async (url: string) => {
    if (!url) {
      setPageForm(null);
      setPageHistory([]);
      return;
    }
    const res = await sendBackgroundMessage<
      Extract<
        BackgroundResponse,
        { ok: true; form: FormSnapshot | null; history: FieldSnapshot[]; locked: boolean }
      >
    >({
      type: 'GET_PAGE_DRAFTS',
      canonicalUrl: url,
    });
    if (res.ok && !res.locked) {
      setPageForm(res.form);
      setPageHistory(res.history);
      const firstKey = res.form?.fields[0]?.fieldKey ?? '';
      setSelectedFieldKey((prev) =>
        res.form?.fields.some((f) => f.fieldKey === prev) ? prev : firstKey
      );
    }
  }, []);

  useEffect(() => {
    void loadVaultOverview();
  }, [loadVaultOverview]);

  useEffect(() => {
    if (!lockState.locked && selectedUrl) {
      void loadSelectedPage(selectedUrl);
    }
  }, [lockState.locked, selectedUrl, loadSelectedPage]);

  useEffect(() => {
    if (lockState.locked) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      void (async () => {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; snapshots: FieldSnapshot[]; locked: boolean }>
        >({
          type: 'SEARCH_SNAPSHOTS',
          query: trimmed,
        });
        if (res.ok && !res.locked) {
          setSearchResults(res.snapshots);
        }
      })();
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, lockState.locked]);

  const fieldVersions = useMemo(() => {
    return pageHistory
      .filter((item) => item.fieldKey === selectedFieldKey)
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [pageHistory, selectedFieldKey]);

  useEffect(() => {
    setVersionIndex(fieldVersions.length > 0 ? fieldVersions.length - 1 : 0);
  }, [selectedFieldKey, fieldVersions.length]);

  const currentSnap = fieldVersions[versionIndex];
  const prevSnap = versionIndex > 0 ? fieldVersions[versionIndex - 1] : undefined;

  const diffSegments = useMemo(() => {
    if (!currentSnap) return [];
    if (!showDiff || !prevSnap) {
      return [{ type: 'equal' as const, text: currentSnap.payload.value }];
    }
    return computeWordDiff(prevSnap.payload.value, currentSnap.payload.value);
  }, [currentSnap, prevSnap, showDiff]);

  const currentTheme: VaultTheme = config?.theme ?? 'dark';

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

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flashNotice('Copied draft text to clipboard.');
    } catch {
      setError('Unable to write to clipboard.');
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    await sendBackgroundMessage({ type: 'DELETE_SNAPSHOT', id });
    await loadVaultOverview();
    if (selectedUrl) await loadSelectedPage(selectedUrl);
    flashNotice('Snapshot deleted.');
  };

  const handleDeleteSite = async (url: string) => {
    await sendBackgroundMessage({ type: 'DELETE_URL', canonicalUrl: url });
    await loadVaultOverview();
    flashNotice('Removed all snapshots for page.');
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; unlocked: boolean; lockState: VaultLockState }>
    >({
      type: 'UNLOCK_VAULT',
      passphrase: unlockPass,
    });
    if (res.ok && res.unlocked) {
      setUnlockPass('');
      setLockState(res.lockState);
      await loadVaultOverview();
      flashNotice('Vault unlocked for this browser session.');
    } else {
      setError('Incorrect passphrase.');
    }
  };

  const handleEnablePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPass.trim().length < 6) {
      setError('Passphrase must be at least 6 characters.');
      return;
    }
    if (newPass !== confirmPass) {
      setError('Passphrases do not match.');
      return;
    }
    const res = await sendBackgroundMessage<BackgroundResponse>({
      type: 'ENABLE_LOCK',
      passphrase: newPass,
    });
    if (res.ok && 'lockState' in res) {
      setNewPass('');
      setConfirmPass('');
      setLockState(res.lockState);
      await loadVaultOverview();
      flashNotice('Vault re-encrypted with PBKDF2-SHA256 (310,000 iterations) + AES-256-GCM.');
    } else if (!res.ok) {
      setError(res.error);
    }
  };

  const handleLockNow = async () => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; lockState: VaultLockState }>
    >({ type: 'LOCK_VAULT' });
    if (res.ok) {
      setLockState(res.lockState);
      setSessions([]);
      setPageForm(null);
      setPageHistory([]);
      setSearchQuery('');
      setSearchResults(null);
      flashNotice('Vault locked. Session key purged from memory.');
    }
  };

  const handleDisablePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; disabled: boolean; lockState: VaultLockState }>
    >({
      type: 'DISABLE_LOCK',
      passphrase: disablePass,
    });
    if (res.ok && res.disabled) {
      setDisablePass('');
      setLockState(res.lockState);
      await loadVaultOverview();
      flashNotice('Passphrase lock disabled. Switched back to local auto-key AES-256-GCM.');
    } else {
      setError('Current passphrase was incorrect.');
    }
  };

  const handleExportBackup = async () => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; backupJson: string }>
    >({ type: 'EXPORT_BACKUP' });
    if (!res.ok) return;

    const blob = new Blob([res.backupJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `formundo-encrypted-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    flashNotice('Downloaded encrypted JSON vault backup.');
  };

  const handlePatchConfig = async (patch: Partial<VaultConfig>) => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
    >({
      type: 'UPDATE_CONFIG',
      patch,
    });
    if (res.ok) {
      setConfig(res.config);
      applyTheme(res.config.theme);
      flashNotice('Settings saved.');
    }
  };

  const handleAddBlockedDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
    >({
      type: 'ADD_BLOCKED_DOMAIN',
      domain: newDomain.trim(),
    });
    if (res.ok) {
      setConfig(res.config);
      setNewDomain('');
      flashNotice('Domain added to denylist.');
    }
  };

  const handleRemoveBlockedDomain = async (domain: string) => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
    >({
      type: 'REMOVE_BLOCKED_DOMAIN',
      domain,
    });
    if (res.ok) setConfig(res.config);
  };

  const handleUnpauseDomain = async (hostname: string) => {
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
    >({
      type: 'TOGGLE_SITE_PAUSE',
      hostname,
    });
    if (res.ok) setConfig(res.config);
  };

  const handleClearAll = async () => {
    await sendBackgroundMessage({ type: 'CLEAR_ALL' });
    setConfirmClearAll(false);
    await loadVaultOverview();
    flashNotice('All local snapshots permanently deleted.');
  };

  return (
    <div className="dv-shell">
      <header className="dv-topbar">
        <div className="dv-brand">
          <VaultLogoIcon size={32} />
          <div>
            <h1>
              Form<span style={{ color: 'var(--dv-brand)' }}>Undo</span> Explorer
            </h1>
            <p>Restore Lost Forms &amp; Encrypted Drafts · Local-Only AES-256-GCM</p>
          </div>
        </div>

        <div className="dv-topbar-right">
          <nav className="dv-tabs" aria-label="FormUndo sections">
            <button
              type="button"
              className={`dv-tab ${tab === 'explorer' ? 'active' : ''}`}
              onClick={() => setTab('explorer')}
            >
              Vault Explorer
            </button>
            <button
              type="button"
              className={`dv-tab ${tab === 'security' ? 'active' : ''}`}
              onClick={() => setTab('security')}
            >
              Security &amp; Lock
            </button>
            <button
              type="button"
              className={`dv-tab ${tab === 'rules' ? 'active' : ''}`}
              onClick={() => setTab('rules')}
            >
              Rules &amp; Storage
            </button>
          </nav>

          <button
            type="button"
            className="dv-btn dv-icon-btn"
            aria-label={`Switch to ${currentTheme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${currentTheme === 'dark' ? 'light' : 'dark'} theme`}
            onClick={handleToggleTheme}
          >
            {currentTheme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
          </button>
        </div>
      </header>

      {notice && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 16px',
            borderRadius: 14,
            border: '1px solid var(--dv-brand-border)',
            background: 'var(--dv-feature-tint)',
            color: 'var(--dv-text)',
          }}
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 16px',
            borderRadius: 14,
            border: '1px solid rgba(251, 113, 133, 0.38)',
            background: 'var(--dv-rose-bg)',
            color: 'var(--dv-rose)',
          }}
        >
          {error}
        </div>
      )}

      <section className="dv-stats-grid" aria-label="Vault summary">
        <div className="dv-stat-card dv-stat-card-accent">
          <div className="dv-stat-label">Encrypted Snapshots</div>
          <div className="dv-stat-value">{stats.totalSnapshots}</div>
        </div>
        <div className="dv-stat-card">
          <div className="dv-stat-label">Protected Pages</div>
          <div className="dv-stat-value">{stats.uniqueUrls}</div>
        </div>
        <div className="dv-stat-card">
          <div className="dv-stat-label">Local Storage Used</div>
          <div className="dv-stat-value">{formatBytes(stats.estimatedBytes)}</div>
        </div>
        <div className="dv-stat-card">
          <div className="dv-stat-label">Encryption Status</div>
          <div className="dv-stat-value" style={{ fontSize: 15, marginTop: 10 }}>
            {lockState.locked ? (
              <span className="dv-badge dv-badge-amber">
                <LockIcon size={12} /> Locked (PBKDF2)
              </span>
            ) : lockState.mode === 'passphrase' ? (
              <span className="dv-badge dv-badge-emerald">
                <UnlockIcon size={12} /> Unlocked (Passphrase)
              </span>
            ) : (
              <span className="dv-badge dv-badge-brand">AES-256-GCM Active</span>
            )}
          </div>
        </div>
      </section>

      {tab === 'explorer' && (
        <>
          {lockState.locked ? (
            <form
              onSubmit={handleUnlock}
              className="dv-panel"
              style={{ maxWidth: 420, margin: '24px auto' }}
            >
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <LockIcon size={16} /> Unlock FormUndo
              </h2>
              <p style={{ margin: 0, color: 'var(--dv-text-secondary)' }}>
                All snapshots in IndexedDB are encrypted with AES-256-GCM. Enter your passphrase to
                decrypt and inspect your timeline.
              </p>
              <input
                type="password"
                className="dv-input"
                placeholder="Vault passphrase"
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
                autoFocus
              />
              <button type="submit" className="dv-btn dv-btn-primary" disabled={!unlockPass}>
                Unlock Vault
              </button>
            </form>
          ) : (
            <>
              <div className="dv-search-wrap">
                <span className="dv-search-icon">
                  <SearchIcon size={15} />
                </span>
                <input
                  type="text"
                  className="dv-input dv-search-input"
                  placeholder="Search decrypted drafts across all sites, labels, or URLs..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {searchResults ? (
                <div className="dv-panel">
                  <div className="dv-field-row">
                    <h2>
                      Search Results ({searchResults.length}) for &ldquo;{searchQuery}&rdquo;
                    </h2>
                    <button
                      type="button"
                      className="dv-btn"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchResults(null);
                      }}
                    >
                      Clear Search
                    </button>
                  </div>
                  {searchResults.length === 0 ? (
                    <p style={{ color: 'var(--dv-text-muted)', margin: 0 }}>
                      No matching encrypted drafts found.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {searchResults.slice(0, 50).map((snap) => (
                        <div key={snap.id} className="dv-card" style={{ padding: 14 }}>
                          <div className="dv-field-row">
                            <div>
                              <strong>
                                {snap.payload.label || snap.payload.name || snap.kind}
                              </strong>{' '}
                              <span style={{ color: 'var(--dv-text-muted)', fontSize: 12 }}>
                                · {snap.canonicalUrl}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                              <span style={{ color: 'var(--dv-text-muted)', fontSize: 11.5 }}>
                                {formatRelativeTime(snap.createdAt)}
                              </span>
                              <button
                                type="button"
                                className="dv-btn"
                                onClick={() => handleCopyText(snap.payload.value)}
                              >
                                <CopyIcon size={13} /> Copy
                              </button>
                            </div>
                          </div>
                          <div className="dv-diff-box" style={{ marginTop: 10, maxHeight: 120 }}>
                            {snap.payload.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : sessions.length === 0 ? (
                <div className="dv-panel">
                  <h2>Your encrypted vault is empty</h2>
                  <p style={{ margin: 0, color: 'var(--dv-text-secondary)' }}>
                    Type in any non-sensitive web form or rich-text composer and FormUndo will
                    quietly build a local encrypted timeline for every page.
                  </p>
                </div>
              ) : (
                <div className="dv-explorer-grid">
                  <aside className="dv-session-list" aria-label="Saved pages">
                    {sessions.map((session) => {
                      const active = session.canonicalUrl === selectedUrl;
                      return (
                        <button
                          key={session.canonicalUrl}
                          type="button"
                          className={`dv-session-item ${active ? 'active' : ''}`}
                          onClick={() => setSelectedUrl(session.canonicalUrl)}
                        >
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: 13.5,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {session.pageTitle}
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--dv-text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginTop: 2,
                            }}
                          >
                            {session.canonicalUrl}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginTop: 9,
                              gap: 6,
                            }}
                          >
                            <span style={{ fontSize: 11.5, color: 'var(--dv-text-secondary)' }}>
                              {session.fieldCount} fields · {session.snapshotCount} versions
                            </span>
                            {session.hasPreWipe ? (
                              <span className="dv-badge dv-badge-amber">
                                <ShieldIcon size={10} /> Pre-wipe
                              </span>
                            ) : (
                              <span style={{ fontSize: 11, color: 'var(--dv-text-muted)' }}>
                                {formatRelativeTime(session.lastUpdatedAt)}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </aside>

                  <main className="dv-panel">
                    {pageForm && (
                      <>
                        <div className="dv-field-row">
                          <div style={{ minWidth: 0 }}>
                            <h2>{pageForm.pageTitle}</h2>
                            <div
                              style={{
                                fontSize: 12,
                                color: 'var(--dv-text-muted)',
                                wordBreak: 'break-all',
                              }}
                            >
                              {pageForm.canonicalUrl}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="dv-btn dv-btn-danger"
                            onClick={() => handleDeleteSite(pageForm.canonicalUrl)}
                          >
                            <TrashIcon size={13} /> Delete Page Drafts
                          </button>
                        </div>

                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {pageForm.fields.map((field) => {
                            const label =
                              field.payload.label ||
                              field.payload.name ||
                              field.payload.placeholder ||
                              `${field.kind} #${field.fingerprintMeta.fieldIndex + 1}`;
                            const active = field.fieldKey === selectedFieldKey;
                            return (
                              <button
                                key={field.fieldKey}
                                type="button"
                                className={`dv-btn ${active ? 'dv-btn-brand' : ''}`}
                                onClick={() => setSelectedFieldKey(field.fieldKey)}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>

                        {currentSnap && (
                          <div
                            className="dv-card"
                            style={{
                              padding: 15,
                              background: 'var(--dv-surface-2)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 12,
                            }}
                          >
                            <div className="dv-field-row">
                              <div
                                style={{
                                  display: 'flex',
                                  gap: 6,
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                }}
                              >
                                <span className="dv-badge dv-badge-brand">
                                  Version {versionIndex + 1} / {fieldVersions.length}
                                </span>
                                <span style={{ fontSize: 12, color: 'var(--dv-text-secondary)' }}>
                                  {new Date(currentSnap.createdAt).toLocaleString()}
                                </span>
                                {currentSnap.reason === 'pre-wipe' && (
                                  <span className="dv-badge dv-badge-amber">
                                    <ShieldIcon size={11} /> Pre-Wipe Shield
                                  </span>
                                )}
                              </div>
                              <span style={{ fontSize: 12, color: 'var(--dv-text-muted)' }}>
                                {currentSnap.wordCount} words · {currentSnap.charCount} chars
                              </span>
                            </div>

                            {fieldVersions.length > 1 && (
                              <input
                                type="range"
                                className="dv-slider"
                                min={0}
                                max={fieldVersions.length - 1}
                                value={versionIndex}
                                onChange={(e) => setVersionIndex(Number(e.target.value))}
                                aria-label="Version timeline scrubber"
                              />
                            )}

                            {prevSnap && (
                              <label
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  fontSize: 12,
                                  color: 'var(--dv-text-secondary)',
                                  cursor: 'pointer',
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={showDiff}
                                  onChange={(e) => setShowDiff(e.target.checked)}
                                />
                                Highlight diff against previous snapshot
                              </label>
                            )}

                            <div className="dv-diff-box" style={{ maxHeight: 360 }}>
                              {diffSegments.map((seg, idx) => {
                                if (seg.type === 'added') {
                                  return (
                                    <ins
                                      key={idx}
                                      className="dv-diff-add"
                                      style={{ textDecoration: 'none' }}
                                    >
                                      {seg.text}
                                    </ins>
                                  );
                                }
                                if (seg.type === 'removed') {
                                  return (
                                    <del key={idx} className="dv-diff-del">
                                      {seg.text}
                                    </del>
                                  );
                                }
                                return <span key={idx}>{seg.text}</span>;
                              })}
                            </div>

                            <div className="dv-field-row">
                              <button
                                type="button"
                                className="dv-btn dv-btn-danger"
                                onClick={() => handleDeleteSnapshot(currentSnap.id)}
                              >
                                <TrashIcon size={13} /> Delete Version
                              </button>
                              <button
                                type="button"
                                className="dv-btn dv-btn-primary"
                                onClick={() => handleCopyText(currentSnap.payload.value)}
                              >
                                <CopyIcon size={13} /> Copy Snapshot
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </main>
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'security' && (
        <div className="dv-settings-grid">
          <div className="dv-panel">
            <h2>Passphrase Vault Lock (PBKDF2 + AES-256-GCM)</h2>
            <p style={{ margin: 0, color: 'var(--dv-text-secondary)' }}>
              Drafts are always encrypted in IndexedDB with local AES-256-GCM. Enabling Passphrase
              Lock derives your vault key via PBKDF2-SHA256 (310,000 iterations) and keeps the
              unlocked key only in ephemeral session storage.
            </p>

            {lockState.mode === 'auto' ? (
              <form
                onSubmit={handleEnablePassphrase}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <input
                  type="password"
                  className="dv-input"
                  placeholder="New vault passphrase (min 6 chars)"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                />
                <input
                  type="password"
                  className="dv-input"
                  placeholder="Confirm vault passphrase"
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                />
                <button type="submit" className="dv-btn dv-btn-primary">
                  <LockIcon size={14} /> Enable Passphrase Lock &amp; Re-encrypt Vault
                </button>
              </form>
            ) : lockState.locked ? (
              <form
                onSubmit={handleUnlock}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <input
                  type="password"
                  className="dv-input"
                  placeholder="Enter vault passphrase to unlock"
                  value={unlockPass}
                  onChange={(e) => setUnlockPass(e.target.value)}
                />
                <button type="submit" className="dv-btn dv-btn-primary">
                  <UnlockIcon size={14} /> Unlock Vault
                </button>
              </form>
            ) : (
              <>
                <div className="dv-field-row">
                  <span className="dv-badge dv-badge-emerald">Passphrase Lock Active</span>
                  <button type="button" className="dv-btn" onClick={handleLockNow}>
                    <LockIcon size={13} /> Lock Now
                  </button>
                </div>

                {config && (
                  <label className="dv-field-row">
                    <span>Auto-lock after inactivity (minutes)</span>
                    <select
                      className="dv-input"
                      style={{ width: 140 }}
                      value={config.autoLockMinutes}
                      onChange={(e) =>
                        void handlePatchConfig({ autoLockMinutes: Number(e.target.value) })
                      }
                    >
                      <option value={5}>5 min</option>
                      <option value={15}>15 min</option>
                      <option value={30}>30 min</option>
                      <option value={60}>60 min</option>
                      <option value={0}>Browser close</option>
                    </select>
                  </label>
                )}

                <form
                  onSubmit={handleDisablePassphrase}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    paddingTop: 12,
                    borderTop: '1px solid var(--dv-border)',
                  }}
                >
                  <span style={{ fontSize: 12, color: 'var(--dv-text-secondary)' }}>
                    Disable Passphrase Lock (re-encrypts back to local auto-key):
                  </span>
                  <input
                    type="password"
                    className="dv-input"
                    placeholder="Current passphrase"
                    value={disablePass}
                    onChange={(e) => setDisablePass(e.target.value)}
                  />
                  <button type="submit" className="dv-btn dv-btn-danger" disabled={!disablePass}>
                    Disable Passphrase Lock
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="dv-panel">
            <h2>Encrypted Backup &amp; Zero-Leak Guarantee</h2>
            <p style={{ margin: 0, color: 'var(--dv-text-secondary)' }}>
              Export your raw AES-256-GCM ciphertext records as JSON. Plaintext values are never
              written unencrypted to disk and FormUndo has zero network permissions (
              <code>connect-src &apos;none&apos;</code>).
            </p>
            <button type="button" className="dv-btn dv-btn-brand" onClick={handleExportBackup}>
              Export Encrypted JSON Backup
            </button>
            <div
              className="dv-card"
              style={{
                padding: 14,
                background: 'var(--dv-feature-tint)',
                borderColor: 'var(--dv-brand-border)',
              }}
            >
              <strong style={{ fontSize: 12.5 }}>Always Hard-Excluded (Never Captured)</strong>
              <ul
                style={{
                  margin: '6px 0 0',
                  paddingLeft: 18,
                  color: 'var(--dv-text-secondary)',
                  fontSize: 12,
                }}
              >
                <li>Password, hidden, and file inputs</li>
                <li>OTP / 2FA / TOTP / verification code fields</li>
                <li>
                  Credit card numbers (Luhn-checked), CVV/CVC, <code>autocomplete=&quot;cc-*&quot;</code>
                </li>
                <li>SSN, IBAN, banking routing numbers, API secrets &amp; private keys</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {tab === 'rules' && config && (
        <div className="dv-settings-grid">
          <div className="dv-panel">
            <h2>Capture, Appearance &amp; Retention</h2>

            <label className="dv-field-row">
              <span>Theme appearance</span>
              <select
                className="dv-input"
                style={{ width: 140 }}
                value={config.theme}
                onChange={(e) => void handlePatchConfig({ theme: e.target.value as VaultTheme })}
              >
                <option value="dark">Dark (Graphite)</option>
                <option value="light">Light (Alabaster)</option>
              </select>
            </label>

            <label className="dv-field-row" style={{ cursor: 'pointer' }}>
              <span>Enable automatic local draft capture</span>
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => void handlePatchConfig({ enabled: e.target.checked })}
              />
            </label>

            <label className="dv-field-row" style={{ cursor: 'pointer' }}>
              <span>Show floating recovery pill when page has drafts</span>
              <input
                type="checkbox"
                checked={config.showIndicator}
                onChange={(e) => void handlePatchConfig({ showIndicator: e.target.checked })}
              />
            </label>

            <label className="dv-field-row" style={{ cursor: 'pointer' }}>
              <span>
                Exclude search boxes (<code>type=&quot;search&quot;</code>,{' '}
                <code>role=&quot;searchbox&quot;</code>)
              </span>
              <input
                type="checkbox"
                checked={config.exclusions.excludeSearchInputs}
                onChange={(e) =>
                  void handlePatchConfig({
                    exclusions: {
                      ...config.exclusions,
                      excludeSearchInputs: e.target.checked,
                    },
                  })
                }
              />
            </label>

            <label className="dv-field-row">
              <span>Retention window (days)</span>
              <select
                className="dv-input"
                style={{ width: 140 }}
                value={config.retentionDays}
                onChange={(e) => void handlePatchConfig({ retentionDays: Number(e.target.value) })}
              >
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
              </select>
            </label>

            <label className="dv-field-row">
              <span>Max snapshots per field</span>
              <select
                className="dv-input"
                style={{ width: 140 }}
                value={config.maxSnapshotsPerField}
                onChange={(e) =>
                  void handlePatchConfig({ maxSnapshotsPerField: Number(e.target.value) })
                }
              >
                <option value={20}>20 versions</option>
                <option value={40}>40 versions</option>
                <option value={80}>80 versions</option>
              </select>
            </label>

            <div style={{ paddingTop: 12, borderTop: '1px solid var(--dv-border)' }}>
              {!confirmClearAll ? (
                <button
                  type="button"
                  className="dv-btn dv-btn-danger"
                  onClick={() => setConfirmClearAll(true)}
                >
                  <TrashIcon size={14} /> Wipe All Local Snapshots
                </button>
              ) : (
                <div className="dv-field-row">
                  <span style={{ color: 'var(--dv-rose)', fontSize: 12.5 }}>
                    Permanently delete all {stats.totalSnapshots} snapshots?
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="dv-btn"
                      onClick={() => setConfirmClearAll(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="dv-btn dv-btn-danger"
                      onClick={handleClearAll}
                    >
                      Confirm Wipe
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="dv-panel">
            <h2>Domain Denylist &amp; Paused Sites</h2>
            <form onSubmit={handleAddBlockedDomain} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="dv-input"
                placeholder="e.g. chase.com or mail.example.com"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
              />
              <button type="submit" className="dv-btn dv-btn-primary">
                Block
              </button>
            </form>

            <div>
              <div style={{ fontSize: 12, color: 'var(--dv-text-muted)', marginBottom: 6 }}>
                Blocked Domains ({config.exclusions.blockedDomains.length})
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {config.exclusions.blockedDomains.length === 0 ? (
                  <span style={{ fontSize: 12, color: 'var(--dv-text-muted)' }}>None</span>
                ) : (
                  config.exclusions.blockedDomains.map((domain) => (
                    <span key={domain} className="dv-domain-chip">
                      {domain}
                      <button
                        type="button"
                        className="dv-btn-ghost"
                        style={{ border: 0, padding: 0, display: 'inline-flex' }}
                        aria-label={`Remove ${domain}`}
                        onClick={() => handleRemoveBlockedDomain(domain)}
                      >
                        <CloseIcon size={12} />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12, color: 'var(--dv-text-muted)', marginBottom: 6 }}>
                Paused Sites ({config.exclusions.pausedDomains.length})
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {config.exclusions.pausedDomains.length === 0 ? (
                  <span style={{ fontSize: 12, color: 'var(--dv-text-muted)' }}>None</span>
                ) : (
                  config.exclusions.pausedDomains.map((domain) => (
                    <span key={domain} className="dv-domain-chip">
                      {domain}
                      <button
                        type="button"
                        className="dv-btn-ghost"
                        style={{ border: 0, padding: 0, display: 'inline-flex' }}
                        aria-label={`Resume ${domain}`}
                        onClick={() => handleUnpauseDomain(domain)}
                      >
                        <CloseIcon size={12} />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
