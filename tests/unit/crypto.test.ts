import { describe, expect, it } from 'vitest';
import {
  VaultCryptoError,
  createPassphraseVerifier,
  decryptJson,
  deriveKeyFromPassphrase,
  encryptJson,
  exportKeyToJwk,
  generateSaltBase64,
  generateVaultKey,
  importKeyFromJwk,
  verifyPassphraseKey,
} from '@/core/crypto';

describe('crypto (AES-256-GCM + PBKDF2)', () => {
  it('encrypts and decrypts JSON payloads cleanly with unique IVs per call', async () => {
    const key = await generateVaultKey();
    const secret = {
      value: 'My 1,500-word cover letter draft for Staff Engineer',
      label: 'Cover Letter',
      pageTitle: 'Careers — Apply',
    };

    const enc1 = await encryptJson(secret, key);
    const enc2 = await encryptJson(secret, key);

    expect(enc1.version).toBe(1);
    expect(enc1.alg).toBe('AES-GCM');
    expect(enc1.iv).not.toBe(enc2.iv);
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
    expect(enc1.ciphertext).not.toContain('cover letter');

    const dec1 = await decryptJson<typeof secret>(enc1, key);
    const dec2 = await decryptJson<typeof secret>(enc2, key);
    expect(dec1).toEqual(secret);
    expect(dec2).toEqual(secret);
  });

  it('rejects tampered ciphertext and wrong keys', async () => {
    const keyA = await generateVaultKey();
    const keyB = await generateVaultKey();
    const encrypted = await encryptJson({ text: 'Confidential draft' }, keyA);

    await expect(decryptJson(encrypted, keyB)).rejects.toThrow(VaultCryptoError);

    const tampered = {
      ...encrypted,
      ciphertext:
        encrypted.ciphertext.slice(0, -2) +
        (encrypted.ciphertext.endsWith('AA') ? 'BB' : 'AA'),
    };
    await expect(decryptJson(tampered, keyA)).rejects.toThrow(VaultCryptoError);
  });

  it('round-trips JWK key export/import cleanly', async () => {
    const original = await generateVaultKey();
    const encrypted = await encryptJson({ hello: 'vault' }, original);

    const jwk = await exportKeyToJwk(original);
    const restored = await importKeyFromJwk(jwk);
    const decrypted = await decryptJson<{ hello: string }>(encrypted, restored);
    expect(decrypted).toEqual({ hello: 'vault' });
  });

  it('derives PBKDF2 key and rejects wrong passphrases deterministically', async () => {
    const salt = generateSaltBase64();
    // Use 310,000 iterations explicitly to verify real production PBKDF2 path
    const rightKey = await deriveKeyFromPassphrase('correct-horse-battery-staple', salt, 310_000);
    const verifier = await createPassphraseVerifier(rightKey);
    const encrypted = await encryptJson({ draft: 'Protected by passphrase' }, rightKey);

    expect(await verifyPassphraseKey(verifier, rightKey)).toBe(true);

    const wrongKey = await deriveKeyFromPassphrase('wrong-passphrase-123', salt, 310_000);
    expect(await verifyPassphraseKey(verifier, wrongKey)).toBe(false);
    await expect(decryptJson(encrypted, wrongKey)).rejects.toThrow(VaultCryptoError);
  });
});
