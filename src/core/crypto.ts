import type { EncryptedPayload } from './types';

export const PBKDF2_ITERATIONS = 310_000;
const AES_KEY_BITS = 256;
const GCM_IV_BYTES = 12;
const SALT_BYTES = 16;
const VERIFIER_SENTINEL = 'DRAFTVAULT_VERIFIER_V1';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class VaultCryptoError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'VaultCryptoError';
  }
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError('WebCrypto SubtleCrypto API is unavailable in this environment');
  }
  return subtle;
}

export function generateRandomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch (err) {
    throw new VaultCryptoError('Invalid base64 payload', { cause: err });
  }
}

export function generateSaltBase64(): string {
  return bytesToBase64(generateRandomBytes(SALT_BYTES));
}

export async function generateVaultKey(): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.generateKey(
    { name: 'AES-GCM', length: AES_KEY_BITS },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function exportKeyToJwk(key: CryptoKey): Promise<JsonWebKey> {
  const subtle = getSubtle();
  return subtle.exportKey('jwk', key);
}

export async function importKeyFromJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.importKey(
    'jwk',
    jwk,
    { name: 'AES-GCM', length: AES_KEY_BITS },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function deriveKeyFromPassphrase(
  passphrase: string,
  saltBase64: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  if (!passphrase) {
    throw new VaultCryptoError('Passphrase cannot be empty');
  }

  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const salt = base64ToBytes(saltBase64);

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: AES_KEY_BITS },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJson<T>(data: T, key: CryptoKey): Promise<EncryptedPayload> {
  const subtle = getSubtle();
  const iv = generateRandomBytes(GCM_IV_BYTES);
  const plaintext = textEncoder.encode(JSON.stringify(data));

  const encryptedBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext
  );

  return {
    version: 1,
    alg: 'AES-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
  };
}

export async function decryptJson<T>(payload: EncryptedPayload, key: CryptoKey): Promise<T> {
  if (payload.version !== 1 || payload.alg !== 'AES-GCM') {
    throw new VaultCryptoError(`Unsupported encrypted payload format: ${payload.alg} v${payload.version}`);
  }

  const subtle = getSubtle();
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);

  try {
    const decryptedBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );
    const json = textDecoder.decode(decryptedBuffer);
    return JSON.parse(json) as T;
  } catch (err) {
    throw new VaultCryptoError('Failed to decrypt vault payload (wrong key or tampered data)', {
      cause: err,
    });
  }
}

export async function createPassphraseVerifier(key: CryptoKey): Promise<EncryptedPayload> {
  return encryptJson({ sentinel: VERIFIER_SENTINEL }, key);
}

export async function verifyPassphraseKey(
  verifier: EncryptedPayload,
  key: CryptoKey
): Promise<boolean> {
  try {
    const decoded = await decryptJson<{ sentinel: string }>(verifier, key);
    return decoded.sentinel === VERIFIER_SENTINEL;
  } catch {
    return false;
  }
}

export async function sha256Hex(input: string): Promise<string> {
  const subtle = getSubtle();
  const digest = await subtle.digest('SHA-256', textEncoder.encode(input));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
