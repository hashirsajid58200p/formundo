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

export interface CloudVaultPlaintextV1 {
  exportedAt: number;
  activeProfileId: string;
  profiles: ProfileRecord[];
  profileEntries: CloudPlaintextProfileEntry[];
  snapshots: CloudPlaintextSnapshot[];
  config: {
    retentionDays: number;
    maxSnapshotsPerField: number;
    exclusions: ExclusionRules;
  };
}

export interface GoogleDriveConnection {
  provider: 'google-drive';
  accessToken: string;
  expiresAt?: number;
  clientId?: string;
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
  /** Present once passphrase setup / restore has completed. */
  syncKeyJwk?: JsonWebKey;
  salt?: string;
  iterations?: number;
  /** Set during initial connect when a remote encrypted vault was detected and awaits passphrase unlock. */
  pendingRemote?: {
    updatedAt: number;
    salt: string;
    iterations: number;
  };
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
  lastSyncedAt: number | null;
  lastError: string | null;
  needsReconnect: boolean;
  pendingRemote: {
    updatedAt: number;
  } | null;
}

export interface CloudSyncResult {
  syncedAt: number;
  restoredSnapshots: number;
  restoredProfiles: number;
  restoredProfileEntries: number;
  direction: 'uploaded' | 'restored' | 'merged';
}
