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
} from '@/core/types';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  HistoryIcon,
  LockIcon,
  SearchIcon,
  SlidersIcon,
  TrashIcon,
  UnlockIcon,
  VaultLogoIcon,
} from '@/ui/Icons';
import { ToggleSwitch } from '@/ui/ToggleSwitch';

type TabKey = 'explorer' | 'security' | 'rules';

interface DomainGroup {
  domain: string;
  pages: DraftSession[];
  lastUpdatedAt: number;
}

function getSessionDomain(session: DraftSession): string {
  try {
    return new URL(session.canonicalUrl).hostname || session.origin;
  } catch {
    return session.origin || 'local';
  }
}

function getSessionPath(canonicalUrl: string): string {
  try {
    const u = new URL(canonicalUrl);
    return u.pathname || '/';
  } catch {
    return canonicalUrl;
  }
}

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
  const [expandedDomains, setExpandedDomains] = useState<Record<string, boolean>>({});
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

  const flashNotice = (msg: string) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? '' : curr)), 3500);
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

  const domainGroups = useMemo<DomainGroup[]>(() => {
    const map = new Map<string, DomainGroup>();
    for (const session of sessions) {
      const domain = getSessionDomain(session);
      const existing = map.get(domain);
      if (!existing) {
        map.set(domain, {
          domain,
          pages: [session],
          lastUpdatedAt: session.lastUpdatedAt,
        });
      } else {
        existing.pages.push(session);
        if (session.lastUpdatedAt > existing.lastUpdatedAt) {
          existing.lastUpdatedAt = session.lastUpdatedAt;
        }
      }
    }
    return Array.from(map.values());
  }, [sessions]);

  useEffect(() => {
    if (domainGroups.length === 0) return;
    setExpandedDomains((prev) => {
      const next = { ...prev };
      let changed = false;
      const firstDomain = domainGroups[0]!.domain;
      if (!(firstDomain in next)) {
        next[firstDomain] = true;
        changed = true;
      }
      if (selectedUrl) {
        const activeGroup = domainGroups.find((g) =>
          g.pages.some((p) => p.canonicalUrl === selectedUrl)
        );
        if (activeGroup && next[activeGroup.domain] !== true) {
          next[activeGroup.domain] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [domainGroups, selectedUrl]);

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

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flashNotice('Copied');
    } catch {
      setError('Unable to access clipboard');
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    await sendBackgroundMessage({ type: 'DELETE_SNAPSHOT', id });
    await loadVaultOverview();
    if (selectedUrl) await loadSelectedPage(selectedUrl);
    flashNotice('Version deleted');
  };

  const handleDeleteSite = async (url: string) => {
    await sendBackgroundMessage({ type: 'DELETE_URL', canonicalUrl: url });
    await loadVaultOverview();
    flashNotice('Page drafts removed');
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
      flashNotice('Vault unlocked');
    } else {
      setError('Incorrect passphrase');
    }
  };

  const handleEnablePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPass.trim().length < 6) {
      setError('Passphrase must be at least 6 characters');
      return;
    }
    if (newPass !== confirmPass) {
      setError('Passphrases do not match');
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
      flashNotice('Passphrase lock enabled');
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
      flashNotice('Vault locked');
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
      flashNotice('Passphrase lock disabled');
    } else {
      setError('Current passphrase was incorrect');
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
    link.download = `formundo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    flashNotice('Backup exported');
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
      flashNotice('Saved');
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
      flashNotice('Domain blocked');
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
    flashNotice('All drafts deleted');
  };

  return (
    <div className="dv-shell">
      <header className="dv-topbar">
        <div className="dv-brand">
          <VaultLogoIcon size={24} />
          <h1>FormUndo</h1>
        </div>
        <div role="status" aria-live="polite">
          {notice ? <span className="dv-badge dv-badge-brand">{notice}</span> : null}
        </div>
      </header>

      <div className="dv-layout">
        <aside className="dv-rail">
          <nav className="dv-nav" aria-label="FormUndo sections">
            <button
              type="button"
              className={`dv-rail-tab ${tab === 'explorer' ? 'active' : ''}`}
              onClick={() => setTab('explorer')}
            >
              <HistoryIcon size={16} />
              <span>Drafts</span>
            </button>
            <button
              type="button"
              className={`dv-rail-tab ${tab === 'security' ? 'active' : ''}`}
              onClick={() => setTab('security')}
            >
              <LockIcon size={16} />
              <span>Security</span>
            </button>
            <button
              type="button"
              className={`dv-rail-tab ${tab === 'rules' ? 'active' : ''}`}
              onClick={() => setTab('rules')}
            >
              <SlidersIcon size={16} />
              <span>Settings</span>
            </button>
          </nav>

          <div className="dv-rail-stats" aria-label="Vault summary">
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Snapshots</span>
              <span className="dv-rail-stat-value">{stats.totalSnapshots}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Pages</span>
              <span className="dv-rail-stat-value">{stats.uniqueUrls}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Storage</span>
              <span className="dv-rail-stat-value">{formatBytes(stats.estimatedBytes)}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Vault</span>
              <span className="dv-rail-stat-value">
                {lockState.locked
                  ? 'Locked'
                  : lockState.mode === 'passphrase'
                    ? 'Unlocked'
                    : 'Local'}
              </span>
            </div>
          </div>
        </aside>

        <main className="dv-main">
          {error ? (
            <div className="dv-banner dv-banner-error" role="alert">
              {error}
            </div>
          ) : null}

          {tab === 'explorer' && (
            <>
              <div className="dv-section-head">
                <h2>Drafts</h2>
              </div>

              {lockState.locked ? (
                <form
                  onSubmit={handleUnlock}
                  className="dv-panel"
                  style={{ maxWidth: 400 }}
                >
                  <div className="dv-panel-head">
                    <h3>Unlock FormUndo</h3>
                    <LockIcon size={16} />
                  </div>
                  <p className="dv-panel-sub">Enter your passphrase to view saved drafts.</p>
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
                      placeholder="Search drafts"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>

                  {searchResults ? (
                    <div className="dv-panel">
                      <div className="dv-row">
                        <h3>
                          Search results (<span className="dv-num">{searchResults.length}</span>)
                        </h3>
                        <button
                          type="button"
                          className="dv-btn dv-btn-sm"
                          onClick={() => {
                            setSearchQuery('');
                            setSearchResults(null);
                          }}
                        >
                          Clear
                        </button>
                      </div>
                      {searchResults.length === 0 ? (
                        <p className="dv-muted-note">No matching drafts found</p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {searchResults.slice(0, 50).map((snap) => (
                            <div key={snap.id} className="dv-viewer-box">
                              <div className="dv-row">
                                <div style={{ minWidth: 0 }}>
                                  <span style={{ fontWeight: 500 }}>
                                    {snap.payload.label || snap.payload.name || snap.kind}
                                  </span>{' '}
                                  <span className="dv-muted-note">· {snap.canonicalUrl}</span>
                                </div>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <span className="dv-muted-note dv-num">
                                    {formatRelativeTime(snap.createdAt)}
                                  </span>
                                  <button
                                    type="button"
                                    className="dv-btn dv-btn-sm"
                                    onClick={() => handleCopyText(snap.payload.value)}
                                  >
                                    <CopyIcon size={14} />
                                    <span>Copy</span>
                                  </button>
                                </div>
                              </div>
                              <div className="dv-diff-box" style={{ maxHeight: 120 }}>
                                {snap.payload.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : sessions.length === 0 ? (
                    <div className="dv-panel">
                      <h3>No saved drafts</h3>
                      <p className="dv-panel-sub">
                        Drafts appear here automatically as you fill forms.
                      </p>
                    </div>
                  ) : (
                    <div className="dv-explorer-grid">
                      <div className="dv-session-list" aria-label="Saved sites">
                        {domainGroups.map((group) => {
                          const expanded = Boolean(expandedDomains[group.domain]);
                          return (
                            <div key={group.domain} className="dv-domain-group">
                              <button
                                type="button"
                                className="dv-domain-header"
                                aria-expanded={expanded}
                                onClick={() =>
                                  setExpandedDomains((prev) => ({
                                    ...prev,
                                    [group.domain]: !expanded,
                                  }))
                                }
                              >
                                <span className="dv-domain-left">
                                  {expanded ? (
                                    <ChevronDownIcon size={14} />
                                  ) : (
                                    <ChevronRightIcon size={14} />
                                  )}
                                  <span className="dv-domain-name">{group.domain}</span>
                                </span>
                                <span className="dv-domain-count">
                                  {group.pages.length}{' '}
                                  {group.pages.length === 1 ? 'page' : 'pages'}
                                </span>
                              </button>

                              {expanded ? (
                                <div className="dv-domain-pages">
                                  {group.pages.map((session) => {
                                    const active = session.canonicalUrl === selectedUrl;
                                    return (
                                      <button
                                        key={session.canonicalUrl}
                                        type="button"
                                        className={`dv-session-item ${active ? 'active' : ''}`}
                                        onClick={() => setSelectedUrl(session.canonicalUrl)}
                                      >
                                        <div className="dv-session-title">{session.pageTitle}</div>
                                        <div className="dv-session-url">
                                          {getSessionPath(session.canonicalUrl)}
                                        </div>
                                        <div className="dv-session-meta">
                                          <span>
                                            {session.fieldCount}{' '}
                                            {session.fieldCount === 1 ? 'field' : 'fields'} ·{' '}
                                            {session.snapshotCount}{' '}
                                            {session.snapshotCount === 1 ? 'version' : 'versions'}
                                          </span>
                                          {session.hasPreWipe ? (
                                            <span className="dv-badge dv-badge-warn">Pre-wipe</span>
                                          ) : (
                                            <span>{formatRelativeTime(session.lastUpdatedAt)}</span>
                                          )}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>

                      <section className="dv-panel">
                        {pageForm && (
                          <>
                            <div className="dv-panel-head">
                              <div style={{ minWidth: 0 }}>
                                <h3>{pageForm.pageTitle}</h3>
                                <div
                                  className="dv-muted-note"
                                  style={{ wordBreak: 'break-all', marginTop: 2 }}
                                >
                                  {pageForm.canonicalUrl}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="dv-btn dv-btn-danger dv-btn-sm"
                                onClick={() => handleDeleteSite(pageForm.canonicalUrl)}
                              >
                                <TrashIcon size={14} />
                                <span>Delete page</span>
                              </button>
                            </div>

                            <div className="dv-field-tabs">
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
                                    className={`dv-field-tab ${active ? 'active' : ''}`}
                                    onClick={() => setSelectedFieldKey(field.fieldKey)}
                                    title={label}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>

                            {currentSnap && (
                              <div className="dv-viewer-box">
                                <div className="dv-row">
                                  <div
                                    style={{
                                      display: 'flex',
                                      gap: 8,
                                      alignItems: 'center',
                                      flexWrap: 'wrap',
                                    }}
                                  >
                                    <span className="dv-badge dv-badge-brand dv-num">
                                      v{versionIndex + 1} / {fieldVersions.length}
                                    </span>
                                    <span className="dv-muted-note dv-num">
                                      {new Date(currentSnap.createdAt).toLocaleString()}
                                    </span>
                                    {currentSnap.reason === 'pre-wipe' ? (
                                      <span className="dv-badge dv-badge-warn">Pre-wipe</span>
                                    ) : null}
                                  </div>
                                  <span className="dv-muted-note dv-num">
                                    {currentSnap.wordCount}w · {currentSnap.charCount}c
                                  </span>
                                </div>

                                {fieldVersions.length > 1 ? (
                                  <input
                                    type="range"
                                    className="dv-slider"
                                    min={0}
                                    max={fieldVersions.length - 1}
                                    value={versionIndex}
                                    onChange={(e) => setVersionIndex(Number(e.target.value))}
                                    aria-label="Version timeline scrubber"
                                  />
                                ) : null}

                                {prevSnap ? (
                                  <label className="dv-check-label">
                                    <input
                                      type="checkbox"
                                      checked={showDiff}
                                      onChange={(e) => setShowDiff(e.target.checked)}
                                    />
                                    <span>Show diff vs previous</span>
                                  </label>
                                ) : null}

                                <div className="dv-diff-box" style={{ maxHeight: 340 }}>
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

                                <div className="dv-row">
                                  <button
                                    type="button"
                                    className="dv-btn dv-btn-danger dv-btn-sm"
                                    onClick={() => handleDeleteSnapshot(currentSnap.id)}
                                  >
                                    <TrashIcon size={14} />
                                    <span>Delete version</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="dv-btn dv-btn-primary dv-btn-sm"
                                    onClick={() => handleCopyText(currentSnap.payload.value)}
                                  >
                                    <CopyIcon size={14} />
                                    <span>Copy</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </section>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {tab === 'security' && (
            <>
              <div className="dv-section-head">
                <h2>Security</h2>
              </div>

              <div className="dv-settings-grid">
                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Passphrase lock</h3>
                    {lockState.mode === 'passphrase' && !lockState.locked ? (
                      <span className="dv-badge dv-badge-success">Passphrase Lock Active</span>
                    ) : null}
                  </div>
                  <p className="dv-panel-sub">
                    Require a passphrase to decrypt drafts in each browser session.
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
                        <LockIcon size={14} />
                        <span>Enable Passphrase Lock</span>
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
                        placeholder="Vault passphrase"
                        value={unlockPass}
                        onChange={(e) => setUnlockPass(e.target.value)}
                      />
                      <button type="submit" className="dv-btn dv-btn-primary">
                        <UnlockIcon size={14} />
                        <span>Unlock Vault</span>
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="dv-row">
                        <span className="dv-muted-note">Session unlocked</span>
                        <button type="button" className="dv-btn dv-btn-sm" onClick={handleLockNow}>
                          <LockIcon size={14} />
                          <span>Lock Now</span>
                        </button>
                      </div>

                      {config ? (
                        <label className="dv-setting-row">
                          <span className="dv-switch-label">Auto-lock timeout</span>
                          <select
                            className="dv-input dv-setting-select"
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
                      ) : null}

                      <form
                        onSubmit={handleDisablePassphrase}
                        className="dv-divider-top"
                        style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                      >
                        <span className="dv-muted-note">Remove passphrase lock</span>
                        <input
                          type="password"
                          className="dv-input"
                          placeholder="Current passphrase"
                          value={disablePass}
                          onChange={(e) => setDisablePass(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="dv-btn dv-btn-danger"
                          disabled={!disablePass}
                        >
                          Disable Passphrase Lock
                        </button>
                      </form>
                    </>
                  )}
                </section>

                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Encrypted backup</h3>
                  </div>
                  <p className="dv-panel-sub">
                    Export encrypted records as JSON. Data stays local with zero network requests.
                  </p>
                  <div>
                    <button
                      type="button"
                      className="dv-btn dv-btn-brand"
                      onClick={handleExportBackup}
                    >
                      <DownloadIcon size={14} />
                      <span>Export JSON backup</span>
                    </button>
                  </div>
                  <p className="dv-muted-note dv-divider-top">
                    Automatically skipped: passwords, OTP/2FA codes, payment cards, SSN/IBAN, API
                    keys, and login or checkout pages.
                  </p>
                </section>
              </div>
            </>
          )}

          {tab === 'rules' && config && (
            <>
              <div className="dv-section-head">
                <h2>Settings</h2>
              </div>

              <div className="dv-settings-grid">
                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Capture &amp; retention</h3>
                  </div>

                  <div>
                    <ToggleSwitch
                      label="Auto-save drafts"
                      checked={config.enabled}
                      onChange={(enabled) => void handlePatchConfig({ enabled })}
                    />
                    <ToggleSwitch
                      label="Show page indicator"
                      checked={config.showIndicator}
                      onChange={(showIndicator) => void handlePatchConfig({ showIndicator })}
                    />
                    <ToggleSwitch
                      label="Show inline field icon"
                      checked={config.showInlineTrigger}
                      onChange={(showInlineTrigger) =>
                        void handlePatchConfig({ showInlineTrigger })
                      }
                    />
                    <ToggleSwitch
                      label="Skip search inputs"
                      checked={config.exclusions.excludeSearchInputs}
                      onChange={(excludeSearchInputs) =>
                        void handlePatchConfig({
                          exclusions: { ...config.exclusions, excludeSearchInputs },
                        })
                      }
                    />
                    <label className="dv-setting-row">
                      <span className="dv-switch-label">Keep drafts for</span>
                      <select
                        className="dv-input dv-setting-select"
                        value={config.retentionDays}
                        onChange={(e) =>
                          void handlePatchConfig({ retentionDays: Number(e.target.value) })
                        }
                      >
                        <option value={7}>7 days</option>
                        <option value={14}>14 days</option>
                        <option value={30}>30 days</option>
                        <option value={90}>90 days</option>
                      </select>
                    </label>
                    <label className="dv-setting-row">
                      <span className="dv-switch-label">Versions per field</span>
                      <select
                        className="dv-input dv-setting-select"
                        value={config.maxSnapshotsPerField}
                        onChange={(e) =>
                          void handlePatchConfig({ maxSnapshotsPerField: Number(e.target.value) })
                        }
                      >
                        <option value={20}>20</option>
                        <option value={40}>40</option>
                        <option value={80}>80</option>
                      </select>
                    </label>
                  </div>

                  <div className="dv-divider-top">
                    {!confirmClearAll ? (
                      <button
                        type="button"
                        className="dv-btn dv-btn-danger dv-btn-sm"
                        onClick={() => setConfirmClearAll(true)}
                      >
                        <TrashIcon size={14} />
                        <span>Delete all drafts</span>
                      </button>
                    ) : (
                      <div className="dv-row">
                        <span style={{ color: 'var(--dv-danger)', fontSize: 12.5 }}>
                          Delete all {stats.totalSnapshots} snapshots?
                        </span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="dv-btn dv-btn-sm"
                            onClick={() => setConfirmClearAll(false)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="dv-btn dv-btn-danger dv-btn-sm"
                            onClick={handleClearAll}
                          >
                            Confirm
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Excluded sites</h3>
                  </div>

                  <form onSubmit={handleAddBlockedDomain} className="dv-inline-form">
                    <input
                      type="text"
                      className="dv-input"
                      placeholder="example.com"
                      value={newDomain}
                      onChange={(e) => setNewDomain(e.target.value)}
                    />
                    <button type="submit" className="dv-btn dv-btn-primary">
                      Block
                    </button>
                  </form>

                  <div className="dv-chip-group">
                    <span className="dv-chip-label dv-num">
                      Blocked ({config.exclusions.blockedDomains.length})
                    </span>
                    <div className="dv-chip-list">
                      {config.exclusions.blockedDomains.length === 0 ? (
                        <span className="dv-muted-note">None</span>
                      ) : (
                        config.exclusions.blockedDomains.map((domain) => (
                          <span key={domain} className="dv-domain-chip">
                            <span>{domain}</span>
                            <button
                              type="button"
                              className="dv-chip-remove"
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

                  <div className="dv-chip-group">
                    <span className="dv-chip-label dv-num">
                      Paused ({config.exclusions.pausedDomains.length})
                    </span>
                    <div className="dv-chip-list">
                      {config.exclusions.pausedDomains.length === 0 ? (
                        <span className="dv-muted-note">None</span>
                      ) : (
                        config.exclusions.pausedDomains.map((domain) => (
                          <span key={domain} className="dv-domain-chip">
                            <span>{domain}</span>
                            <button
                              type="button"
                              className="dv-chip-remove"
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
                </section>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
