export type PlanTier = 'free' | 'pro';

export type LicenseProvider = 'polar' | 'paddle' | 'freemius' | 'gumroad';

export type LicenseStatus = 'inactive' | 'active' | 'expired' | 'revoked';

export interface LicenseEntitlement {
  tier: PlanTier;
  status: LicenseStatus;
  provider?: LicenseProvider;
  licenseKeyMasked?: string;
  verifiedAt?: number;
  expiresAt?: number;
}

export const FREE_MAX_PROFILES = 1;

export const DEFAULT_ENTITLEMENT: LicenseEntitlement = {
  tier: 'free',
  status: 'inactive',
};

const PROVIDER_VERIFICATION_ORIGINS: Record<LicenseProvider, string> = {
  polar: 'https://api.polar.sh/*',
  paddle: 'https://api.paddle.com/*',
  freemius: 'https://api.freemius.com/*',
  gumroad: 'https://api.gumroad.com/*',
};

/**
 * Controlled at build time via `VITE_ENFORCE_PRO_LICENSE=1`.
 * Defaults to `false` until the owner approves pricing, license terms, and payment provider.
 */
export function isProPaywallEnforced(): boolean {
  try {
    return (import.meta.env?.VITE_ENFORCE_PRO_LICENSE as string | undefined)?.trim() === '1';
  } catch {
    return false;
  }
}

export function isProLicenseActive(
  entitlement: LicenseEntitlement | null | undefined,
  now = Date.now()
): boolean {
  if (!entitlement) return false;
  if (entitlement.tier !== 'pro' || entitlement.status !== 'active') return false;
  if (typeof entitlement.expiresAt === 'number' && entitlement.expiresAt <= now) {
    return false;
  }
  return true;
}

export function canUseCloudSync(
  entitlement: LicenseEntitlement | null | undefined,
  enforced = isProPaywallEnforced(),
  now = Date.now()
): boolean {
  if (!enforced) return true;
  return isProLicenseActive(entitlement, now);
}

export function canCreateAdditionalProfile(
  entitlement: LicenseEntitlement | null | undefined,
  currentProfileCount: number,
  enforced = isProPaywallEnforced(),
  now = Date.now()
): boolean {
  if (!enforced) return true;
  if (currentProfileCount < FREE_MAX_PROFILES) return true;
  return isProLicenseActive(entitlement, now);
}

export function getLicenseVerificationOrigin(provider: LicenseProvider): string {
  return PROVIDER_VERIFICATION_ORIGINS[provider];
}

export function maskLicenseKey(rawKey: string): string {
  const clean = rawKey.trim();
  if (clean.length <= 8) return '****';
  return `${clean.slice(0, 4)}-****-${clean.slice(-4)}`;
}
