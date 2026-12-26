import { describe, expect, it } from 'vitest';
import {
  CURRENT_DATA_CONSENT_VERSION,
  DEFAULT_VAULT_CONFIG,
  hasDataConsent,
  shouldCaptureHost,
} from '@/core/storage';

describe('Phase G: In-extension data disclosure & consent gate', () => {
  it('defaults to fail-closed (dataConsentAccepted === false) before user agreement', () => {
    expect(CURRENT_DATA_CONSENT_VERSION).toBeTruthy();
    expect(DEFAULT_VAULT_CONFIG.dataConsentAccepted).toBe(false);
    expect(hasDataConsent(DEFAULT_VAULT_CONFIG)).toBe(false);
    expect(shouldCaptureHost('boards.greenhouse.io', DEFAULT_VAULT_CONFIG)).toBe(false);
  });

  it('allows capture only after explicit user consent is recorded', () => {
    const consented = {
      ...structuredClone(DEFAULT_VAULT_CONFIG),
      dataConsentAccepted: true,
      dataConsentAcceptedAt: Date.now(),
      dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,
    };
    expect(hasDataConsent(consented)).toBe(true);
    expect(shouldCaptureHost('boards.greenhouse.io', consented)).toBe(true);
    // Blocked sites still stay blocked even after consent
    consented.exclusions.blockedDomains.push('boards.greenhouse.io');
    expect(shouldCaptureHost('boards.greenhouse.io', consented)).toBe(false);
  });
});
