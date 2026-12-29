import type {
  ExclusionRules,
  FieldKind,
  FieldSnapshotPayload,
  FingerprintMeta,
  ProfileCategory,
  ProfileFieldPayload,
  ProfileRecord,
  SnapshotReason,
} from './types';

export type CloudProviderId = 'google-drive' | 'dropbox' | 'webdav';

export interface RecoveryWrappedKey {
  iv: string;
  ciphertext: string;
}

export interface CloudVaultEnvelopeV1 {
  app: 'FormUndo';
  formatVersion: 1;
  updatedAt: number;
  deviceId: string;
  salt: string;
  iterations: number;
  iv: string;
  ciphertext: string;
  compressed: boolean;
  /** 'account' = 1-click Google Drive sync (key stored inside user's hidden app folder); 'passphrase' = user-chosen E2EE passphrase. */
  keyMode?: 'account' | 'passphrase';
  /** Raw AES-256 key (base64) stored ONLY for 1-click 'account' mode inside the user's own hidden drive.appdata folder. */
  accountKeyB64?: string;
  /** Optional AES-GCM wrapped copy of the sync key unlockable via the user's one-time Recovery Key. */
  recoveryWrappedKey?: RecoveryWrappedKey;
}

export interface CloudPlaintextSnapshot {
  id: string;
  fieldKey: string;
  canonicalUrl: string;
  origin: string;
  kind: FieldKind;
  reason: SnapshotReason;
  charCount: number;
  wordCount: number;
  contentHash: string;
  createdAt: number;
  fingerprintMeta: FingerprintMeta;
  payload: FieldSnapshotPayload;
}

export interface CloudPlaintextProfileEntry {
  profileId: string;
  fieldKey: string;
  category: ProfileCategory;
  isCustom: boolean;
  updatedAt: number;
  payload: ProfileFieldPayload;
}

/**
 * Timestamped deletion tombstones so two-device sync never resurrects deleted items.
 * Re-creating an item with a newer timestamp (> tombstone) cleanly overrides its tombstone.
 */
export interface CloudTombstones {
  /** key: profileId -> deletedAt ms */
  profiles: Record<string, number>;
  /** key: `${profileId}::${fieldKey}` -> deletedAt ms */
  profileEntries: Record<string, number>;
  /** key: `${canonicalUrl}::${fieldKey}::${contentHash}` -> deletedAt ms */
  snapshots: Record<string, number>;
  /** key: canonicalUrl -> deletedAt ms (suppresses snapshots with createdAt <= deletedAt) */
  urls: Record<string, number>;
  /** key: normalized domain -> deletedAt ms */
  blockedDomains: Record<string, number>;
  /** key: normalized domain -> deletedAt ms */
  pausedDomains: Record<string, number>;
  /** key: normalized domain -> deletedAt ms */
  allowedDomains?: Record<string, number>;
  /** Last full draft wipe timestamp (suppresses older snapshots). */
  clearedSnapshotsAt?: number;
  /** Last deleteEverything timestamp (suppresses older snapshots and profile entries). */
  clearedAllAt?: number;
}

export interface CloudVaultPlaintextV1 {
  exportedAt: number;
  activeProfileId: string;
  profiles: ProfileRecord[];
  profileEntries: CloudPlaintextProfileEntry[];
  snapshots: CloudPlaintextSnapshot[];
  config: {
    retentionDays: number;
    siteRetentionDays?: Record<string, number>;
    maxSnapshotsPerField: number;
    exclusions: ExclusionRules;
  };
  deletions?: CloudTombstones;
}

export interface GoogleDriveConnection {
  provider: 'google-drive';
  accessToken: string;
  expiresAt?: number;
  clientId?: string;
  authMethod?: 'getAuthToken' | 'webAuthFlow';
  accountLabel: string;
}

export interface DropboxConnection {
  provider: 'dropbox';
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  appKey?: string;
  accountLabel: string;
}

export interface WebDavConnection {
  provider: 'webdav';
  folderUrl: string;
  username: string;
  password: string;
  accountLabel: string;
}

export type CloudConnection = GoogleDriveConnection | DropboxConnection | WebDavConnection;

export interface StoredCloudSyncState {
  connection: CloudConnection;
  deviceId: string;
  autoSync: boolean;
  /** Present once sync setup / restore has completed. */
  syncKeyJwk?: JsonWebKey;
  keyMode?: 'account' | 'passphrase';
  accountKeyB64?: string;
  salt?: string;
  iterations?: number;
  recoveryWrappedKey?: RecoveryWrappedKey;
  /** Set during initial connect when a remote encrypted vault was detected and awaits passphrase unlock. */
  pendingRemote?: {
    updatedAt: number;
    salt: string;
    iterations: number;
    hasRecoveryKey?: boolean;
  };
  tombstones?: CloudTombstones;
  lastSyncedAt?: number;
  lastError?: string;
  needsReconnect?: boolean;
  dirty?: boolean;
}

/** Safe status object sent to Options / Popup UI (never exposes tokens, passwords, or keys). */
export interface CloudSyncPublicStatus {
  connected: boolean;
  ready: boolean;
  provider: CloudProviderId | null;
  accountLabel: string;
  autoSync: boolean;
  syncing: boolean;
  keyMode?: 'account' | 'passphrase';
  hasRecoveryKey: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
  needsReconnect: boolean;
  pendingRemote: {
    updatedAt: number;
    hasRecoveryKey?: boolean;
  } | null;
}

export interface CloudSyncResult {
  syncedAt: number;
  restoredSnapshots: number;
  restoredProfiles: number;
  restoredProfileEntries: number;
  direction: 'uploaded' | 'restored' | 'merged';
  /** Returned ONCE when a brand-new recovery key is created so the user can save it. */
  recoveryKey?: string;
}
