import { vaultDb } from '@/core/db';
import { getCanonicalUrl } from '@/core/fingerprint';
import type { BackgroundRequest, BackgroundResponse, ContentRequest } from '@/core/messages';
import { isSensitiveUrl, isSensitiveValue } from '@/core/sensitiveGuard';
import { isValidProfileValue } from '@/core/semanticClassifier';
import {
  addBlockedDomain,
  disablePassphraseLock,
  enablePassphraseLock,
  getActiveVaultKey,
  getKeyMetadata,
  getVaultConfig,
  getVaultLockState,
  lockVault,
  removeBlockedDomain,
  shouldCaptureHost,
  toggleSitePaused,
  unlockVault,
  updateVaultConfig,
} from '@/core/storage';

const CONTEXT_MENU_ID = 'formundo-recover-draft';
const RETENTION_ALARM = 'formundo-retention-gc';

async function updateBadgeForTab(tabId: number, rawUrl?: string): Promise<void> {
  if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://') && !rawUrl.startsWith('file://'))) {
    await browser.action.setBadgeText({ tabId, text: '' });
    return;
  }

  try {
    const { canonicalUrl } = getCanonicalUrl(rawUrl);
    const count = await vaultDb.getSnapshotCountForUrl(canonicalUrl);
    await browser.action.setBadgeBackgroundColor({ tabId, color: '#225BFF' });
    await browser.action.setBadgeTextColor?.({ tabId, color: '#FFFFFF' });
    await browser.action.setBadgeText({
      tabId,
      text: count > 0 ? String(Math.min(count, 99)) : '',
    });
  } catch {
    // Tab may have closed before badge update completed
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
  senderTabId?: number
): Promise<BackgroundResponse> {
  try {
    switch (request.type) {
      case 'SAVE_SNAPSHOT': {
        const config = await getVaultConfig();
        const hostname = new URL(request.payload.fullUrl).hostname;
        if (!shouldCaptureHost(hostname, config) || isSensitiveUrl(request.payload.fullUrl)) {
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
        });

        const countForUrl = await vaultDb.getSnapshotCountForUrl(
          request.payload.fingerprint.canonicalUrl
        );

        if (typeof senderTabId === 'number') {
          await updateBadgeForTab(senderTabId, request.payload.fullUrl);
        }

        return { ok: true, saved: true, countForUrl };
      }

      case 'GET_PAGE_DRAFTS': {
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
        const stats = await vaultDb.getVaultStats();
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, sessions: [], stats };
        }
        const sessions = await vaultDb.listSessions(key);
        return { ok: true, locked: false, sessions, stats };
      }

      case 'SEARCH_SNAPSHOTS': {
        const key = await getActiveVaultKey();
        if (!key) {
          return { ok: true, locked: true, snapshots: [] };
        }
        const snapshots = await vaultDb.searchSnapshots(request.query, key);
        return { ok: true, locked: false, snapshots };
      }

      case 'DELETE_SNAPSHOT': {
        await vaultDb.deleteSnapshot(request.id);
        return { ok: true };
      }

      case 'DELETE_URL': {
        const deleted = await vaultDb.deleteByUrl(request.canonicalUrl);
        return { ok: true, deleted };
      }

      case 'CLEAR_ALL': {
        await vaultDb.clearAll();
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
        return { ok: true, config };
      }

      case 'TOGGLE_SITE_PAUSE': {
        const { paused, config } = await toggleSitePaused(request.hostname);
        return { ok: true, paused, config };
      }

      case 'ADD_BLOCKED_DOMAIN': {
        const config = await addBlockedDomain(request.domain);
        return { ok: true, config };
      }

      case 'REMOVE_BLOCKED_DOMAIN': {
        const config = await removeBlockedDomain(request.domain);
        return { ok: true, config };
      }

      case 'ENABLE_LOCK': {
        await enablePassphraseLock(request.passphrase, vaultDb);
        const lockState = await getVaultLockState();
        return { ok: true, lockState };
      }

      case 'UNLOCK_VAULT': {
        const unlocked = await unlockVault(request.passphrase);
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
        const [records, profileRecords, keyMeta, config] = await Promise.all([
          vaultDb.getRawRecords(),
          vaultDb.getRawProfileRecords(),
          getKeyMetadata(),
          getVaultConfig(),
        ]);
        const backup = {
          app: 'FormUndo',
          formatVersion: 2,
          exportedAt: new Date().toISOString(),
          encryptionMode: keyMeta?.mode ?? 'auto',
          salt: keyMeta?.mode === 'passphrase' ? keyMeta.salt : undefined,
          iterations: keyMeta?.mode === 'passphrase' ? keyMeta.iterations : undefined,
          recordCount: records.length,
          profileFieldCount: profileRecords.length,
          config: {
            retentionDays: config.retentionDays,
            exclusions: config.exclusions,
          },
          records,
          profileRecords,
        };
        return { ok: true, backupJson: JSON.stringify(backup, null, 2) };
      }

      case 'REFRESH_BADGE': {
        if (typeof senderTabId === 'number') {
          await updateBadgeForTab(senderTabId, request.canonicalUrl);
        }
        return { ok: true };
      }

      case 'LEARN_PROFILE_FIELDS': {
        const config = await getVaultConfig();
        if (!config.enabled || !config.autoLearnProfile) {
          return { ok: true, learned: 0 };
        }
        const hostname = new URL(request.fullUrl).hostname;
        if (!shouldCaptureHost(hostname, config) || isSensitiveUrl(request.fullUrl)) {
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
        const fields = await vaultDb.getAllProfileFields(key);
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
          key
        );
        return { ok: true, field };
      }

      case 'DELETE_PROFILE_FIELD': {
        await vaultDb.deleteProfileField(request.fieldKey);
        return { ok: true };
      }

      case 'CLEAR_PROFILE': {
        await vaultDb.clearProfile();
        return { ok: true };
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
  browser.runtime.onInstalled.addListener(async () => {
    try {
      await browser.contextMenus.removeAll();
      browser.contextMenus.create({
        id: CONTEXT_MENU_ID,
        title: 'Restore lost form with FormUndo',
        contexts: ['editable', 'page'],
      });
    } catch {
      // Ignore context menu race on rapid reloads
    }

    await browser.alarms.create(RETENTION_ALARM, {
      delayInMinutes: 1,
      periodInMinutes: 360,
    });
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== RETENTION_ALARM) return;
    const config = await getVaultConfig();
    await vaultDb.pruneRetention({
      retentionDays: config.retentionDays,
      maxTotalSnapshots: config.maxTotalSnapshots,
    });
  });

  browser.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== CONTEXT_MENU_ID || typeof tab?.id !== 'number') return;
    await openOverlayOnTab(tab.id, 'Opened FormUndo recovery drawer');
  });

  browser.commands.onCommand.addListener(async (command) => {
    if (command !== 'open-time-machine') return;
    const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (typeof activeTab?.id === 'number') {
      await openOverlayOnTab(activeTab.id);
    }
  });

  browser.tabs.onActivated.addListener(async ({ tabId }) => {
    try {
      const tab = await browser.tabs.get(tabId);
      await updateBadgeForTab(tabId, tab.url);
    } catch {
      // Ignore closed tabs
    }
  });

  browser.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' || changeInfo.url) {
      await updateBadgeForTab(tabId, changeInfo.url ?? tab.url);
    }
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    void (async () => {
      const response = await handleMessage(message as BackgroundRequest, sender.tab?.id);
      sendResponse(response);
    })();
    return true;
  });
});
