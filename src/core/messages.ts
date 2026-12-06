import type { RestoreFieldResult, RestoreFormResult } from './restoreEngine';
import type {
  DraftSession,
  FieldSnapshot,
  FormSnapshot,
  LearnProfileItem,
  ProfileCategory,
  ProfileFieldEntry,
  ProfileFieldPayload,
  SaveSnapshotInput,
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
  | { type: 'ENABLE_LOCK'; passphrase: string }
  | { type: 'UNLOCK_VAULT'; passphrase: string }
  | { type: 'LOCK_VAULT' }
  | { type: 'DISABLE_LOCK'; passphrase: string }
  | { type: 'EXPORT_BACKUP' }
  | { type: 'REFRESH_BADGE'; canonicalUrl: string }
  | { type: 'LEARN_PROFILE_FIELDS'; fullUrl: string; items: LearnProfileItem[] }
  | { type: 'GET_PROFILE' }
  | {
      type: 'SAVE_PROFILE_FIELD';
      fieldKey: string;
      category: ProfileCategory;
      isCustom: boolean;
      payload: ProfileFieldPayload;
    }
  | { type: 'DELETE_PROFILE_FIELD'; fieldKey: string }
  | { type: 'CLEAR_PROFILE' };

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
  | { ok: true; learned: number; locked?: boolean }
  | { ok: true; locked: boolean; fields: ProfileFieldEntry[] }
  | { ok: true; field: ProfileFieldEntry };

export type ContentRequest =
  | { type: 'OPEN_OVERLAY'; focusFieldKey?: string; toast?: string }
  | { type: 'RESTORE_PAGE'; snapshots: FieldSnapshot[] }
  | { type: 'RESTORE_SINGLE'; snapshot: FieldSnapshot }
  | { type: 'AUTOFILL_PROFILE'; fields: ProfileFieldEntry[] }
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
  return (await browser.runtime.sendMessage(message)) as T;
}
