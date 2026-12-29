import { VaultBackupError, parseVaultBackupJson } from '@/core/backup';
import {
  clearCloudDomainTombstone,
  completeCloudOneClickSetup,
  completeCloudPassphraseSetup,
  connectCloudAccount,
  disconnectCloudSync,
  getCloudSyncStatus,
  markCloudDirty,
  recordCloudTombstone,
  regenerateCloudRecoveryKey,
  setCloudAutoSync,
  syncCloudNow,
  syncIfDirty,
} from '@/core/cloudSyncManager';
import { vaultDb } from '@/core/db';
import {
  DEFAULT_ENTITLEMENT,
  canCreateAdditionalProfile,
  canUseCloudSync,
} from '@/core/entitlements';
import { getCanonicalUrl } from '@/core/fingerprint';
import type { BackgroundRequest, BackgroundResponse, ContentRequest } from '@/core/messages';
import { isSensitiveUrl, isSensitiveValue } from '@/core/sensitiveGuard';
import { isValidProfileValue } from '@/core/semanticClassifier';
import { runSmartCaptureUpgradeCleanup } from '@/core/vaultCleanup';
import {
  addAllowedDomain,
  addBlockedDomain,
  applyImportedKeyMetadata,
  disablePassphraseLock,
  enablePassphraseLock,
  getActiveVaultKey,
  getKeyMetadata,
  getVaultConfig,
  getVaultLockState,
  hasDataConsent,
  lockVault,
  removeAllowedDomain,
  removeBlockedDomain,
  normalizeDomain,
  shouldCaptureHost,
  toggleSitePaused,
  unlockVault,
  updateVaultConfig,
} from '@/core/storage';

const CONTEXT_MENU_ID = 'formundo-recover-draft';
const CONTEXT_MENU_SAVE_PROFILE_ID = 'formundo-save-field-profile';
const RETENTION_ALARM = 'formundo-retention-gc';
const CLOUD_SYNC_ALARM = 'formundo-cloud-sync';
const CLOUD_SYNC_DEBOUNCE_ALARM = 'formundo-cloud-sync-debounce';

let lastAutoPruneAt = 0;
const AUTO_PRUNE_THROTTLE_MS = 60_000;

async function runUpgradeCleanupIfUnlocked(): Promise<void> {
  try {
    const key = await getActiveVaultKey();
    if (!key) return;
    const result = await runSmartCaptureUpgradeCleanup(vaultDb, key);
    if (
      !result.skipped &&
      (result.removedDrafts > 0 || result.removedProfileEntries > 0)
    ) {
      await recordCloudTombstone((t) => {
        for (const [k, ts] of Object.entries(result.tombstones.snapshots)) {
          t.snapshots[k] = Math.max(t.snapshots[k] ?? 0, ts);
        }
        for (const [k, ts] of Object.entries(result.tombstones.profileEntries)) {
          t.profileEntries[k] = Math.max(t.profileEntries[k] ?? 0, ts);
        }
      });
      await scheduleCloudAutoSync();
    }
  } catch {
    // Ignore locked/uninitialized vault during startup
  }
}

async function pruneExpiredDrafts(force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastAutoPruneAt < AUTO_PRUNE_THROTTLE_MS) {
    return 0;
  }
  lastAutoPruneAt = now;
  const config = await getVaultConfig();
  await vaultDb.pruneExpiredPendingReviews(now).catch(() => 0);
  return vaultDb.pruneRetention(
    {
      retentionDays: config.retentionDays,
      siteRetentionDays: config.siteRetentionDays,
      maxTotalSnapshots: config.maxTotalSnapshots,
      maxDraftStorageBytes: config.maxDraftStorageBytes,
    },
    now
  );
}

const CLOUD_MUTATING_TYPES = new Set<BackgroundRequest['type']>([
  'SAVE_SNAPSHOT',
  'DELETE_SNAPSHOT',
  'DELETE_URL',
  'CLEAR_ALL',
  'UPDATE_CONFIG',
  'TOGGLE_SITE_PAUSE',
  'ADD_BLOCKED_DOMAIN',
  'REMOVE_BLOCKED_DOMAIN',
  'ADD_ALLOWED_DOMAIN',
  'REMOVE_ALLOWED_DOMAIN',
  'SAVE_PROFILE_FIELD',
  'DELETE_PROFILE_FIELD',
  'CLEAR_PROFILE',
  'CREATE_PROFILE',
  'RENAME_PROFILE',
  'DELETE_PROFILE',
  'MERGE_PROFILES',
  'DELETE_EVERYTHING',
  'SET_ACTIVE_PROFILE',
  'ACCEPT_PENDING_REVIEW',
]);

function safeHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return '';
  }
}

async function refreshActiveTabBadge(): Promise<void> {
  try {
    const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (typeof activeTab?.id === 'number') {
      await updateBadgeForTab(activeTab.id, activeTab.url);
    }
  } catch {
    // Ignore when no active window or non-injectable tab
  }
}

async function scheduleCloudAutoSync(): Promise<void> {
  try {
    const shouldSchedule = await markCloudDirty();
    if (!shouldSchedule) return;
    await browser.alarms.create(CLOUD_SYNC_DEBOUNCE_ALARM, {
      delayInMinutes: 1,
    });
  } catch {
    // Never block local capture on background alarm scheduling
  }
}

async function updateBadgeForTab(tabId: number, rawUrl?: string): Promise<void> {
  try {
    if (
      !rawUrl ||
      (!rawUrl.startsWith('http://') &&
        !rawUrl.startsWith('https://') &&
        !rawUrl.startsWith('file://'))
    ) {
      await browser.action.setBadgeText({ tabId, text: '' });
      return;
    }

    const { canonicalUrl } = getCanonicalUrl(rawUrl);
    const [count, rawPending] = await Promise.all([
      vaultDb.getSnapshotCountForUrl(canonicalUrl),
      vaultDb.getRawPendingReviews(),
    ]);
    const pendingCount = rawPending.filter((rec) => rec.status === 'pending').length;
    await browser.action.setBadgeBackgroundColor({ tabId, color: '#F95C4B' });
    await browser.action.setBadgeTextColor?.({ tabId, color: '#FFFFFF' });
    const badgeText =
      count > 0
        ? String(Math.min(count, 99))
        : pendingCount > 0
          ? String(Math.min(pendingCount, 99))
          : '';
    await browser.action.setBadgeText({
      tabId,
      text: badgeText,
    });
  } catch {
    // Tab may have closed, navigated, or been discarded before badge update completed
  }
}

async function openOverlayOnTab(tabId: number, toast?: string): Promise<void> {
  try {
    const msg: ContentRequest = { type: 'OPEN_OVERLAY', toast };
    await browser.tabs.sendMessage(tabId, msg);
  } catch {
    // Non-injectable page (chrome://, extensions gallery, etc.)
  }
}

async function handleMessage(
  request: BackgroundRequest,
  senderTabId?: number,
  isTopFrame = true
): Promise<BackgroundResponse> {
  try {
    switch (request.type) {
      case 'SAVE_SNAPSHOT': {
        const config = await getVaultConfig();
        const hostname = safeHostname(request.payload.fullUrl);
        if (!hostname || !shouldCaptureHost(hostname, config) || isSensitiveUrl(request.payload.fullUrl)) {
          return { ok: true, saved: false, countForUrl: 0 };
        }

        const key = await getActiveVaultKey();
        if (!key) {
          const countForUrl = await vaultDb.getSnapshotCountForUrl(
            request.payload.fingerprint.canonicalUrl
          );
          return { ok: true, saved: false, countForUrl, locked: true };
        }

        await vaultDb.saveSnapshot(request.payload, key, {
          maxSnapshotsPerField: config.maxSnapshotsPerField,
          maxSnapshotChars: config.maxSnapshotChars,
        });
        await pruneExpiredDrafts(false);

        const countForUrl = await vaultDb.getSnapshotCountForUrl(
          request.payload.fingerprint.canonicalUrl
        );

        if (typeof senderTabId === 'number' && isTopFrame) {
          await updateBadgeForTab(senderTabId, request.payload.fullUrl);
        }

        return { ok: true, saved: true, countForUrl };
      }

      case 'GET_PAGE_DRAFTS': {
        await pruneExpiredDrafts(false);
        const countForUrl = await vaultDb.getSnapshotCountForUrl(request.canonicalUrl);
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, form: null, history: [], countForUrl };
        }
        const [form, history] = await Promise.all([
          vaultDb.getFormSnapshot(request.canonicalUrl, key),
          vaultDb.getSnapshotsByUrl(request.canonicalUrl, key),
        ]);
        return { ok: true, locked: false, form, history, countForUrl };
      }

      case 'GET_FIELD_HISTORY': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, history: [] };
        }
        const history = await vaultDb.getFieldHistory(
          request.canonicalUrl,
          request.fieldKey,
          key
        );
        return { ok: true, locked: false, history };
      }

      case 'LIST_SESSIONS': {
        await pruneExpiredDrafts(false);
        const stats = await vaultDb.getVaultStats();
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, sessions: [], stats };
        }
        const sessions = await vaultDb.listSessions(key);
        return { ok: true, locked: false, sessions, stats };
      }

      case 'SEARCH_SNAPSHOTS': {
        await pruneExpiredDrafts(false);
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, snapshots: [] };
        }
        const snapshots = await vaultDb.searchSnapshots(request.query, key);
        return { ok: true, locked: false, snapshots };
      }

      case 'DELETE_SNAPSHOT': {
        const rawRecords = await vaultDb.getRawRecords();
        const target = rawRecords.find((r) => r.id === request.id);
        await vaultDb.deleteSnapshot(request.id);
        if (target) {
          await recordCloudTombstone((t, now) => {
            t.snapshots[`${target.canonicalUrl}::${target.fieldKey}::${target.contentHash}`] = now;
          });
        }
        await refreshActiveTabBadge();
        return { ok: true };
      }

      case 'DELETE_URL': {
        const deleted = await vaultDb.deleteByUrl(request.canonicalUrl);
        await recordCloudTombstone((t, now) => {
          t.urls[request.canonicalUrl] = now;
        });
        await refreshActiveTabBadge();
        return { ok: true, deleted };
      }

      case 'CLEAR_ALL': {
        await vaultDb.clearAll();
        await recordCloudTombstone((t, now) => {
          t.clearedSnapshotsAt = now;
        });
        await refreshActiveTabBadge();
        return { ok: true };
      }

      case 'GET_CONFIG': {
        const [config, lockState, stats] = await Promise.all([
          getVaultConfig(),
          getVaultLockState(),
          vaultDb.getVaultStats(),
        ]);
        return { ok: true, config, lockState, stats };
      }

      case 'UPDATE_CONFIG': {
        const config = await updateVaultConfig(request.patch);
        if (
          request.patch.retentionDays !== undefined ||
          request.patch.siteRetentionDays !== undefined ||
          request.patch.maxTotalSnapshots !== undefined ||
          request.patch.maxDraftStorageBytes !== undefined
        ) {
          await pruneExpiredDrafts(true);
        }
        return { ok: true, config };
      }

      case 'TOGGLE_SITE_PAUSE': {
        const { paused, config } = await toggleSitePaused(request.hostname);
        const cleanHost = normalizeDomain(request.hostname);
        if (cleanHost) {
          if (paused) {
            await clearCloudDomainTombstone('pausedDomains', cleanHost);
          } else {
            await recordCloudTombstone((t, now) => {
              t.pausedDomains[cleanHost] = now;
            });
          }
        }
        return { ok: true, paused, config };
      }

      case 'ADD_BLOCKED_DOMAIN': {
        const config = await addBlockedDomain(request.domain);
        await clearCloudDomainTombstone('blockedDomains', request.domain);
        return { ok: true, config };
      }

      case 'REMOVE_BLOCKED_DOMAIN': {
        const config = await removeBlockedDomain(request.domain);
        const cleanHost = normalizeDomain(request.domain);
        if (cleanHost) {
          await recordCloudTombstone((t, now) => {
            t.blockedDomains[cleanHost] = now;
          });
        }
        return { ok: true, config };
      }

      case 'ADD_ALLOWED_DOMAIN': {
        const config = await addAllowedDomain(request.domain);
        await clearCloudDomainTombstone('allowedDomains', request.domain);
        return { ok: true, config };
      }

      case 'REMOVE_ALLOWED_DOMAIN': {
        const config = await removeAllowedDomain(request.domain);
        const cleanHost = normalizeDomain(request.domain);
        if (cleanHost) {
          await recordCloudTombstone((t, now) => {
            if (!t.allowedDomains) t.allowedDomains = {};
            t.allowedDomains[cleanHost] = now;
          });
        }
        return { ok: true, config };
      }

      case 'ENABLE_LOCK': {
        await enablePassphraseLock(request.passphrase, vaultDb);
        const lockState = await getVaultLockState();
        return { ok: true, lockState };
      }

      case 'UNLOCK_VAULT': {
        const unlocked = await unlockVault(request.passphrase);
        if (unlocked) {
          void runUpgradeCleanupIfUnlocked();
        }
        const lockState = await getVaultLockState();
        return { ok: true, unlocked, lockState };
      }

      case 'LOCK_VAULT': {
        await lockVault();
        const lockState = await getVaultLockState();
        return { ok: true, lockState };
      }

      case 'DISABLE_LOCK': {
        const disabled = await disablePassphraseLock(request.passphrase, vaultDb);
        const lockState = await getVaultLockState();
        return { ok: true, disabled, lockState };
      }

      case 'EXPORT_BACKUP': {
        const [
          records,
          profiles,
          profileEntries,
          pendingReviews,
          profileRecords,
          keyMeta,
          config,
        ] = await Promise.all([
          vaultDb.getRawRecords(),
          vaultDb.listProfiles(),
          vaultDb.getRawProfileEntryRecords(),
          vaultDb.getRawPendingReviews(),
          vaultDb.getRawProfileRecords(),
          getKeyMetadata(),
          getVaultConfig(),
        ]);
        const backup = {
          app: 'FormUndo',
          formatVersion: 3,
          exportedAt: new Date().toISOString(),
          encryptionMode: keyMeta?.mode ?? 'auto',
          salt: keyMeta?.mode === 'passphrase' ? keyMeta.salt : undefined,
          iterations: keyMeta?.mode === 'passphrase' ? keyMeta.iterations : undefined,
          verifier: keyMeta?.mode === 'passphrase' ? keyMeta.verifier : undefined,
          recordCount: records.length,
          profileCount: profiles.length,
          profileEntryCount: profileEntries.length,
          pendingReviewCount: pendingReviews.length,
          config: {
            retentionDays: config.retentionDays,
            siteRetentionDays: config.siteRetentionDays,
            exclusions: config.exclusions,
          },
          records,
          profiles,
          profileEntries,
          pendingReviews,
          profileRecords,
        };
        return { ok: true, backupJson: JSON.stringify(backup, null, 2) };
      }

      case 'IMPORT_BACKUP': {
        let payload;
        try {
          payload = parseVaultBackupJson(request.backupJson);
        } catch (err) {
          const message =
            err instanceof VaultBackupError
              ? err.message
              : err instanceof Error
                ? err.message
                : 'Invalid backup';
          return { ok: false, error: message };
        }

        const counts = await vaultDb.importBackupPayload(payload);

        if (payload.config) {
          const patch: Parameters<typeof updateVaultConfig>[0] = {};
          if (typeof payload.config.retentionDays === 'number') {
            patch.retentionDays = payload.config.retentionDays;
          }
          if (payload.config.siteRetentionDays) {
            patch.siteRetentionDays = payload.config.siteRetentionDays;
          }
          if (payload.config.exclusions) {
            patch.exclusions = payload.config.exclusions;
          }
          if (Object.keys(patch).length > 0) {
            await updateVaultConfig(patch);
          }
        }

        const lockState = await applyImportedKeyMetadata({
          encryptionMode: payload.encryptionMode,
          salt: payload.salt,
          iterations: payload.iterations,
          verifier: payload.verifier,
        });
        const config = await getVaultConfig();

        return {
          ok: true,
          imported: true,
          records: counts.records,
          profiles: counts.profiles,
          profileEntries: counts.profileEntries,
          pendingReviews: counts.pendingReviews,
          lockState,
          config,
        };
      }

      case 'REFRESH_BADGE': {
        if (typeof senderTabId === 'number') {
          await updateBadgeForTab(senderTabId, request.canonicalUrl);
        }
        return { ok: true };
      }

      case 'LEARN_PROFILE_FIELDS': {
        // Direct write kept for Options/import tooling. Capture script uses QUEUE_PENDING_REVIEW (Phase 2).
        const config = await getVaultConfig();
        if (!config.enabled || !config.autoLearnProfile) {
          return { ok: true, learned: 0 };
        }
        const hostname = safeHostname(request.fullUrl);
        if (!hostname || !shouldCaptureHost(hostname, config) || isSensitiveUrl(request.fullUrl)) {
          return { ok: true, learned: 0 };
        }

        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, learned: 0, locked: true };
        }

        const safeItems = request.items.filter(
          (item) =>
            !isSensitiveValue(item.value).blocked &&
            isValidProfileValue(item.fieldKey, item.value, item.isCustom)
        );
        const learned = await vaultDb.upsertProfileValues(safeItems, key);
        return { ok: true, learned };
      }

      case 'GET_PROFILE': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, fields: [] };
        }
        const fields = await vaultDb.getAllProfileFields(key, request.profileId);
        return { ok: true, locked: false, fields };
      }

      case 'SAVE_PROFILE_FIELD': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: false, error: 'Vault is locked' };
        }
        const field = await vaultDb.saveProfileField(
          request.fieldKey,
          request.category,
          request.isCustom,
          request.payload,
          key,
          request.profileId
        );
        return { ok: true, field };
      }

      case 'DELETE_PROFILE_FIELD': {
        const pid = request.profileId ?? (await vaultDb.getActiveProfileId());
        await vaultDb.deleteProfileField(request.fieldKey, pid);
        await recordCloudTombstone((t, now) => {
          t.profileEntries[`${pid}::${request.fieldKey}`] = now;
        });
        return { ok: true };
      }

      case 'CLEAR_PROFILE': {
        const pid = request.profileId ?? (await vaultDb.getActiveProfileId());
        const existingEntries = (await vaultDb.getRawProfileEntryRecords()).filter(
          (e) => e.profileId === pid
        );
        await vaultDb.clearProfile(pid);
        await recordCloudTombstone((t, now) => {
          for (const entry of existingEntries) {
            t.profileEntries[`${pid}::${entry.fieldKey}`] = now;
          }
        });
        return { ok: true };
      }

      case 'LIST_PROFILES': {
        const profiles = await vaultDb.listProfiles();
        const activeProfileId = profiles.length > 0 ? await vaultDb.getActiveProfileId() : null;
        return { ok: true, profiles, activeProfileId };
      }

      case 'CREATE_PROFILE': {
        const existingProfiles = await vaultDb.listProfiles();
        if (!canCreateAdditionalProfile(DEFAULT_ENTITLEMENT, existingProfiles.length)) {
          return {
            ok: false,
            error: 'Multiple profiles require FormUndo Pro. Your primary profile remains free.',
          };
        }
        const profile = await vaultDb.createProfile(request.name);
        return { ok: true, profile };
      }

      case 'RENAME_PROFILE': {
        const profile = await vaultDb.renameProfile(request.profileId, request.name);
        return { ok: true, profile };
      }

      case 'DELETE_PROFILE': {
        await vaultDb.deleteProfile(request.profileId);
        await recordCloudTombstone((t, now) => {
          t.profiles[request.profileId] = now;
        });
        return { ok: true };
      }

      case 'MERGE_PROFILES': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: false, error: 'Vault is locked' };
        }
        const { mergedFields } = await vaultDb.mergeProfiles(
          request.sourceProfileId,
          request.targetProfileId,
          key
        );
        await recordCloudTombstone((t, now) => {
          t.profiles[request.sourceProfileId] = now;
        });
        return { ok: true, mergedFields };
      }

      case 'DELETE_EVERYTHING': {
        await vaultDb.deleteEverything();
        await recordCloudTombstone((t, now) => {
          t.clearedAllAt = now;
          t.clearedSnapshotsAt = now;
        });
        await refreshActiveTabBadge();
        return { ok: true };
      }

      case 'SET_ACTIVE_PROFILE': {
        const profile = await vaultDb.setActiveProfile(request.profileId);
        return { ok: true, profile, activeProfileId: profile.id };
      }

      case 'GET_ACTIVE_PROFILE': {
        const profiles = await vaultDb.listProfiles();
        if (profiles.length === 0) {
          return { ok: true, activeProfileId: null, profile: null };
        }
        const activeProfileId = await vaultDb.getActiveProfileId();
        const profile = profiles.find((p) => p.id === activeProfileId) ?? null;
        return { ok: true, activeProfileId, profile };
      }

      case 'QUEUE_PENDING_REVIEW': {
        const config = await getVaultConfig();
        if (!config.enabled || !config.autoLearnProfile || !hasDataConsent(config)) {
          return { ok: true, queued: 0 };
        }
        const hostname = safeHostname(request.fullUrl);
        if (!hostname || !shouldCaptureHost(hostname, config) || isSensitiveUrl(request.fullUrl)) {
          return { ok: true, queued: 0 };
        }
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, queued: 0, locked: true };
        }
        const safeItems = request.items.filter(
          (item) =>
            !isSensitiveValue(item.value).blocked &&
            isValidProfileValue(item.fieldKey, item.value, item.isCustom)
        );
        if (safeItems.length === 0) {
          return { ok: true, queued: 0 };
        }
        // Phase 4: match/create a person profile from identity fields before queueing.
        const { profile } = await vaultDb.resolveProfileForLearnItems(safeItems, {
          setActive: true,
        });
        const stamped = safeItems.map((item) => ({
          ...item,
          suggestedProfileId: item.suggestedProfileId ?? profile.id,
        }));
        const queued = await vaultDb.queuePendingReviews(
          stamped,
          key,
          request.fullUrl,
          profile.id
        );
        if (typeof senderTabId === 'number' && isTopFrame) {
          await updateBadgeForTab(senderTabId, request.fullUrl);
        }
        return { ok: true, queued };
      }

      case 'GET_PENDING_REVIEWS': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, pending: [] };
        }
        const pending = await vaultDb.getPendingReviews(key, 'pending');
        return { ok: true, locked: false, pending };
      }

      case 'ACCEPT_PENDING_REVIEW': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: false, error: 'Vault is locked' };
        }
        const accepted = await vaultDb.acceptPendingReviews(
          request.ids,
          key,
          request.profileId
        );
        await refreshActiveTabBadge();
        return { ok: true, accepted };
      }

      case 'DISMISS_PENDING_REVIEW': {
        const dismissed = await vaultDb.dismissPendingReviews(request.ids);
        await refreshActiveTabBadge();
        return { ok: true, dismissed };
      }

      case 'GET_MIGRATION_STATUS': {
        const migration = await vaultDb.getMigrationState();
        return { ok: true, migration };
      }

      case 'GET_CLEANUP_REPORT': {
        await runUpgradeCleanupIfUnlocked();
        const cleanupReport = await vaultDb.getCleanupReport();
        return { ok: true, cleanupReport };
      }

      case 'DISMISS_CLEANUP_REVIEW_ITEM': {
        const cleanupReport = await vaultDb.dismissCleanupReviewItem(
          request.profileId,
          request.fieldKey
        );
        return { ok: true, cleanupReport };
      }

      case 'DISMISS_ALL_CLEANUP_REVIEW': {
        const cleanupReport = await vaultDb.dismissAllCleanupReview();
        return { ok: true, cleanupReport };
      }

      case 'CLOUD_GET_STATUS': {
        const cloudStatus = await getCloudSyncStatus();
        return { ok: true, cloudStatus };
      }

      case 'CLOUD_CONNECT': {
        if (!canUseCloudSync(DEFAULT_ENTITLEMENT)) {
          return {
            ok: false,
            error: 'Personal Cloud Sync requires FormUndo Pro. Local encrypted backups remain free.',
          };
        }
        const {
          status: cloudStatus,
          remoteFound,
          syncResult,
        } = await connectCloudAccount(request.connection, vaultDb);
        return { ok: true, cloudStatus, remoteFound, ...(syncResult ? { syncResult } : {}) };
      }

      case 'CLOUD_COMPLETE_1CLICK': {
        const { status: cloudStatus, result: syncResult } =
          await completeCloudOneClickSetup(vaultDb);
        return { ok: true, cloudStatus, syncResult };
      }

      case 'CLOUD_COMPLETE_SETUP': {
        const { status: cloudStatus, result: syncResult } = await completeCloudPassphraseSetup(
          vaultDb,
          request.passphrase
        );
        return { ok: true, cloudStatus, syncResult };
      }

      case 'CLOUD_SYNC_NOW': {
        const syncResult = await syncCloudNow(vaultDb);
        const cloudStatus = await getCloudSyncStatus();
        return { ok: true, cloudStatus, syncResult };
      }

      case 'CLOUD_SET_AUTO_SYNC': {
        const cloudStatus = await setCloudAutoSync(request.enabled);
        return { ok: true, cloudStatus };
      }

      case 'CLOUD_REGENERATE_RECOVERY_KEY': {
        const { status: cloudStatus, recoveryKey } = await regenerateCloudRecoveryKey(vaultDb);
        return { ok: true, cloudStatus, recoveryKey };
      }

      case 'CLOUD_DISCONNECT': {
        const cloudStatus = await disconnectCloudSync();
        return { ok: true, cloudStatus };
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected vault error',
    };
  }
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    void (async () => {
      try {
        await browser.contextMenus.removeAll();
        const createMenu = (props: Parameters<typeof browser.contextMenus.create>[0]) =>
          new Promise<void>((resolve) => {
            try {
              browser.contextMenus.create(props, () => {
                const rt = (
                  globalThis as unknown as { chrome?: { runtime?: { lastError?: unknown } } }
                ).chrome?.runtime;
                void rt?.lastError;
                resolve();
              });
            } catch {
              resolve();
            }
          });
        await createMenu({
          id: CONTEXT_MENU_ID,
          title: 'Restore lost form with FormUndo',
          contexts: ['editable', 'page'],
        });
        await createMenu({
          id: CONTEXT_MENU_SAVE_PROFILE_ID,
          title: 'Save this to my profile',
          contexts: ['editable'],
        });
      } catch {
        // Ignore context menu race on rapid reloads
      }

      try {
        await runUpgradeCleanupIfUnlocked();
      } catch {
        // Ignore locked vault on install
      }

      try {
        await browser.alarms.create(RETENTION_ALARM, {
          delayInMinutes: 1,
          periodInMinutes: 60,
        });
        await browser.alarms.create(CLOUD_SYNC_ALARM, {
          delayInMinutes: 5,
          periodInMinutes: 15,
        });
      } catch {
        // Ignore alarm scheduling errors on browser shutdown
      }
    })();
  });

  browser.runtime.onStartup?.addListener(() => {
    void runUpgradeCleanupIfUnlocked();
    void pruneExpiredDrafts(true).catch(() => undefined);
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    void (async () => {
      try {
        if (alarm.name === RETENTION_ALARM) {
          await pruneExpiredDrafts(true);
          return;
        }
        if (alarm.name === CLOUD_SYNC_ALARM || alarm.name === CLOUD_SYNC_DEBOUNCE_ALARM) {
          await syncIfDirty(vaultDb);
        }
      } catch {
        // Never surface transient alarm/network errors as uncaught extension errors
      }
    })();
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (typeof tab?.id !== 'number') return;
    if (info.menuItemId === CONTEXT_MENU_ID) {
      void openOverlayOnTab(tab.id, 'Opened FormUndo recovery drawer').catch(() => undefined);
      return;
    }
    if (info.menuItemId === CONTEXT_MENU_SAVE_PROFILE_ID) {
      const sendOpts = typeof info.frameId === 'number' ? { frameId: info.frameId } : undefined;
      void browser.tabs
        .sendMessage(tab.id, { type: 'SAVE_FOCUSED_FIELD_TO_PROFILE' } satisfies ContentRequest, sendOpts)
        .catch(() => undefined);
    }
  });

  browser.commands.onCommand.addListener((command) => {
    if (command !== 'open-time-machine') return;
    void (async () => {
      try {
        const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (typeof activeTab?.id === 'number') {
          await openOverlayOnTab(activeTab.id);
        }
      } catch {
        // Ignore restricted/closed tab
      }
    })();
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    void (async () => {
      try {
        const req = message as BackgroundRequest;
        const isTopFrame = sender.frameId === undefined || sender.frameId === 0;
        const response = await handleMessage(req, sender.tab?.id, isTopFrame);
        if (response.ok && CLOUD_MUTATING_TYPES.has(req.type)) {
          void scheduleCloudAutoSync();
        }
        sendResponse(response);
      } catch (err) {
        try {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Unexpected vault error',
          });
        } catch {
          // Sender channel already closed
        }
      }
    })();
    return true;
  });
});
