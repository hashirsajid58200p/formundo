import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CloudSyncPublicStatus } from '@/core/cloudSyncTypes';
import { computeWordDiff, formatBytes, formatRelativeTime } from '@/core/diff';
import { isProPaywallEnforced } from '@/core/entitlements';
import { sendBackgroundMessage, type BackgroundResponse } from '@/core/messages';
import { CURRENT_DATA_CONSENT_VERSION, hasDataConsent } from '@/core/storage';
import { normalizeProfileValue } from '@/core/normalizer';
import {
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
  RETENTION_PRESET_DAYS,
  clampRetentionDays,
  computeDraftExpiresAt,
  extractHostname,
  formatExpiryCountdown,
  hasSiteRetentionOverride,
} from '@/core/retention';
import {
  CANONICAL_FIELD_DEFINITIONS,
  MANUAL_PROFILE_FIELD_DEFINITIONS,
  tokenizeSignal,
} from '@/core/semanticClassifier';
import type { SmartCaptureCleanupReport } from '@/core/vaultCleanup';
import { describeWhyDraftSaved, describeWhyProfileSaved } from '@/core/whySaved';
import type {
  DraftSession,
  FieldSnapshot,
  FormSnapshot,
  PendingReviewEntry,
  ProfileCategory,
  ProfileFieldEntry,
  ProfileRecord,
  VaultConfig,
  VaultLockState,
  VaultStats,
} from '@/core/types';
import {
  BrandMark,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DiscordIcon,
  DownloadIcon,
  GitHubIcon,
  GlobeIcon,
  HistoryIcon,
  LockIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  SlidersIcon,
  SUPPORT_LINKS,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
  UserIcon,
  XIcon,
} from '@/ui/Icons';
import { ToggleSwitch } from '@/ui/ToggleSwitch';
import { CloudSyncCard } from './CloudSyncCard';
import { OnboardingFlow } from './OnboardingFlow';

type TabKey = 'explorer' | 'profile' | 'mydata' | 'security' | 'rules';

const PROFILE_SECTIONS: ReadonlyArray<{
  id: string;
  title: string;
  categories: ProfileCategory[];
}> = [
  { id: 'identity', title: 'Identity & contact', categories: ['identity', 'contact'] },
  { id: 'location', title: 'Location', categories: ['location'] },
  { id: 'work', title: 'Work & links', categories: ['work', 'links'] },
  { id: 'custom', title: 'Other saved links', categories: ['custom'] },
];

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
  const [importBusy, setImportBusy] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const [newDomain, setNewDomain] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [customRetentionMode, setCustomRetentionMode] = useState(false);
  const [customRetentionInput, setCustomRetentionInput] = useState('3');
  const [siteRetentionDomain, setSiteRetentionDomain] = useState('');
  const [siteRetentionDaysInput, setSiteRetentionDaysInput] = useState('7');
  const [cloudStatus, setCloudStatus] = useState<CloudSyncPublicStatus | null>(null);
  const [allProfileFieldsByPerson, setAllProfileFieldsByPerson] = useState<
    Record<string, ProfileFieldEntry[]>
  >({});
  const [expandedSearchHistory, setExpandedSearchHistory] = useState<
    Record<string, FieldSnapshot[]>
  >({});
  const [loadingSearchHistoryKey, setLoadingSearchHistoryKey] = useState<string | null>(null);

  const [profileFields, setProfileFields] = useState<ProfileFieldEntry[]>([]);
  const [pendingReviews, setPendingReviews] = useState<PendingReviewEntry[]>([]);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Set<string>>(new Set());
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [newProfileName, setNewProfileName] = useState('');
  const [renamingProfileId, setRenamingProfileId] = useState<string | null>(null);
  const [renamingProfileName, setRenamingProfileName] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [confirmDeleteEverything, setConfirmDeleteEverything] = useState(false);
  const [editingFieldKey, setEditingFieldKey] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [showAddProfile, setShowAddProfile] = useState(false);
  const [addPresetKey, setAddPresetKey] = useState<string>('firstName');
  const [addCustomLabel, setAddCustomLabel] = useState('');
  const [addValue, setAddValue] = useState('');
  const [confirmClearProfile, setConfirmClearProfile] = useState(false);
  const [cleanupReport, setCleanupReport] = useState<SmartCaptureCleanupReport | null>(null);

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
      const isPreset = (RETENTION_PRESET_DAYS as readonly number[]).includes(
        cfgRes.config.retentionDays
      );
      setCustomRetentionMode(!isPreset);
      setCustomRetentionInput(String(cfgRes.config.retentionDays));
    }

    const [listRes, profileRes, profilesRes, pendingRes, cloudRes, cleanupRes] = await Promise.all([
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
        Extract<
          BackgroundResponse,
          { ok: true; profiles: ProfileRecord[]; activeProfileId: string | null }
        >
      >({ type: 'LIST_PROFILES' }),
      sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; locked: boolean; pending: PendingReviewEntry[] }>
      >({ type: 'GET_PENDING_REVIEWS' }),
      sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; cloudStatus: CloudSyncPublicStatus }>
      >({ type: 'CLOUD_GET_STATUS' }),
      sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; cleanupReport: SmartCaptureCleanupReport | null }>
      >({ type: 'GET_CLEANUP_REPORT' }),
    ]);

    if (cleanupRes.ok) {
      setCleanupReport(cleanupRes.cleanupReport);
    }

    if (cloudRes.ok) {
      setCloudStatus(cloudRes.cloudStatus);
    }

    if (profilesRes.ok) {
      setProfiles(profilesRes.profiles);
      setActiveProfileId(profilesRes.activeProfileId);
      if (profilesRes.profiles.length >= 2) {
        setMergeSourceId((prev) =>
          profilesRes.profiles.some((p) => p.id === prev) ? prev : profilesRes.profiles[1]!.id
        );
        setMergeTargetId((prev) =>
          profilesRes.profiles.some((p) => p.id === prev) ? prev : profilesRes.profiles[0]!.id
        );
      }
      // Also populate per-person fields for the "What is saved about me" transparency screen
      const entriesByPerson: Record<string, ProfileFieldEntry[]> = {};
      await Promise.all(
        profilesRes.profiles.map(async (person) => {
          const res = await sendBackgroundMessage<
            Extract<BackgroundResponse, { ok: true; locked: boolean; fields: ProfileFieldEntry[] }>
          >({ type: 'GET_PROFILE', profileId: person.id });
          if (res.ok && !res.locked) {
            entriesByPerson[person.id] = res.fields;
          }
        })
      );
      setAllProfileFieldsByPerson(entriesByPerson);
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

  const groupedSearchResults = useMemo(() => {
    if (!searchResults) return null;
    const map = new Map<
      string,
      {
        groupKey: string;
        latest: FieldSnapshot;
        matchedSnapshots: FieldSnapshot[];
      }
    >();
    for (const snap of searchResults) {
      const groupKey = `${snap.canonicalUrl}::${snap.fieldKey}`;
      const existing = map.get(groupKey);
      if (!existing) {
        map.set(groupKey, {
          groupKey,
          latest: snap,
          matchedSnapshots: [snap],
        });
      } else {
        existing.matchedSnapshots.push(snap);
        if (snap.createdAt > existing.latest.createdAt) {
          existing.latest = snap;
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.latest.createdAt - a.latest.createdAt);
  }, [searchResults]);

  const handleToggleSearchHistory = async (snap: FieldSnapshot) => {
    const groupKey = `${snap.canonicalUrl}::${snap.fieldKey}`;
    if (groupKey in expandedSearchHistory) {
      setExpandedSearchHistory((prev) => {
        const next = { ...prev };
        delete next[groupKey];
        return next;
      });
      return;
    }
    setLoadingSearchHistoryKey(groupKey);
    try {
      const res = await sendBackgroundMessage<
        Extract<BackgroundResponse, { ok: true; history: FieldSnapshot[]; locked: boolean }>
      >({
        type: 'GET_FIELD_HISTORY',
        canonicalUrl: snap.canonicalUrl,
        fieldKey: snap.fieldKey,
      });
      if (res.ok && !res.locked) {
        setExpandedSearchHistory((prev) => ({ ...prev, [groupKey]: res.history }));
      }
    } finally {
      setLoadingSearchHistoryKey(null);
    }
  };

  const handleJumpToDraftTimeline = (snap: FieldSnapshot) => {
    setSearchQuery('');
    setSearchResults(null);
    setSelectedUrl(snap.canonicalUrl);
    setSelectedFieldKey(snap.fieldKey);
    setTab('explorer');
  };

  const handleCopyWhatIsSavedSummary = async () => {
    const totalProfileItems = Object.values(allProfileFieldsByPerson).reduce(
      (acc, list) => acc + list.length,
      0
    );
    const lines: string[] = [
      'FormUndo — What is saved about me',
      '=================================',
      `Generated: ${new Date().toISOString()}`,
      `Local encryption: ${lockState.mode === 'passphrase' ? 'Passphrase-locked AES-256-GCM' : 'Local auto-key AES-256-GCM (storage.local)'}`,
      `Cloud sync: ${cloudStatus?.ready ? `${cloudStatus.provider} (${cloudStatus.accountLabel}, E2EE)` : 'Off (Local only)'}`,
      'FormUndo servers / analytics / telemetry: None',
      '',
      `Permanent Profile (${profiles.length} ${profiles.length === 1 ? 'person' : 'people'}, ${totalProfileItems} fields, never expires):`,
    ];
    for (const person of profiles) {
      const fields = allProfileFieldsByPerson[person.id] ?? [];
      lines.push(`- ${person.name}${person.isDefault ? ' (Default)' : ''}: ${fields.length} fields`);
      for (const f of fields) {
        lines.push(`  * ${f.label}: ${f.values.map((v) => v.value).join(' | ')}`);
      }
    }
    lines.push(
      '',
      `Temporary Drafts (${sessions.length} pages, ${stats.totalSnapshots} snapshots, ${formatBytes(stats.estimatedBytes)}, default ${config?.retentionDays ?? 3} days):`
    );
    for (const s of sessions) {
      const exp = config
        ? formatExpiryCountdown(computeDraftExpiresAt(s.lastUpdatedAt, s.origin, config))
        : '';
      lines.push(`- ${s.canonicalUrl} (${s.fieldCount} fields, ${s.snapshotCount} versions${exp ? `, ${exp}` : ''})`);
    }
    lines.push(
      '',
      `Pending review: ${pendingReviews.length} waiting`,
      `Blocked sites (Never on this site): ${config?.exclusions.blockedDomains.join(', ') || 'None'}`,
      `Paused sites: ${config?.exclusions.pausedDomains.join(', ') || 'None'}`
    );
    await handleCopyText(lines.join('\n'));
  };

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

  const handleMarkWrongDraftField = async (snap: FieldSnapshot) => {
    await sendBackgroundMessage({ type: 'DELETE_SNAPSHOT', id: snap.id });
    const rawPattern = (snap.payload.name || snap.payload.label || '').trim();
    if (rawPattern && config) {
      const existing = config.exclusions.customFieldPatterns ?? [];
      if (!existing.includes(rawPattern)) {
        const res = await sendBackgroundMessage<
          Extract<BackgroundResponse, { ok: true; config: VaultConfig }>
        >({
          type: 'UPDATE_CONFIG',
          patch: {
            exclusions: {
              ...config.exclusions,
              customFieldPatterns: [...existing, rawPattern],
            },
          },
        });
        if (res.ok) setConfig(res.config);
      }
    }
    await loadVaultOverview();
    if (selectedUrl) await loadSelectedPage(selectedUrl);
    flashNotice('Removed and marked as wrong field');
  };

  const handleSaveSelectedPendingReviews = async () => {
    const checkedIds = pendingReviews
      .filter((item) => selectedPendingIds.has(item.id))
      .map((item) => item.id);
    const uncheckedIds = pendingReviews
      .filter((item) => !selectedPendingIds.has(item.id))
      .map((item) => item.id);
    if (!checkedIds.length) return;
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; accepted: number }>
    >({ type: 'ACCEPT_PENDING_REVIEW', ids: checkedIds });
    if (uncheckedIds.length > 0) {
      await sendBackgroundMessage({ type: 'DISMISS_PENDING_REVIEW', ids: uncheckedIds });
    }
    if (res.ok) {
      await loadVaultOverview();
      flashNotice(`Saved ${res.accepted} ${res.accepted === 1 ? 'item' : 'items'} to Profile`);
    }
  };

  const handleRenameProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingProfileId || !renamingProfileName.trim()) return;
    const res = await sendBackgroundMessage<BackgroundResponse>({
      type: 'RENAME_PROFILE',
      profileId: renamingProfileId,
      name: renamingProfileName.trim(),
    });
    if (res.ok) {
      setRenamingProfileId(null);
      setRenamingProfileName('');
      await loadVaultOverview();
      flashNotice('Profile renamed');
    } else {
      setError(res.error);
    }
  };

  const handleMergeProfiles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) {
      setError('Choose two different profiles to merge');
      return;
    }
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; mergedFields: number }> | { ok: false; error: string }
    >({
      type: 'MERGE_PROFILES',
      sourceProfileId: mergeSourceId,
      targetProfileId: mergeTargetId,
    });
    if (res.ok) {
      await loadVaultOverview();
      flashNotice(`Merged ${res.mergedFields} ${res.mergedFields === 1 ? 'field' : 'fields'}`);
    } else {
      setError(res.error);
    }
  };

  const handleDeleteEverything = async () => {
    const res = await sendBackgroundMessage<BackgroundResponse>({ type: 'DELETE_EVERYTHING' });
    if (res.ok) {
      setConfirmDeleteEverything(false);
      await loadVaultOverview();
      flashNotice('Deleted all drafts, profiles, and pending items');
    } else {
      setError(res.error);
    }
  };

  const handleAcceptPendingReviews = async (ids: string[]) => {
    if (!ids.length) return;
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; accepted: number }>
    >({ type: 'ACCEPT_PENDING_REVIEW', ids });
    if (res.ok) {
      await loadVaultOverview();
      flashNotice(`Saved ${res.accepted} ${res.accepted === 1 ? 'item' : 'items'} to Profile`);
    }
  };

  const handleDismissPendingReviews = async (ids: string[]) => {
    if (!ids.length) return;
    await sendBackgroundMessage({ type: 'DISMISS_PENDING_REVIEW', ids });
    await loadVaultOverview();
    flashNotice('Pending items discarded');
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

  const handleImportBackupClick = () => {
    importFileRef.current?.click();
  };

  const handleImportBackupFile = async (file: File | null) => {
    if (!file || importBusy) return;
    const confirmed = window.confirm(
      'Import replaces all drafts, profiles, and pending reviews with this backup. Continue?'
    );
    if (!confirmed) {
      if (importFileRef.current) importFileRef.current.value = '';
      return;
    }

    setImportBusy(true);
    setError('');
    try {
      const backupJson = await file.text();
      const res = await sendBackgroundMessage<
        | Extract<BackgroundResponse, { ok: true; imported: true }>
        | Extract<BackgroundResponse, { ok: false }>
      >({ type: 'IMPORT_BACKUP', backupJson });
      if (!res.ok) {
        setError(res.error || 'Import failed');
        return;
      }
      setConfig(res.config);
      setLockState(res.lockState);
      await loadVaultOverview();
      if (res.lockState.locked) {
        flashNotice(
          `Imported ${res.records} drafts + ${res.profiles} profiles — unlock with your backup passphrase`
        );
      } else {
        flashNotice(
          `Imported ${res.records} drafts, ${res.profiles} profiles, ${res.profileEntries} fields`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read backup file');
    } finally {
      setImportBusy(false);
      if (importFileRef.current) importFileRef.current.value = '';
    }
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
      if (patch.retentionDays !== undefined || patch.siteRetentionDays !== undefined) {
        await loadVaultOverview();
      }
      flashNotice('Saved');
    }
  };

  const handleSaveCustomRetention = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customRetentionInput);
    if (!Number.isFinite(parsed) || parsed < MIN_RETENTION_DAYS) return;
    const clamped = clampRetentionDays(parsed);
    setCustomRetentionInput(String(clamped));
    await handlePatchConfig({ retentionDays: clamped });
  };

  const handleAddSiteRetention = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    const host = extractHostname(siteRetentionDomain);
    const parsed = Number(siteRetentionDaysInput);
    if (!host || !Number.isFinite(parsed) || parsed < MIN_RETENTION_DAYS) return;
    const clamped = clampRetentionDays(parsed);
    const nextMap = {
      ...(config.siteRetentionDays ?? {}),
      [host]: clamped,
    };
    setSiteRetentionDomain('');
    await handlePatchConfig({ siteRetentionDays: nextMap });
    flashNotice(`Drafts on ${host} kept for ${clamped} ${clamped === 1 ? 'day' : 'days'}`);
  };

  const handleRemoveSiteRetention = async (domain: string) => {
    if (!config) return;
    const nextMap = { ...(config.siteRetentionDays ?? {}) };
    delete nextMap[domain];
    await handlePatchConfig({ siteRetentionDays: nextMap });
    flashNotice(`Removed retention override for ${domain}`);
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

  const handleSaveEditedProfile = async (field: ProfileFieldEntry) => {
    const clean = editingValue.trim();
    if (!clean) return;
    const rest = field.values.filter((v) => v.value.trim().toLowerCase() !== clean.toLowerCase());
    const nextValues = [
      { value: clean, updatedAt: Date.now(), useCount: (field.values[0]?.useCount ?? 0) + 1 },
      ...rest,
    ];
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; field: ProfileFieldEntry }>
    >({
      type: 'SAVE_PROFILE_FIELD',
      fieldKey: field.fieldKey,
      category: field.category,
      isCustom: field.isCustom,
      payload: {
        label: field.label,
        tokens: field.tokens,
        values: nextValues,
      },
    });
    if (res.ok) {
      setEditingFieldKey(null);
      setEditingValue('');
      await loadVaultOverview();
      flashNotice('Profile updated');
    }
  };

  const handlePromoteProfileValue = async (field: ProfileFieldEntry, chosenValue: string) => {
    const target = field.values.find((v) => v.value === chosenValue);
    if (!target) return;
    const maxCount = Math.max(...field.values.map((v) => v.useCount), 1);
    const others = field.values.filter((v) => v.value !== chosenValue);
    const nextValues = [
      { ...target, useCount: maxCount + 1, updatedAt: Date.now() },
      ...others,
    ];
    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; field: ProfileFieldEntry }>
    >({
      type: 'SAVE_PROFILE_FIELD',
      fieldKey: field.fieldKey,
      category: field.category,
      isCustom: field.isCustom,
      payload: {
        label: field.label,
        tokens: field.tokens,
        values: nextValues,
      },
    });
    if (res.ok) {
      await loadVaultOverview();
      flashNotice('Primary value updated');
    }
  };

  const handleAddProfileField = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawVal = addValue.trim();
    if (!rawVal) return;

    let fieldKey: string;
    let label: string;
    let category: ProfileCategory;
    let isCustom = false;
    let tokens: string[];

    if (addPresetKey === '__custom__') {
      const cleanLabel = addCustomLabel.trim();
      if (!cleanLabel) return;
      tokens = Array.from(new Set(tokenizeSignal(cleanLabel))).sort();
      fieldKey = `custom:${(tokens.length > 0 ? tokens : [cleanLabel.toLowerCase().replace(/\s+/g, '_')]).join('_')}`;
      label = cleanLabel;
      category = 'custom';
      isCustom = true;
    } else {
      const def =
        CANONICAL_FIELD_DEFINITIONS.find((d) => d.key === addPresetKey) ??
        MANUAL_PROFILE_FIELD_DEFINITIONS.find((d) => d.key === addPresetKey);
      if (!def) return;
      fieldKey = def.key;
      label = def.label;
      category = def.category;
      tokens = tokenizeSignal(def.label);
    }

    const cleanVal = normalizeProfileValue(fieldKey, rawVal) || rawVal;

    const existing = profileFields.find((f) => f.fieldKey === fieldKey);
    const existingRest = (existing?.values ?? []).filter(
      (v) => v.value.trim().toLowerCase() !== cleanVal.toLowerCase()
    );
    const maxCount = Math.max(...existingRest.map((v) => v.useCount), 0);

    const res = await sendBackgroundMessage<
      Extract<BackgroundResponse, { ok: true; field: ProfileFieldEntry }>
    >({
      type: 'SAVE_PROFILE_FIELD',
      fieldKey,
      category,
      isCustom,
      payload: {
        label,
        tokens,
        values: [{ value: cleanVal, updatedAt: Date.now(), useCount: maxCount + 1 }, ...existingRest],
      },
    });

    if (res.ok) {
      setAddValue('');
      setAddCustomLabel('');
      setShowAddProfile(false);
      await loadVaultOverview();
      flashNotice('Saved to Profile');
    }
  };

  const handleDeleteProfileField = async (fieldKey: string) => {
    await sendBackgroundMessage({ type: 'DELETE_PROFILE_FIELD', fieldKey });
    await loadVaultOverview();
    flashNotice('Field removed');
  };

  const handleClearProfile = async () => {
    await sendBackgroundMessage({ type: 'CLEAR_PROFILE' });
    setConfirmClearProfile(false);
    await loadVaultOverview();
    flashNotice('Profile cleared');
  };

  const handleSelectProfile = async (profileId: string) => {
    await sendBackgroundMessage({ type: 'SET_ACTIVE_PROFILE', profileId });
    setActiveProfileId(profileId);
    await loadVaultOverview();
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProfileName.trim();
    if (!name) return;
    const res = await sendBackgroundMessage<BackgroundResponse>({
      type: 'CREATE_PROFILE',
      name,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const created = 'profile' in res ? res.profile : null;
    if (!created) return;
    setNewProfileName('');
    await sendBackgroundMessage({ type: 'SET_ACTIVE_PROFILE', profileId: created.id });
    await loadVaultOverview();
    flashNotice(`Created profile “${created.name}”`);
  };

  const handleDeletePersonProfile = async (profileId: string) => {
    const res = await sendBackgroundMessage<BackgroundResponse>({
      type: 'DELETE_PROFILE',
      profileId,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await loadVaultOverview();
    flashNotice('Profile deleted');
  };

  return (
    <div className="dv-shell">
      <header className="dv-topbar">
        <div className="dv-brand">
          <BrandMark size={26} />
          <h1>
            Form<span className="dv-brand-accent">Undo</span>
          </h1>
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
              className={`dv-rail-tab ${tab === 'profile' ? 'active' : ''}`}
              onClick={() => setTab('profile')}
            >
              <UserIcon size={16} />
              <span>Profile</span>
            </button>
            <button
              type="button"
              className={`dv-rail-tab ${tab === 'mydata' ? 'active' : ''}`}
              data-testid="dv-nav-mydata"
              onClick={() => setTab('mydata')}
            >
              <ShieldIcon size={16} />
              <span>What&apos;s saved</span>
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

          <div className="dv-rail-stats" aria-label="Saved summary">
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Saved copies</span>
              <span className="dv-rail-stat-value">{stats.totalSnapshots}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Pages</span>
              <span className="dv-rail-stat-value">{stats.uniqueUrls}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Profile</span>
              <span className="dv-rail-stat-value">{profileFields.length}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Space used</span>
              <span className="dv-rail-stat-value">{formatBytes(stats.estimatedBytes)}</span>
            </div>
            <div className="dv-rail-stat-row">
              <span className="dv-rail-stat-label">Protection</span>
              <span className="dv-rail-stat-value">
                {lockState.locked
                  ? 'Locked'
                  : lockState.mode === 'passphrase'
                    ? 'Unlocked'
                    : 'On device'}
              </span>
            </div>
          </div>

          <div className="dv-rail-support" aria-label="Support and social links">
            <a
              href={SUPPORT_LINKS.patreon}
              target="_blank"
              rel="noopener noreferrer"
              className="dv-tip-banner-link"
              aria-label="Buy me time — Support me on Patreon"
            >
              <img
                src="/icons/tip-patreon-banner.png"
                alt="Buy me time — Support me on Patreon"
                width={1380}
                height={300}
                className="dv-tip-banner-img"
              />
            </a>

            <div className="dv-follow-row">
              <span className="dv-follow-label">Follow Me</span>
              <div className="dv-follow-links">
                <a
                  href={SUPPORT_LINKS.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dv-social-link dv-social-website"
                  aria-label="Visit FormUndo website"
                  title="formundo.xyz"
                >
                  <GlobeIcon size={13} />
                </a>
                <a
                  href={SUPPORT_LINKS.x}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dv-social-link dv-social-x"
                  aria-label="Follow on X"
                  title="X (@hs58200p)"
                >
                  <XIcon size={12} />
                </a>
                <a
                  href={SUPPORT_LINKS.discord}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dv-social-link dv-social-discord"
                  aria-label="Connect on Discord"
                  title="Discord"
                >
                  <DiscordIcon size={13} />
                </a>
                <a
                  href={SUPPORT_LINKS.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dv-social-link dv-social-github"
                  aria-label="Follow on GitHub"
                  title="GitHub"
                >
                  <GitHubIcon size={13} />
                </a>
              </div>
            </div>
          </div>
        </aside>

        <main className="dv-main">
          {error ? (
            <div className="dv-banner dv-banner-error" role="alert">
              {error}
            </div>
          ) : null}

          {config && !hasDataConsent(config) ? (
            <section
              className="dv-panel"
              data-testid="dv-data-consent-card"
              role="region"
              aria-label="Data handling disclosure and agreement"
              style={{
                marginBottom: 16,
                border: '1.5px solid #000000',
                background: '#F6F4F1',
              }}
            >
              <div className="dv-panel-head" style={{ marginBottom: 8 }}>
                <div>
                  <h3 style={{ margin: 0 }}>Before we start — how FormUndo handles your data</h3>
                  <span className="dv-muted-note">
                    FormUndo collects nothing until you review and agree below.
                  </span>
                </div>
                <span className="dv-badge dv-badge-warn">Paused until agreed</span>
              </div>
              <ul
                style={{
                  margin: '0 0 12px',
                  paddingLeft: 18,
                  fontSize: 13,
                  lineHeight: 1.55,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <li>
                  <strong>Temporary drafts:</strong> Long answers (30+ characters) on real forms are
                  saved locally on this device, encrypted with AES-256-GCM, and auto-deleted after{' '}
                  {config.retentionDays} days.
                </li>
                <li>
                  <strong>Personal profile:</strong> Only personal details and links you explicitly
                  tick and confirm are saved to your Profile. Nothing is saved silently.
                </li>
                <li>
                  <strong>Always ignored:</strong> Passwords, one-time codes (OTP/2FA), payment
                  cards, national IDs / CNIC, AI chats, search boxes, and messaging apps are never
                  saved.
                </li>
                <li>
                  <strong>Your storage only:</strong> FormUndo has zero backend servers, zero
                  analytics, and zero telemetry. Optional Google Drive sync writes only one encrypted
                  file to your own hidden app folder (<code>drive.appdata</code>) and adheres to the
                  Google API Services User Data Policy (Limited Use).
                </li>
              </ul>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="dv-btn dv-btn-brand"
                  data-testid="dv-accept-consent-btn"
                  onClick={() =>
                    void handlePatchConfig({
                      dataConsentAccepted: true,
                      dataConsentAcceptedAt: Date.now(),
                      dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,
                    })
                  }
                >
                  I agree — enable FormUndo
                </button>
                <a
                  href="https://github.com/hashirsajid58200p/formundo/blob/main/PRIVACY.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dv-btn dv-btn-ghost dv-btn-sm"
                >
                  Read full Privacy Policy
                </a>
              </div>
            </section>
          ) : null}

          {config && hasDataConsent(config) && !config.onboardingCompleted ? (
            <OnboardingFlow
              retentionDays={config.retentionDays}
              onSelectRetention={async (days) => {
                setCustomRetentionMode(false);
                setCustomRetentionInput(String(days));
                await handlePatchConfig({ retentionDays: days });
              }}
              onOpenGoogleSync={async () => {
                await handlePatchConfig({ onboardingCompleted: true });
                setTab('security');
              }}
              onFinish={async () => {
                await handlePatchConfig({ onboardingCompleted: true });
              }}
            />
          ) : null}

          {tab === 'explorer' && (
            <>
              <div className="dv-section-head">
                <div className="dv-section-head-mascot">
                  <img
                    src="/icons/mascot-drafts.png"
                    alt=""
                    width={52}
                    height={52}
                    className="dv-section-mascot"
                  />
                  <div className="dv-section-head-copy">
                    <h2>Drafts</h2>
                    <p>Your recent form answers, saved privately on this device</p>
                  </div>
                </div>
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

                  {groupedSearchResults ? (
                    <div className="dv-panel">
                      <div className="dv-row">
                        <h3>
                          Search results (
                          <span className="dv-num">{groupedSearchResults.length}</span>{' '}
                          {groupedSearchResults.length === 1 ? 'field' : 'fields'})
                        </h3>
                        <button
                          type="button"
                          className="dv-btn dv-btn-sm"
                          onClick={() => {
                            setSearchQuery('');
                            setSearchResults(null);
                            setExpandedSearchHistory({});
                          }}
                        >
                          Clear
                        </button>
                      </div>
                      {groupedSearchResults.length === 0 ? (
                        <p className="dv-muted-note">No matching drafts found</p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {groupedSearchResults.slice(0, 50).map((group) => {
                            const snap = group.latest;
                            const historyItems = expandedSearchHistory[group.groupKey];
                            const isExpanded = Boolean(historyItems);
                            const isLoadingHistory = loadingSearchHistoryKey === group.groupKey;
                            return (
                              <div key={group.groupKey} className="dv-viewer-box">
                                <div className="dv-row">
                                  <div style={{ minWidth: 0 }}>
                                    <span style={{ fontWeight: 600 }}>
                                      {snap.payload.label || snap.payload.name || snap.kind}
                                    </span>{' '}
                                    <span className="dv-badge dv-num">
                                      {group.matchedSnapshots.length}{' '}
                                      {group.matchedSnapshots.length === 1 ? 'match' : 'matches'}
                                    </span>{' '}
                                    <span className="dv-muted-note">({snap.canonicalUrl})</span>
                                  </div>
                                  <div
                                    style={{
                                      display: 'flex',
                                      gap: 6,
                                      alignItems: 'center',
                                      flexShrink: 0,
                                    }}
                                  >
                                    <span className="dv-muted-note dv-num">
                                      {formatRelativeTime(snap.createdAt)}
                                    </span>
                                    <button
                                      type="button"
                                      className="dv-btn dv-btn-sm"
                                      data-testid="dv-search-history-toggle"
                                      aria-expanded={isExpanded}
                                      onClick={() => void handleToggleSearchHistory(snap)}
                                    >
                                      <HistoryIcon size={13} />
                                      <span>
                                        {isLoadingHistory
                                          ? 'Loading…'
                                          : isExpanded
                                            ? 'Hide history'
                                            : 'History'}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      className="dv-btn dv-btn-sm"
                                      data-testid="dv-search-open"
                                      onClick={() => handleJumpToDraftTimeline(snap)}
                                    >
                                      <span>Open</span>
                                    </button>
                                    <button
                                      type="button"
                                      className="dv-btn dv-btn-brand dv-btn-sm"
                                      data-testid="dv-search-copy"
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
                                {isExpanded && historyItems ? (
                                  <div
                                    className="dv-divider-top"
                                    data-testid="dv-search-history-list"
                                    style={{
                                      marginTop: 8,
                                      paddingTop: 8,
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 6,
                                    }}
                                  >
                                    <span className="dv-muted-note" style={{ fontWeight: 600 }}>
                                      Version history ({historyItems.length}{' '}
                                      {historyItems.length === 1 ? 'version' : 'versions'})
                                    </span>
                                    {historyItems.map((ver, idx) => (
                                      <div
                                        key={ver.id}
                                        style={{
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: 4,
                                          padding: '6px 8px',
                                          borderRadius: 6,
                                          background: '#F6F4F1',
                                          border: '1px solid #E4DED2',
                                        }}
                                      >
                                        <div className="dv-row">
                                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                            <span className="dv-badge dv-num">
                                              v{historyItems.length - idx}
                                            </span>
                                            <span className="dv-muted-note dv-num">
                                              {new Date(ver.createdAt).toLocaleString()}
                                            </span>
                                            <span className="dv-muted-note dv-num">
                                              {ver.wordCount}w, {ver.charCount}c
                                            </span>
                                            {ver.reason === 'pre-wipe' ? (
                                              <span className="dv-badge dv-badge-warn">
                                                Saved before clear
                                              </span>
                                            ) : null}
                                          </div>
                                          <button
                                            type="button"
                                            className="dv-btn dv-btn-sm"
                                            onClick={() => handleCopyText(ver.payload.value)}
                                          >
                                            <CopyIcon size={13} />
                                            <span>Copy</span>
                                          </button>
                                        </div>
                                        <div
                                          style={{
                                            fontSize: 12.5,
                                            whiteSpace: 'pre-wrap',
                                            wordBreak: 'break-word',
                                            maxHeight: 80,
                                            overflow: 'auto',
                                          }}
                                        >
                                          {ver.payload.value}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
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
                                            {session.fieldCount === 1 ? 'field' : 'fields'}
                                            {session.snapshotCount > session.fieldCount
                                              ? `, ${session.snapshotCount} versions`
                                              : ''}
                                          </span>
                                          {session.hasPreWipe ? (
                                            <span className="dv-badge dv-badge-warn">Saved before clear</span>
                                          ) : (
                                            <span>{formatRelativeTime(session.lastUpdatedAt)}</span>
                                          )}
                                        </div>
                                        {config ? (
                                          <div
                                            className="dv-muted-note"
                                            data-testid="dv-draft-expiry"
                                            style={{ fontSize: 11, marginTop: 2 }}
                                          >
                                            {formatExpiryCountdown(
                                              computeDraftExpiresAt(
                                                session.lastUpdatedAt,
                                                session.origin,
                                                config
                                              )
                                            )}
                                          </div>
                                        ) : null}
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
                                {config ? (
                                  <div
                                    className="dv-muted-note"
                                    data-testid="dv-draft-detail-expiry"
                                    style={{ marginTop: 4 }}
                                  >
                                    {(() => {
                                      const expiresAt = computeDraftExpiresAt(
                                        pageForm.updatedAt,
                                        pageForm.origin,
                                        config
                                      );
                                      const isOverride = hasSiteRetentionOverride(
                                        pageForm.origin,
                                        config.siteRetentionDays
                                      );
                                      return `${formatExpiryCountdown(expiresAt)} (${new Date(expiresAt).toLocaleDateString()}${isOverride ? ', site rule' : ''})`;
                                    })()}
                                  </div>
                                ) : null}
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
                                  `${field.kind || 'field'} #${Number.isFinite(field.fingerprintMeta?.fieldIndex) ? field.fingerprintMeta.fieldIndex + 1 : 1}`;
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
                                    {fieldVersions.length > 1 ? (
                                      <span className="dv-badge dv-badge-brand dv-num">
                                        v{versionIndex + 1} / {fieldVersions.length}
                                      </span>
                                    ) : null}
                                    <span className="dv-muted-note dv-num">
                                      Saved {new Date(currentSnap.createdAt).toLocaleString()}
                                    </span>
                                    {currentSnap.reason === 'pre-wipe' ? (
                                      <span className="dv-badge dv-badge-warn">Saved before clear</span>
                                    ) : null}
                                  </div>
                                  {fieldVersions.length > 1 ? (
                                    <span className="dv-muted-note dv-num">
                                      {currentSnap.wordCount} words
                                    </span>
                                  ) : null}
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

                                <div
                                  className="dv-muted-note"
                                  data-testid="draft-why-saved"
                                  style={{ fontSize: 12 }}
                                >
                                  <strong>Why was this saved?</strong>{' '}
                                  {describeWhyDraftSaved(currentSnap)}
                                </div>

                                <div className="dv-row">
                                  <div className="dv-row" style={{ gap: 6 }}>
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
                                      className="dv-btn dv-btn-ghost dv-btn-sm"
                                      data-testid="draft-wrong-field-btn"
                                      onClick={() => void handleMarkWrongDraftField(currentSnap)}
                                    >
                                      Wrong field
                                    </button>
                                  </div>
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

          {tab === 'profile' && (
            <>
              <div className="dv-section-head">
                <div className="dv-section-head-mascot">
                  <img
                    src="/icons/mascot-profile.png"
                    alt=""
                    width={52}
                    height={52}
                    className="dv-section-mascot"
                  />
                  <div className="dv-section-head-copy">
                    <h2>Profile</h2>
                    <p>Save your name, parent name, birthday, email, and links to fill forms in one click</p>
                  </div>
                </div>
                {!lockState.locked ? (
                  <button
                    type="button"
                    className="dv-btn dv-btn-primary dv-btn-sm"
                    onClick={() => setShowAddProfile((prev) => !prev)}
                  >
                    <PlusIcon size={14} />
                    <span>{showAddProfile ? 'Cancel' : 'Add field'}</span>
                  </button>
                ) : null}
              </div>

              {lockState.locked ? (
                <form onSubmit={handleUnlock} className="dv-panel" style={{ maxWidth: 400 }}>
                  <div className="dv-panel-head">
                    <h3>Unlock FormUndo</h3>
                    <LockIcon size={16} />
                  </div>
                  <p className="dv-panel-sub">Enter your passphrase to view your profile.</p>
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
                  {cleanupReport &&
                  !cleanupReport.reviewDismissed &&
                  cleanupReport.reviewItems.length > 0 ? (
                    <section className="dv-panel" data-testid="options-cleanup-review">
                      <div className="dv-panel-head">
                        <h3>Review saved items from before the update</h3>
                        <button
                          type="button"
                          className="dv-btn dv-btn-ghost dv-btn-sm"
                          onClick={async () => {
                            const res = await sendBackgroundMessage<
                              Extract<
                                BackgroundResponse,
                                { ok: true; cleanupReport: SmartCaptureCleanupReport | null }
                              >
                            >({ type: 'DISMISS_ALL_CLEANUP_REVIEW' });
                            if (res.ok) setCleanupReport(res.cleanupReport);
                            flashNotice('Review marked done');
                          }}
                        >
                          Done reviewing
                        </button>
                      </div>
                      <p className="dv-panel-sub">
                        {cleanupReport.removedDrafts > 0 || cleanupReport.removedProfileEntries > 0
                          ? `Removed ${cleanupReport.removedDrafts} old search/chat drafts and ${cleanupReport.removedProfileEntries} code entries automatically. `
                          : ''}
                        Check these saved names and custom fields — keep what is yours and remove anything that is not.
                      </p>
                      <div className="dv-stack-sm" style={{ marginTop: 10 }}>
                        {cleanupReport.reviewItems.map((item) => (
                          <div
                            key={`${item.profileId}:${item.fieldKey}`}
                            className="dv-row"
                            style={{
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '8px 10px',
                              border: '1px solid var(--dv-border)',
                              borderRadius: 'var(--dv-radius-md)',
                              gap: 10,
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontWeight: 600, fontSize: 13 }}>
                                {item.label}{' '}
                                <span className="dv-muted-note" style={{ fontWeight: 400 }}>
                                  ({item.reason === 'legacy-custom' ? 'old custom field' : 'saved name'})
                                </span>
                              </div>
                              <div
                                className="dv-muted-note"
                                style={{
                                  fontSize: 12.5,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.value}
                              </div>
                            </div>
                            <div className="dv-row" style={{ gap: 6, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="dv-btn dv-btn-sm"
                                onClick={async () => {
                                  const res = await sendBackgroundMessage<
                                    Extract<
                                      BackgroundResponse,
                                      { ok: true; cleanupReport: SmartCaptureCleanupReport | null }
                                    >
                                  >({
                                    type: 'DISMISS_CLEANUP_REVIEW_ITEM',
                                    profileId: item.profileId,
                                    fieldKey: item.fieldKey,
                                  });
                                  if (res.ok) setCleanupReport(res.cleanupReport);
                                }}
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                className="dv-btn dv-btn-danger dv-btn-sm"
                                onClick={async () => {
                                  await sendBackgroundMessage({
                                    type: 'DELETE_PROFILE_FIELD',
                                    fieldKey: item.fieldKey,
                                    profileId: item.profileId,
                                  });
                                  const res = await sendBackgroundMessage<
                                    Extract<
                                      BackgroundResponse,
                                      { ok: true; cleanupReport: SmartCaptureCleanupReport | null }
                                    >
                                  >({
                                    type: 'DISMISS_CLEANUP_REVIEW_ITEM',
                                    profileId: item.profileId,
                                    fieldKey: item.fieldKey,
                                  });
                                  if (res.ok) setCleanupReport(res.cleanupReport);
                                  await loadVaultOverview();
                                  flashNotice(`Removed ${item.label}`);
                                }}
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  ) : null}

                  {pendingReviews.length > 0 ? (
                    <section className="dv-panel" data-testid="options-pending-reviews">
                      <div className="dv-panel-head">
                        <h3>Pending review</h3>
                        <span className="dv-badge dv-badge-brand dv-num">
                          {pendingReviews.length} waiting
                        </span>
                      </div>
                      <p className="dv-panel-sub">
                        New details from your submitted forms wait here until you tick what to save.
                      </p>
                      <div className="dv-people-list">
                        {pendingReviews.map((item) => (
                          <div key={item.id} className="dv-people-row">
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
                              style={{ flexShrink: 0, width: 15, height: 15, cursor: 'pointer' }}
                            />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                              <span style={{ fontSize: 12, fontWeight: 600 }}>
                                {item.label || item.fieldKey}
                              </span>
                              <span className="dv-muted-note" style={{ wordBreak: 'break-word' }}>
                                {item.value}
                              </span>
                              <span className="dv-muted-note" style={{ fontSize: 11 }}>
                                Why was this saved? {describeWhyProfileSaved(item)}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="dv-btn dv-btn-brand dv-btn-sm"
                                onClick={() => void handleAcceptPendingReviews([item.id])}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="dv-btn dv-btn-ghost dv-btn-sm"
                                onClick={() => void handleDismissPendingReviews([item.id])}
                              >
                                Wrong field
                              </button>
                              <button
                                type="button"
                                className="dv-btn dv-btn-sm"
                                onClick={() => void handleDismissPendingReviews([item.id])}
                              >
                                Discard
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="dv-backup-actions" style={{ marginTop: 10 }}>
                        <button
                          type="button"
                          className="dv-btn dv-btn-brand dv-btn-sm"
                          disabled={selectedPendingIds.size === 0}
                          onClick={() => void handleSaveSelectedPendingReviews()}
                        >
                          {selectedPendingIds.size === pendingReviews.length
                            ? `Save all (${pendingReviews.length})`
                            : `Save selected (${selectedPendingIds.size})`}
                        </button>
                        <button
                          type="button"
                          className="dv-btn dv-btn-sm"
                          onClick={() =>
                            void handleDismissPendingReviews(pendingReviews.map((item) => item.id))
                          }
                        >
                          Discard all
                        </button>
                      </div>
                    </section>
                  ) : null}

                  {showAddProfile ? (
                    <form onSubmit={handleAddProfileField} className="dv-panel">
                      <div className="dv-add-form">
                        <select
                          className="dv-input"
                          value={addPresetKey}
                          onChange={(e) => setAddPresetKey(e.target.value)}
                          aria-label="Field type"
                        >
                          <optgroup label="Personal & links">
                            {CANONICAL_FIELD_DEFINITIONS.map((def) => (
                              <option key={def.key} value={def.key}>
                                {def.label}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Address & work (optional)">
                            {MANUAL_PROFILE_FIELD_DEFINITIONS.map((def) => (
                              <option key={def.key} value={def.key}>
                                {def.label}
                              </option>
                            ))}
                          </optgroup>
                          <option value="__custom__">Custom field…</option>
                        </select>
                        <input
                          type={addPresetKey === 'dateOfBirth' ? 'date' : 'text'}
                          className="dv-input"
                          placeholder={
                            addPresetKey === 'dateOfBirth'
                              ? 'YYYY-MM-DD'
                              : addPresetKey === '__custom__'
                                ? 'Value'
                                : 'Enter value'
                          }
                          value={addValue}
                          onChange={(e) => setAddValue(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="dv-btn dv-btn-brand"
                          disabled={
                            !addValue.trim() ||
                            (addPresetKey === '__custom__' && !addCustomLabel.trim())
                          }
                        >
                          Save
                        </button>
                      </div>
                      {addPresetKey === '__custom__' ? (
                        <input
                          type="text"
                          className="dv-input"
                          placeholder="Custom field name (e.g. Discord Handle)"
                          value={addCustomLabel}
                          onChange={(e) => setAddCustomLabel(e.target.value)}
                        />
                      ) : null}
                    </form>
                  ) : null}

                  {profileFields.length === 0 ? (
                    <div className="dv-panel">
                      <h3>No details saved yet</h3>
                      <p className="dv-panel-sub">
                        Submit a form to save your details, or click Add field above.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="dv-profile-grid">
                        {PROFILE_SECTIONS.map((section) => {
                          const items = profileFields.filter((f) =>
                            section.categories.includes(f.category)
                          );
                          if (items.length === 0) return null;
                          return (
                            <section key={section.id} className="dv-panel">
                              <div className="dv-panel-head">
                                <h3>{section.title}</h3>
                                <span className="dv-muted-note dv-num">{items.length}</span>
                              </div>
                              <div className="dv-profile-list">
                                {items.map((field) => {
                                  const primary = field.values[0]?.value ?? '';
                                  const alternates = field.values.slice(1);
                                  const isEditing = editingFieldKey === field.fieldKey;
                                  return (
                                    <div key={field.fieldKey} className="dv-profile-row">
                                      <div className="dv-profile-row-top">
                                        <span className="dv-profile-label">
                                          <span>{field.label}</span>
                                          {field.isCustom ? (
                                            <span className="dv-badge">Custom</span>
                                          ) : null}
                                        </span>
                                        <div style={{ display: 'flex', gap: 4 }}>
                                          {!isEditing ? (
                                            <button
                                              type="button"
                                              className="dv-btn dv-btn-ghost dv-btn-sm"
                                              onClick={() => {
                                                setEditingFieldKey(field.fieldKey);
                                                setEditingValue(primary);
                                              }}
                                            >
                                              Edit
                                            </button>
                                          ) : null}
                                          <button
                                            type="button"
                                            className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                                            aria-label={`Copy ${field.label}`}
                                            onClick={() => void handleCopyText(primary)}
                                          >
                                            <CopyIcon size={13} />
                                          </button>
                                          <button
                                            type="button"
                                            className="dv-btn dv-btn-ghost dv-btn-sm"
                                            data-testid="profile-wrong-field-btn"
                                            onClick={() =>
                                              void handleDeleteProfileField(field.fieldKey)
                                            }
                                          >
                                            Wrong field
                                          </button>
                                          <button
                                            type="button"
                                            className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                                            aria-label={`Delete ${field.label}`}
                                            onClick={() =>
                                              void handleDeleteProfileField(field.fieldKey)
                                            }
                                          >
                                            <TrashIcon size={13} />
                                          </button>
                                        </div>
                                      </div>

                                      {isEditing ? (
                                        <div className="dv-inline-form">
                                          <input
                                            type={field.fieldKey === 'dateOfBirth' ? 'date' : 'text'}
                                            className="dv-input"
                                            value={editingValue}
                                            onChange={(e) => setEditingValue(e.target.value)}
                                            autoFocus
                                          />
                                          <button
                                            type="button"
                                            className="dv-btn dv-btn-brand"
                                            onClick={() => void handleSaveEditedProfile(field)}
                                          >
                                            Save
                                          </button>
                                          <button
                                            type="button"
                                            className="dv-btn"
                                            onClick={() => setEditingFieldKey(null)}
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <>
                                          <div className="dv-profile-val">{primary}</div>
                                          <div
                                            className="dv-muted-note"
                                            data-testid="profile-why-saved"
                                            style={{ fontSize: 11.5, marginTop: 4 }}
                                          >
                                            Why was this saved?{' '}
                                            {describeWhyProfileSaved({
                                              fieldKey: field.fieldKey,
                                              label: field.label,
                                              isCustom: field.isCustom,
                                              savedReason: field.values[0]?.savedReason,
                                              sourceOrigin: field.values[0]?.sourceOrigin,
                                            })}
                                          </div>
                                        </>
                                      )}

                                      {alternates.length > 0 && !isEditing ? (
                                        <div className="dv-profile-alts">
                                          {alternates.map((alt) => (
                                            <button
                                              key={alt.value}
                                              type="button"
                                              className="dv-alt-chip"
                                              title="Click to make primary"
                                              onClick={() =>
                                                void handlePromoteProfileValue(field, alt.value)
                                              }
                                            >
                                              {alt.value}
                                            </button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            </section>
                          );
                        })}
                      </div>

                      <div>
                        {!confirmClearProfile ? (
                          <button
                            type="button"
                            className="dv-btn dv-btn-danger dv-btn-sm"
                            onClick={() => setConfirmClearProfile(true)}
                          >
                            <TrashIcon size={14} />
                            <span>Clear profile</span>
                          </button>
                        ) : (
                          <div className="dv-row" style={{ justifyContent: 'flex-start' }}>
                            <span style={{ color: 'var(--dv-danger)', fontSize: 12.5 }}>
                              Delete all {profileFields.length} saved profile fields?
                            </span>
                            <button
                              type="button"
                              className="dv-btn dv-btn-sm"
                              onClick={() => setConfirmClearProfile(false)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="dv-btn dv-btn-danger dv-btn-sm"
                              onClick={() => void handleClearProfile()}
                            >
                              Confirm
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  <section className="dv-panel" style={{ marginTop: 12 }}>
                    <div className="dv-panel-head">
                      <h3>People</h3>
                      <span className="dv-muted-note dv-num">{profiles.length}</span>
                    </div>
                    <p className="dv-panel-sub">
                      Optional: keep details separate if more than one person uses this browser.
                    </p>
                    <div className="dv-people-list">
                      {profiles.map((profile) => {
                        const active = profile.id === activeProfileId;
                        return (
                          <div
                            key={profile.id}
                            className={`dv-people-row${active ? ' is-active' : ''}`}
                            data-testid="dv-profile-list-item"
                          >
                            <button
                              type="button"
                              className="dv-people-select"
                              onClick={() => void handleSelectProfile(profile.id)}
                            >
                              <UserIcon size={14} />
                              <span className="dv-people-name">{profile.name}</span>
                              {profile.isDefault ? (
                                <span className="dv-badge">Default</span>
                              ) : null}
                              {active ? <span className="dv-badge">Active</span> : null}
                            </button>
                            <button
                              type="button"
                              className="dv-btn dv-btn-ghost dv-btn-sm"
                              aria-label={`Rename ${profile.name}`}
                              onClick={() => {
                                setRenamingProfileId(profile.id);
                                setRenamingProfileName(profile.name);
                              }}
                            >
                              Rename
                            </button>
                            {profiles.length > 1 ? (
                              <button
                                type="button"
                                className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                                aria-label={`Delete ${profile.name}`}
                                onClick={() => void handleDeletePersonProfile(profile.id)}
                              >
                                <TrashIcon size={13} />
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    {renamingProfileId ? (
                      <form onSubmit={handleRenameProfile} className="dv-inline-form" style={{ marginTop: 10 }}>
                        <input
                          type="text"
                          className="dv-input"
                          value={renamingProfileName}
                          onChange={(e) => setRenamingProfileName(e.target.value)}
                          aria-label="Updated profile name"
                        />
                        <button type="submit" className="dv-btn dv-btn-primary dv-btn-sm">
                          Save name
                        </button>
                        <button
                          type="button"
                          className="dv-btn dv-btn-sm"
                          onClick={() => setRenamingProfileId(null)}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : null}
                    <form onSubmit={handleCreateProfile} className="dv-inline-form" style={{ marginTop: 12 }}>
                      <input
                        type="text"
                        className="dv-input"
                        placeholder="New profile name"
                        value={newProfileName}
                        onChange={(e) => setNewProfileName(e.target.value)}
                        aria-label="New profile name"
                      />
                      <button
                        type="submit"
                        className="dv-btn dv-btn-brand"
                        disabled={!newProfileName.trim()}
                      >
                        Add person
                      </button>
                    </form>
                    {profiles.length >= 2 ? (
                      <form
                        onSubmit={handleMergeProfiles}
                        className="dv-inline-form dv-divider-top"
                        data-testid="dv-merge-profiles-form"
                        style={{ marginTop: 12, paddingTop: 12, flexWrap: 'wrap' }}
                      >
                        <select
                          className="dv-input"
                          aria-label="Source profile to merge"
                          data-testid="dv-merge-source"
                          value={mergeSourceId}
                          onChange={(e) => setMergeSourceId(e.target.value)}
                          style={{ flex: 1, minWidth: 130 }}
                        >
                          {profiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <span className="dv-muted-note">into</span>
                        <select
                          className="dv-input"
                          aria-label="Target profile to keep"
                          data-testid="dv-merge-target"
                          value={mergeTargetId}
                          onChange={(e) => setMergeTargetId(e.target.value)}
                          style={{ flex: 1, minWidth: 130 }}
                        >
                          {profiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          className="dv-btn dv-btn-sm"
                          data-testid="dv-merge-submit"
                          disabled={!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId}
                        >
                          Merge profiles
                        </button>
                      </form>
                    ) : null}
                  </section>

                  <section className="dv-panel" style={{ marginTop: 12 }}>
                    <div className="dv-panel-head">
                      <h3>Delete everything</h3>
                    </div>
                    <p className="dv-panel-sub">
                      Permanently erase all saved drafts, all people profiles, and all pending items
                      from this browser.
                    </p>
                    {!confirmDeleteEverything ? (
                      <button
                        type="button"
                        className="dv-btn dv-btn-danger dv-btn-sm"
                        data-testid="dv-delete-everything-btn"
                        onClick={() => setConfirmDeleteEverything(true)}
                      >
                        <TrashIcon size={14} />
                        <span>Delete everything</span>
                      </button>
                    ) : (
                      <div className="dv-row" style={{ justifyContent: 'flex-start' }}>
                        <span style={{ color: 'var(--dv-danger)', fontSize: 12.5 }}>
                          Erase all drafts, profiles, and pending reviews?
                        </span>
                        <button
                          type="button"
                          className="dv-btn dv-btn-sm"
                          onClick={() => setConfirmDeleteEverything(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="dv-btn dv-btn-danger dv-btn-sm"
                          data-testid="dv-delete-everything-confirm"
                          onClick={() => void handleDeleteEverything()}
                        >
                          Confirm delete everything
                        </button>
                      </div>
                    )}
                  </section>
                </>
              )}
            </>
          )}

          {tab === 'mydata' && (
            <div data-testid="dv-what-is-saved">
              <div className="dv-section-head">
                <div className="dv-section-head-mascot">
                  <img
                    src="/icons/mascot-security.png"
                    alt=""
                    width={52}
                    height={52}
                    className="dv-section-mascot"
                  />
                  <div className="dv-section-head-copy">
                    <h2>What is saved about me</h2>
                    <p>
                      Everything FormUndo stores on this device or in your own Google Drive
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dv-btn dv-btn-sm"
                    data-testid="dv-mydata-copy-summary"
                    onClick={() => void handleCopyWhatIsSavedSummary()}
                  >
                    <CopyIcon size={14} />
                    <span>Copy summary</span>
                  </button>
                  <button
                    type="button"
                    className="dv-btn dv-btn-sm"
                    onClick={() => void handleExportBackup()}
                  >
                    <DownloadIcon size={14} />
                    <span>Export backup</span>
                  </button>
                </div>
              </div>

              <div className="dv-settings-grid">
                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Where your data lives</h3>
                    <span className="dv-badge dv-badge-success">Zero FormUndo servers</span>
                  </div>
                  <p className="dv-panel-sub">
                    Zero FormUndo servers, zero analytics, and zero telemetry. FormUndo never sends
                    your form data to any developer server.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                    <div>
                      <strong>On this device:</strong> Saved privately in your browser (
                      {lockState.mode === 'passphrase'
                        ? lockState.locked
                          ? 'Locked with your passphrase'
                          : 'Passphrase lock active'
                        : 'Unlocked automatically on this browser'}
                      )
                    </div>
                    <div>
                      <strong>Google Drive backup:</strong>{' '}
                      {cloudStatus?.ready
                        ? `${cloudStatus.accountLabel} (locked with your sync passphrase)`
                        : 'Off (this device only)'}
                    </div>
                    <div>
                      <strong>Never saved:</strong> Passwords, one-time codes (OTP / 2FA), payment
                      cards, IDs, and login or checkout pages.
                    </div>
                  </div>
                </section>

                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Permanent profile (never expires)</h3>
                    <button
                      type="button"
                      className="dv-btn dv-btn-sm"
                      onClick={() => setTab('profile')}
                    >
                      Edit profile
                    </button>
                  </div>
                  <p className="dv-panel-sub">
                    Links, email, phone, and details you explicitly approved. Kept until you edit or
                    delete them.
                  </p>
                  {lockState.locked ? (
                    <p className="dv-muted-note">Unlock your vault to inspect saved profile fields.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {profiles.map((person) => {
                        const fields = allProfileFieldsByPerson[person.id] ?? [];
                        return (
                          <div
                            key={person.id}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 8,
                              background: '#F6F4F1',
                              border: '1px solid #E4DED2',
                            }}
                          >
                            <div className="dv-row" style={{ marginBottom: 4 }}>
                              <strong>
                                {person.name}
                                {person.isDefault ? ' (Default)' : ''}
                              </strong>
                              <span className="dv-muted-note dv-num">
                                {fields.length} {fields.length === 1 ? 'field' : 'fields'}
                              </span>
                            </div>
                            {fields.length === 0 ? (
                              <span className="dv-muted-note">No saved fields</span>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                {fields.map((f) => (
                                  <div
                                    key={f.fieldKey}
                                    style={{ fontSize: 12.5, wordBreak: 'break-word' }}
                                  >
                                    <span style={{ fontWeight: 600 }}>{f.label}:</span>{' '}
                                    {f.values.map((v) => v.value).join(', ')}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Temporary drafts (auto-expire)</h3>
                    <button
                      type="button"
                      className="dv-btn dv-btn-sm"
                      onClick={() => setTab('explorer')}
                    >
                      Browse drafts
                    </button>
                  </div>
                  <p className="dv-panel-sub">
                    {sessions.length} {sessions.length === 1 ? 'page' : 'pages'},{' '}
                    {stats.totalSnapshots} saved copies ({formatBytes(stats.estimatedBytes)}), kept
                    for {config?.retentionDays ?? 3}{' '}
                    {(config?.retentionDays ?? 3) === 1 ? 'day' : 'days'}
                  </p>
                  {sessions.length === 0 ? (
                    <p className="dv-muted-note">No temporary drafts stored right now.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {sessions.slice(0, 12).map((s) => (
                        <div
                          key={s.canonicalUrl}
                          className="dv-row"
                          style={{
                            fontSize: 12.5,
                            padding: '5px 8px',
                            borderRadius: 6,
                            background: '#F6F4F1',
                            border: '1px solid #E4DED2',
                          }}
                        >
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '65%',
                            }}
                            title={s.canonicalUrl}
                          >
                            {s.canonicalUrl}
                          </span>
                          <span className="dv-muted-note dv-num">
                            {s.fieldCount} {s.fieldCount === 1 ? 'field' : 'fields'},{' '}
                            {config
                              ? formatExpiryCountdown(
                                  computeDraftExpiresAt(s.lastUpdatedAt, s.origin, config)
                                )
                              : ''}
                          </span>
                        </div>
                      ))}
                      {sessions.length > 12 ? (
                        <span className="dv-muted-note">
                          +{sessions.length - 12} more pages in Drafts
                        </span>
                      ) : null}
                    </div>
                  )}
                </section>

                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Pending review &amp; site rules</h3>
                    <button
                      type="button"
                      className="dv-btn dv-btn-sm"
                      onClick={() => setTab('rules')}
                    >
                      Edit settings
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                    <div>
                      <strong>Pending profile items:</strong> {pendingReviews.length} waiting for
                      your approval
                    </div>
                    <div>
                      <strong>Never on this site (blocked):</strong>{' '}
                      {config?.exclusions.blockedDomains.length
                        ? config.exclusions.blockedDomains.join(', ')
                        : 'None'}
                    </div>
                    <div>
                      <strong>Paused sites:</strong>{' '}
                      {config?.exclusions.pausedDomains.length
                        ? config.exclusions.pausedDomains.join(', ')
                        : 'None'}
                    </div>
                    <div>
                      <strong>Per-site draft retention overrides:</strong>{' '}
                      {config && Object.keys(config.siteRetentionDays ?? {}).length > 0
                        ? Object.entries(config.siteRetentionDays)
                            .map(([d, days]) => `${d} (${days}d)`)
                            .join(', ')
                        : 'None'}
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <>
              <div className="dv-section-head">
                <div className="dv-section-head-mascot">
                  <img
                    src="/icons/mascot-security.png"
                    alt=""
                    width={52}
                    height={52}
                    className="dv-section-mascot"
                  />
                  <div className="dv-section-head-copy">
                    <h2>Security</h2>
                    <p>Google Drive backup, passphrase lock, and backup files</p>
                  </div>
                </div>
              </div>

              <div className="dv-settings-grid">
                <CloudSyncCard
                  vaultLocked={lockState.locked}
                  onVaultRestored={loadVaultOverview}
                  onBanner={(msg, isError) => {
                    if (isError) {
                      setError(msg);
                    } else {
                      flashNotice(msg);
                    }
                  }}
                />

                <section className="dv-panel" data-testid="dv-plan-card">
                  <div className="dv-panel-head">
                    <h3>Plan &amp; license</h3>
                    <span className="dv-badge dv-badge-success">
                      {isProPaywallEnforced() ? 'Free plan' : 'All features open (beta)'}
                    </span>
                  </div>
                  <p className="dv-panel-sub">
                    FormUndo keeps local recovery and your personal profile free forever.
                  </p>
                  <ul
                    style={{
                      margin: '8px 0 0',
                      paddingLeft: 18,
                      fontSize: 12.5,
                      lineHeight: 1.55,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <li>
                      <strong>Free:</strong> Temporary form drafts, 1 personal profile, and
                      encrypted local backup files.
                    </li>
                    <li>
                      <strong>Pro:</strong> Personal Cloud Sync (your own Google Drive / Dropbox /
                      WebDAV) and multiple people&apos;s profiles.
                    </li>
                    <li>
                      <strong>Privacy rule:</strong> Zero FormUndo servers and zero telemetry. When
                      Pro billing launches, license checks contact only the external payment
                      provider with your license key.
                    </li>
                  </ul>
                </section>

                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Passphrase lock</h3>
                    {lockState.mode === 'passphrase' && !lockState.locked ? (
                      <span className="dv-badge dv-badge-success">Passphrase Lock Active</span>
                    ) : null}
                  </div>
                  <p className="dv-panel-sub">
                    Ask for a passphrase before anyone can open your saved drafts or profile.
                  </p>

                  {lockState.mode === 'auto' ? (
                    <>
                      <p className="dv-muted-note" data-testid="dv-autokey-disclosure" style={{ marginBottom: 10 }}>
                        Without a passphrase, your unlock key is stored alongside your browser data
                        on this device. Set a passphrase below if you share this computer so nobody
                        else can open your saved details.
                      </p>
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
                    </>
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

                <section className="dv-panel" data-testid="dv-backup-panel">
                  <div className="dv-panel-head">
                    <h3>Backup file</h3>
                  </div>
                  <p className="dv-panel-sub">
                    Save a locked backup file to your computer, or restore from one later. Importing
                    replaces your current drafts and profiles.
                  </p>
                  <div className="dv-backup-actions">
                    <button
                      type="button"
                      className="dv-btn dv-btn-brand"
                      onClick={() => void handleExportBackup()}
                    >
                      <DownloadIcon size={14} />
                      <span>Save backup file</span>
                    </button>
                    <button
                      type="button"
                      className="dv-btn"
                      data-testid="dv-import-backup"
                      disabled={importBusy}
                      onClick={handleImportBackupClick}
                    >
                      <UploadIcon size={14} />
                      <span>{importBusy ? 'Importing…' : 'Restore backup file'}</span>
                    </button>
                    <input
                      ref={importFileRef}
                      type="file"
                      accept="application/json,.json"
                      hidden
                      data-testid="dv-import-backup-file"
                      onChange={(e) => void handleImportBackupFile(e.target.files?.[0] ?? null)}
                    />
                  </div>
                  <p className="dv-muted-note dv-divider-top">
                    Always skipped automatically: passwords, one-time codes (OTP / 2FA), payment
                    cards, IDs, and login or checkout pages.
                  </p>
                </section>
              </div>
            </>
          )}

          {tab === 'rules' && config && (
            <>
              <div className="dv-section-head">
                <div className="dv-section-head-mascot">
                  <img
                    src="/icons/mascot-settings.png"
                    alt=""
                    width={52}
                    height={52}
                    className="dv-section-mascot"
                  />
                  <div className="dv-section-head-copy">
                    <h2>Settings</h2>
                    <p>Choose what FormUndo saves, how long drafts stay, and which sites to skip</p>
                  </div>
                </div>
              </div>

              <div className="dv-settings-grid">
                <section className="dv-panel">
                  <div className="dv-panel-head">
                    <h3>Saving &amp; drafts</h3>
                  </div>

                  <div>
                    <ToggleSwitch
                      label="Auto-save form drafts"
                      checked={config.enabled}
                      onChange={(enabled) => void handlePatchConfig({ enabled })}
                    />
                    <ToggleSwitch
                      label="Ask to save new details after submitting a form"
                      checked={config.autoLearnProfile}
                      onChange={(autoLearnProfile) =>
                        void handlePatchConfig({ autoLearnProfile })
                      }
                    />
                    <ToggleSwitch
                      label="Offer one-click autofill from your Profile"
                      checked={config.enableProfileAutofill}
                      onChange={(enableProfileAutofill) =>
                        void handlePatchConfig({ enableProfileAutofill })
                      }
                    />
                    <ToggleSwitch
                      label="Show corner button on pages"
                      checked={config.showIndicator}
                      onChange={(showIndicator) => void handlePatchConfig({ showIndicator })}
                    />
                    <ToggleSwitch
                      label="Show small fill icon inside empty fields"
                      checked={config.showInlineTrigger}
                      onChange={(showInlineTrigger) =>
                        void handlePatchConfig({ showInlineTrigger })
                      }
                    />
                    <ToggleSwitch
                      label="Ignore search bars"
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
                        value={
                          customRetentionMode ||
                          !(RETENTION_PRESET_DAYS as readonly number[]).includes(
                            config.retentionDays
                          )
                            ? 'custom'
                            : String(config.retentionDays)
                        }
                        onChange={(e) => {
                          if (e.target.value === 'custom') {
                            setCustomRetentionMode(true);
                            setCustomRetentionInput(String(config.retentionDays));
                          } else {
                            setCustomRetentionMode(false);
                            const days = Number(e.target.value);
                            setCustomRetentionInput(String(days));
                            void handlePatchConfig({ retentionDays: days });
                          }
                        }}
                      >
                        <option value="1">1 day</option>
                        <option value="2">2 days</option>
                        <option value="3">3 days (default)</option>
                        <option value="7">7 days</option>
                        <option value="30">30 days</option>
                        <option value="custom">Custom…</option>
                      </select>
                    </label>
                    {customRetentionMode ? (
                      <form
                        onSubmit={handleSaveCustomRetention}
                        className="dv-inline-form"
                        style={{ marginTop: 6, marginBottom: 8 }}
                      >
                        <input
                          type="number"
                          className="dv-input"
                          data-testid="dv-custom-retention-days"
                          min={MIN_RETENTION_DAYS}
                          max={MAX_RETENTION_DAYS}
                          value={customRetentionInput}
                          onChange={(e) => setCustomRetentionInput(e.target.value)}
                          aria-label="Custom retention days"
                        />
                        <span className="dv-muted-note">days</span>
                        <button
                          type="submit"
                          className="dv-btn dv-btn-primary dv-btn-sm"
                          data-testid="dv-custom-retention-save"
                        >
                          Save
                        </button>
                      </form>
                    ) : null}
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
                    <p className="dv-muted-note" style={{ marginTop: 8 }}>
                      Old drafts delete automatically so storage stays light. Your saved Profile
                      details never expire.
                    </p>
                  </div>

                  <div className="dv-divider-top" data-testid="dv-site-retention-section">
                    <div className="dv-panel-head" style={{ marginBottom: 6 }}>
                      <h4 style={{ margin: 0, fontSize: 13 }}>Per-site draft retention</h4>
                    </div>
                    <form
                      onSubmit={handleAddSiteRetention}
                      className="dv-inline-form"
                      style={{ marginBottom: 8 }}
                    >
                      <input
                        type="text"
                        className="dv-input"
                        data-testid="dv-site-retention-domain"
                        placeholder="jobs.example.com"
                        value={siteRetentionDomain}
                        onChange={(e) => setSiteRetentionDomain(e.target.value)}
                        aria-label="Site domain for retention override"
                      />
                      <input
                        type="number"
                        className="dv-input"
                        data-testid="dv-site-retention-days"
                        min={MIN_RETENTION_DAYS}
                        max={MAX_RETENTION_DAYS}
                        value={siteRetentionDaysInput}
                        onChange={(e) => setSiteRetentionDaysInput(e.target.value)}
                        aria-label="Site retention days"
                        style={{ width: 76, flex: 'none' }}
                      />
                      <button
                        type="submit"
                        className="dv-btn dv-btn-primary dv-btn-sm"
                        data-testid="dv-site-retention-submit"
                        disabled={!siteRetentionDomain.trim()}
                      >
                        Set
                      </button>
                    </form>
                    <div className="dv-chip-list">
                      {Object.entries(config.siteRetentionDays ?? {}).length === 0 ? (
                        <span className="dv-muted-note">No per-site overrides</span>
                      ) : (
                        Object.entries(config.siteRetentionDays ?? {}).map(([domain, days]) => (
                          <span key={domain} className="dv-domain-chip">
                            <span>
                              {domain} ({days} {days === 1 ? 'day' : 'days'})
                            </span>
                            <button
                              type="button"
                              className="dv-chip-remove"
                              aria-label={`Remove retention override for ${domain}`}
                              onClick={() => void handleRemoveSiteRetention(domain)}
                            >
                              <CloseIcon size={12} />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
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
                          Delete all {stats.totalSnapshots} saved drafts?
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
