import type {
  EncryptedFieldRecord,
  EncryptedPayload,
  EncryptedPendingReviewRecord,
  EncryptedProfileEntryRecord,
  EncryptedProfileRecord,
  ExclusionRules,
  ProfileRecord,
  VaultBackupImportPayload,
} from './types';

export class VaultBackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultBackupError';
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEncryptedPayload(value: unknown): value is EncryptedPayload {
  if (!isObject(value)) return false;
  return typeof value.iv === 'string' && typeof value.ciphertext === 'string';
}

function isEncryptedFieldRecord(value: unknown): value is EncryptedFieldRecord {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.fieldKey === 'string' &&
    typeof value.canonicalUrl === 'string' &&
    typeof value.origin === 'string' &&
    typeof value.createdAt === 'number' &&
    isEncryptedPayload(value.encrypted)
  );
}

function isEncryptedProfileRecord(value: unknown): value is EncryptedProfileRecord {
  if (!isObject(value)) return false;
  return (
    typeof value.fieldKey === 'string' &&
    typeof value.category === 'string' &&
    typeof value.isCustom === 'boolean' &&
    typeof value.updatedAt === 'number' &&
    isEncryptedPayload(value.encrypted)
  );
}

function isEncryptedProfileEntryRecord(value: unknown): value is EncryptedProfileEntryRecord {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.profileId === 'string' &&
    typeof value.fieldKey === 'string' &&
    typeof value.category === 'string' &&
    typeof value.isCustom === 'boolean' &&
    typeof value.updatedAt === 'number' &&
    isEncryptedPayload(value.encrypted)
  );
}

function isEncryptedPendingReviewRecord(value: unknown): value is EncryptedPendingReviewRecord {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.fieldKey === 'string' &&
    typeof value.category === 'string' &&
    typeof value.isCustom === 'boolean' &&
    typeof value.status === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.updatedAt === 'number' &&
    isEncryptedPayload(value.encrypted)
  );
}

function isProfileRecord(value: unknown): value is ProfileRecord {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.isDefault === 'boolean' &&
    typeof value.createdAt === 'number' &&
    typeof value.updatedAt === 'number'
  );
}

function asArray<T>(value: unknown, guard: (item: unknown) => item is T, label: string): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new VaultBackupError(`Backup field "${label}" must be an array`);
  }
  const out: T[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    if (!guard(item)) {
      throw new VaultBackupError(`Backup field "${label}[${i}]" has an invalid shape`);
    }
    out.push(item);
  }
  return out;
}

function generateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `fu-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function parseConfig(raw: unknown): VaultBackupImportPayload['config'] | undefined {
  if (!isObject(raw)) return undefined;
  const config: {
    retentionDays?: number;
    siteRetentionDays?: Record<string, number>;
    exclusions?: ExclusionRules;
  } = {};
  if (typeof raw.retentionDays === 'number' && Number.isFinite(raw.retentionDays)) {
    config.retentionDays = raw.retentionDays;
  }
  if (isObject(raw.siteRetentionDays)) {
    const siteMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.siteRetentionDays)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        siteMap[k] = v;
      }
    }
    config.siteRetentionDays = siteMap;
  }
  if (isObject(raw.exclusions)) {
    config.exclusions = raw.exclusions as unknown as ExclusionRules;
  }
  return config;
}

/**
 * Parse + normalize a FormUndo backup JSON string into a v3-ready import payload.
 * Supports formatVersion 2 (flat profileRecords) and 3 (multi-profile).
 */
export function parseVaultBackupJson(jsonText: string): VaultBackupImportPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new VaultBackupError('Backup file is not valid JSON');
  }

  if (!isObject(parsed)) {
    throw new VaultBackupError('Backup root must be an object');
  }

  if (parsed.app !== 'FormUndo') {
    throw new VaultBackupError('Backup is not a FormUndo export');
  }

  const formatVersion =
    parsed.formatVersion === 2 || parsed.formatVersion === 3 ? parsed.formatVersion : null;
  if (!formatVersion) {
    throw new VaultBackupError('Unsupported backup formatVersion (expected 2 or 3)');
  }

  const encryptionMode =
    parsed.encryptionMode === 'passphrase' || parsed.encryptionMode === 'auto'
      ? parsed.encryptionMode
      : 'auto';

  const salt = typeof parsed.salt === 'string' ? parsed.salt : undefined;
  const iterations = typeof parsed.iterations === 'number' ? parsed.iterations : undefined;
  const verifier = isEncryptedPayload(parsed.verifier) ? parsed.verifier : undefined;

  if (encryptionMode === 'passphrase') {
    if (!salt || !iterations) {
      throw new VaultBackupError('Passphrase backup is missing salt/iterations');
    }
    if (!verifier) {
      throw new VaultBackupError(
        'Passphrase backup is missing verifier — re-export from a current FormUndo build'
      );
    }
  }

  const records = asArray(parsed.records, isEncryptedFieldRecord, 'records');
  const config = parseConfig(parsed.config);

  if (formatVersion === 3) {
    const profiles = asArray(parsed.profiles, isProfileRecord, 'profiles');
    const profileEntries = asArray(
      parsed.profileEntries,
      isEncryptedProfileEntryRecord,
      'profileEntries'
    );
    const pendingReviews = asArray(
      parsed.pendingReviews,
      isEncryptedPendingReviewRecord,
      'pendingReviews'
    );

    let resolvedProfiles = profiles;
    let resolvedEntries = profileEntries;

    // Tolerate v3 exports that only shipped flattened profileRecords.
    if (resolvedProfiles.length === 0 && Array.isArray(parsed.profileRecords)) {
      const flat = asArray(parsed.profileRecords, isEncryptedProfileRecord, 'profileRecords');
      const built = buildDefaultProfileFromFlat(flat);
      resolvedProfiles = built.profiles;
      resolvedEntries = built.profileEntries;
    }

    if (resolvedProfiles.length === 0) {
      const now = Date.now();
      const id = generateId();
      resolvedProfiles = [
        {
          id,
          name: 'Personal',
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        },
      ];
    }

    const defaultProfile =
      resolvedProfiles.find((p) => p.isDefault) ?? resolvedProfiles[0]!;
    const activeProfileId = defaultProfile.id;

    // Ensure exactly one default flag.
    resolvedProfiles = resolvedProfiles.map((p) => ({
      ...p,
      isDefault: p.id === activeProfileId,
    }));

    return {
      formatVersion: 3,
      encryptionMode,
      salt,
      iterations,
      verifier,
      config,
      records,
      profiles: resolvedProfiles,
      profileEntries: resolvedEntries,
      pendingReviews,
      activeProfileId,
    };
  }

  // formatVersion 2
  const flat = asArray(parsed.profileRecords, isEncryptedProfileRecord, 'profileRecords');
  const built = buildDefaultProfileFromFlat(flat);

  return {
    formatVersion: 2,
    encryptionMode,
    salt,
    iterations,
    verifier,
    config,
    records,
    profiles: built.profiles,
    profileEntries: built.profileEntries,
    pendingReviews: [],
    activeProfileId: built.profiles[0]!.id,
  };
}

function buildDefaultProfileFromFlat(flat: EncryptedProfileRecord[]): {
  profiles: ProfileRecord[];
  profileEntries: EncryptedProfileEntryRecord[];
} {
  const now = Date.now();
  const profileId = generateId();
  const profiles: ProfileRecord[] = [
    {
      id: profileId,
      name: 'Personal',
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const profileEntries: EncryptedProfileEntryRecord[] = flat.map((rec) => ({
    id: generateId(),
    profileId,
    fieldKey: rec.fieldKey,
    category: rec.category,
    isCustom: rec.isCustom,
    updatedAt: rec.updatedAt,
    encrypted: rec.encrypted,
  }));
  return { profiles, profileEntries };
}
