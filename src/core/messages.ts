import type {
  CloudConnection,
  CloudSyncPublicStatus,
  CloudSyncResult,
} from './cloudSyncTypes';
import type { RestoreFieldResult, RestoreFormResult } from './restoreEngine';
import type { SmartCaptureCleanupReport } from './vaultCleanup';
import type {
  DraftSession,
  FieldSnapshot,
  FormSnapshot,
  LearnProfileItem,
  PendingReviewEntry,
  ProfileCategory,
  ProfileFieldEntry,
  ProfileFieldPayload,
  ProfileRecord,
  SaveSnapshotInput,
  SchemaMigrationState,
  VaultConfig,
  VaultLockState,
  VaultStats,
} from './types';

export type BackgroundRequest =
  | { type: 'SAVE_SNAPSHOT'; payload: SaveSnapshotInput }
  | { type: 'GET_PAGE_DRAFTS'; canonicalUrl: string }
  | { type: 'GET_FIELD_HISTORY'; canonicalUrl: string; fieldKey: string }
  | { type: 'LIST_SESSIONS' }
  | { type: 'SEARCH_SNAPSHOTS'; query: string }
  | { type: 'DELETE_SNAPSHOT'; id: string }
  | { type: 'DELETE_URL'; canonicalUrl: string }
  | { type: 'CLEAR_ALL' }
  | { type: 'GET_CONFIG' }
  | { type: 'UPDATE_CONFIG'; patch: Partial<VaultConfig> }
  | { type: 'TOGGLE_SITE_PAUSE'; hostname: string }
  | { type: 'ADD_BLOCKED_DOMAIN'; domain: string }
  | { type: 'REMOVE_BLOCKED_DOMAIN'; domain: string }
  | { type: 'ADD_ALLOWED_DOMAIN'; domain: string }
  | { type: 'REMOVE_ALLOWED_DOMAIN'; domain: string }
  | { type: 'ENABLE_LOCK'; passphrase: string }
  | { type: 'UNLOCK_VAULT'; passphrase: string }
  | { type: 'LOCK_VAULT' }
  | { type: 'DISABLE_LOCK'; passphrase: string }
  | { type: 'EXPORT_BACKUP' }
  | { type: 'IMPORT_BACKUP'; backupJson: string }
  | { type: 'REFRESH_BADGE'; canonicalUrl: string }
  // Profile learning (Phase 1 keeps silent write for compat; Phase 2 switches to pending)
  | { type: 'LEARN_PROFILE_FIELDS'; fullUrl: string; items: LearnProfileItem[] }
  | { type: 'GET_PROFILE'; profileId?: string }
  | {
      type: 'SAVE_PROFILE_FIELD';
      fieldKey: string;
      category: ProfileCategory;
      isCustom: boolean;
      payload: ProfileFieldPayload;
      profileId?: string;
    }
  | { type: 'DELETE_PROFILE_FIELD'; fieldKey: string; profileId?: string }
  | { type: 'CLEAR_PROFILE'; profileId?: string }
  // Multi-profile (Phase 1 storage + API; Phase 4 UX)
  | { type: 'LIST_PROFILES' }
  | { type: 'CREATE_PROFILE'; name: string }
  | { type: 'RENAME_PROFILE'; profileId: string; name: string }
  | { type: 'DELETE_PROFILE'; profileId: string }
  | { type: 'MERGE_PROFILES'; sourceProfileId: string; targetProfileId: string }
  | { type: 'DELETE_EVERYTHING' }
  | { type: 'SET_ACTIVE_PROFILE'; profileId: string }
  | { type: 'GET_ACTIVE_PROFILE' }
  // Pending review queue (Phase 1 storage + API; Phase 2/5 UX)
  | { type: 'QUEUE_PENDING_REVIEW'; fullUrl: string; items: LearnProfileItem[] }
  | { type: 'GET_PENDING_REVIEWS' }
  | { type: 'ACCEPT_PENDING_REVIEW'; ids: string[]; profileId?: string }
  | { type: 'DISMISS_PENDING_REVIEW'; ids: string[] }
  | { type: 'GET_MIGRATION_STATUS' }
  | { type: 'GET_CLEANUP_REPORT' }
  | { type: 'DISMISS_CLEANUP_REVIEW_ITEM'; profileId: string; fieldKey: string }
  | { type: 'DISMISS_ALL_CLEANUP_REVIEW' }
  // End-to-end encrypted personal Cloud Sync (Google Drive / Dropbox / WebDAV)
  | { type: 'CLOUD_GET_STATUS' }
  | { type: 'CLOUD_CONNECT'; connection: CloudConnection }
  | { type: 'CLOUD_COMPLETE_1CLICK' }
  | { type: 'CLOUD_COMPLETE_SETUP'; passphrase: string }
  | { type: 'CLOUD_SYNC_NOW' }
  | { type: 'CLOUD_SET_AUTO_SYNC'; enabled: boolean }
  | { type: 'CLOUD_REGENERATE_RECOVERY_KEY' }
  | { type: 'CLOUD_DISCONNECT' };

export type BackgroundResponse =
  | { ok: false; error: string }
  | { ok: true; saved: boolean; countForUrl: number; locked?: boolean }
  | {
      ok: true;
      locked: boolean;
      form: FormSnapshot | null;
      history: FieldSnapshot[];
      countForUrl: number;
    }
  | { ok: true; locked: boolean; history: FieldSnapshot[] }
  | { ok: true; locked: boolean; sessions: DraftSession[]; stats: VaultStats }
  | { ok: true; locked: boolean; snapshots: FieldSnapshot[] }
  | { ok: true; deleted?: number }
  | { ok: true; config: VaultConfig; lockState: VaultLockState; stats: VaultStats }
  | { ok: true; config: VaultConfig }
  | { ok: true; config: VaultConfig; paused: boolean }
  | { ok: true; lockState: VaultLockState }
  | { ok: true; lockState: VaultLockState; unlocked: boolean }
  | { ok: true; lockState: VaultLockState; disabled: boolean }
  | { ok: true; backupJson: string }
  | {
      ok: true;
      imported: true;
      records: number;
      profiles: number;
      profileEntries: number;
      pendingReviews: number;
      lockState: VaultLockState;
      config: VaultConfig;
    }
  | { ok: true; learned: number; locked?: boolean }
  | { ok: true; locked: boolean; fields: ProfileFieldEntry[] }
  | { ok: true; field: ProfileFieldEntry }
  | {
      ok: true;
      profiles: ProfileRecord[];
      activeProfileId: string | null;
    }
  | { ok: true; profile: ProfileRecord; activeProfileId?: string }
  | { ok: true; mergedFields: number }
  | { ok: true; activeProfileId: string | null; profile: ProfileRecord | null }
  | { ok: true; locked: boolean; pending: PendingReviewEntry[] }
  | { ok: true; queued: number; locked?: boolean }
  | { ok: true; accepted: number }
  | { ok: true; dismissed: number }
  | { ok: true; migration: SchemaMigrationState | null }
  | { ok: true; cleanupReport: SmartCaptureCleanupReport | null }
  | {
      ok: true;
      cloudStatus: CloudSyncPublicStatus;
      remoteFound?: boolean;
      syncResult?: CloudSyncResult;
      recoveryKey?: string;
    };

export type ContentRequest =
  | { type: 'OPEN_OVERLAY'; focusFieldKey?: string; toast?: string }
  | { type: 'RESTORE_PAGE'; snapshots: FieldSnapshot[] }
  | { type: 'RESTORE_SINGLE'; snapshot: FieldSnapshot }
  | { type: 'AUTOFILL_PROFILE'; fields: ProfileFieldEntry[] }
  | { type: 'SAVE_FOCUSED_FIELD_TO_PROFILE' }
  | { type: 'PING_CONTENT' };

export type ContentResponse =
  | { ok: false; error: string }
  | { ok: true }
  | { ok: true; result: RestoreFormResult }
  | { ok: true; fieldResult: RestoreFieldResult }
  | { ok: true; filledCount: number }
  | { ok: true; canonicalUrl: string; hostname: string; fieldCount: number };

export async function sendBackgroundMessage<T extends BackgroundResponse>(
  message: BackgroundRequest
): Promise<T> {
  if (typeof browser === 'undefined' || !browser?.runtime?.id) {
    return { ok: false, error: 'Extension context unavailable' } as T;
  }
  try {
    const res = (await browser.runtime.sendMessage(message)) as T | undefined;
    if (!res || typeof res !== 'object') {
      return { ok: false, error: 'No response from background worker' } as T;
    }
    return res;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Extension message failed',
    } as T;
  }
}
