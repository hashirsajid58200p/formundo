import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENTITLEMENT,
  FREE_MAX_PROFILES,
  canCreateAdditionalProfile,
  canUseCloudSync,
  getLicenseVerificationOrigin,
  isProLicenseActive,
  type LicenseEntitlement,
} from '@/core/entitlements';

describe('Phase G: Free vs Pro entitlement split & minimal-network license checks', () => {
  it('enforces Free = drafts + 1 profile, Pro = cloud sync + multiple profiles when paywall is active', () => {
    expect(FREE_MAX_PROFILES).toBe(1);
    expect(DEFAULT_ENTITLEMENT.tier).toBe('free');
    expect(isProLicenseActive(DEFAULT_ENTITLEMENT)).toBe(false);

    // Enforced mode (when owner turns on paid tier)
    expect(canUseCloudSync(DEFAULT_ENTITLEMENT, true)).toBe(false);
    expect(canCreateAdditionalProfile(DEFAULT_ENTITLEMENT, 0, true)).toBe(true);
    expect(canCreateAdditionalProfile(DEFAULT_ENTITLEMENT, 1, true)).toBe(false);

    const activePro: LicenseEntitlement = {
      tier: 'pro',
      status: 'active',
      provider: 'polar',
      licenseKeyMasked: 'FORM-****-9999',
      verifiedAt: Date.now(),
      expiresAt: Date.now() + 30 * 86_400_000,
    };
    expect(isProLicenseActive(activePro)).toBe(true);
    expect(canUseCloudSync(activePro, true)).toBe(true);
    expect(canCreateAdditionalProfile(activePro, 3, true)).toBe(true);

    // Expired Pro license gracefully falls back to Free without deleting data
    const expiredPro: LicenseEntitlement = {
      ...activePro,
      expiresAt: Date.now() - 1_000,
    };
    expect(isProLicenseActive(expiredPro)).toBe(false);
    expect(canUseCloudSync(expiredPro, true)).toBe(false);
    expect(canCreateAdditionalProfile(expiredPro, 1, true)).toBe(false);
  });

  it('keeps all features unlocked when paywall enforcement is off (pre-launch default)', () => {
    expect(canUseCloudSync(DEFAULT_ENTITLEMENT, false)).toBe(true);
    expect(canCreateAdditionalProfile(DEFAULT_ENTITLEMENT, 4, false)).toBe(true);
  });

  it('scopes license verification strictly to a single external MoR origin (no wildcards, no FormUndo server)', () => {
    expect(getLicenseVerificationOrigin('polar')).toBe('https://api.polar.sh/*');
    expect(getLicenseVerificationOrigin('paddle')).toBe('https://api.paddle.com/*');
    expect(getLicenseVerificationOrigin('freemius')).toBe('https://api.freemius.com/*');
    expect(getLicenseVerificationOrigin('gumroad')).toBe('https://api.gumroad.com/*');
  });
});
