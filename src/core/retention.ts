import type { VaultConfig } from './types';

export const RETENTION_PRESET_DAYS = [1, 2, 3, 7, 30] as const;
export const DEFAULT_RETENTION_DAYS = 3;
export const MIN_RETENTION_DAYS = 1;
export const MAX_RETENTION_DAYS = 365;
export const DEFAULT_MAX_SNAPSHOT_CHARS = 100_000;
export const DEFAULT_MAX_DRAFT_STORAGE_BYTES = 20 * 1024 * 1024; // 20 MB

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export function clampRetentionDays(days: number): number {
  if (!Number.isFinite(days)) return DEFAULT_RETENTION_DAYS;
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, Math.round(days)));
}

export function extractHostname(originOrHost: string): string {
  const trimmed = originOrHost.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//, '').split('/')[0]?.split(':')[0] ?? '';
  }
}

export type RetentionPolicyConfig = Pick<VaultConfig, 'retentionDays'> & {
  siteRetentionDays?: Record<string, number>;
};

/**
 * Resolve effective draft retention days for an origin/host.
 * Exact hostname overrides take priority, then the longest matching parent domain,
 * otherwise the global default retentionDays.
 */
export function resolveRetentionDaysForOrigin(
  originOrHost: string,
  config: RetentionPolicyConfig
): number {
  const fallback = clampRetentionDays(config.retentionDays);
  const overrides = config.siteRetentionDays;
  if (!overrides) return fallback;

  const host = extractHostname(originOrHost);
  if (!host) return fallback;

  let bestDays: number | null = null;
  let bestLen = -1;

  for (const [rawDomain, rawDays] of Object.entries(overrides)) {
    const domain = extractHostname(rawDomain);
    if (!domain || !Number.isFinite(rawDays)) continue;
    if (host === domain || host.endsWith(`.${domain}`)) {
      if (domain.length > bestLen) {
        bestLen = domain.length;
        bestDays = clampRetentionDays(rawDays);
      }
    }
  }

  return bestDays ?? fallback;
}

export function hasSiteRetentionOverride(
  originOrHost: string,
  siteRetentionDays?: Record<string, number>
): boolean {
  if (!siteRetentionDays) return false;
  const host = extractHostname(originOrHost);
  if (!host) return false;
  return Object.keys(siteRetentionDays).some((rawDomain) => {
    const domain = extractHostname(rawDomain);
    return Boolean(domain) && (host === domain || host.endsWith(`.${domain}`));
  });
}

export function computeDraftExpiresAt(
  createdAt: number,
  originOrHost: string,
  config: RetentionPolicyConfig
): number {
  const days = resolveRetentionDaysForOrigin(originOrHost, config);
  return createdAt + days * MS_PER_DAY;
}

export function isDraftExpired(
  createdAt: number,
  originOrHost: string,
  config: RetentionPolicyConfig,
  now: number = Date.now()
): boolean {
  return now >= computeDraftExpiresAt(createdAt, originOrHost, config);
}

export function formatExpiryCountdown(expiresAt: number, now: number = Date.now()): string {
  const remaining = expiresAt - now;
  if (remaining <= 0) return 'Expired';
  if (remaining < MS_PER_HOUR) return 'Expires in <1 hour';
  if (remaining < MS_PER_DAY) {
    const hours = Math.max(1, Math.round(remaining / MS_PER_HOUR));
    return `Expires in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  const days = Math.max(1, Math.round(remaining / MS_PER_DAY));
  return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`;
}
