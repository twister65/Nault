import * as CryptoJS from 'crypto-js';
import { ARGON_MEMORY_KIB, ARGON_PASSES, ARGON_LANES, ARGON_VERSION } from './wallet-argon2-profile';
import { deriveWalletArgon2 } from './wallet-argon2-executor';

/** Software wallet secrets at rest. Ledger device secrets never pass here. */
export type SoftwareWalletKind = 'seed' | 'privateKey' | 'expandedKey';

export const MIN_WALLET_PASSWORD_LENGTH = 12;
const PREFIX_V2 = 'nault:v2:';
const PREFIX_V3 = 'nault:v3:';
const ITERATIONS = 600_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const MAX_PAYLOAD_LENGTH = 4096;

interface CipherFields {
  salt: string;
  cipher: 'AES-256-GCM';
  iv: string;
  data: string;
}
interface EncryptedSecretV2 extends CipherFields {
  v: 2;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
}
interface EncryptedSecretV3 extends CipherFields {
  v: 3;
  kdf: 'Argon2id';
  memoryKiB: number;
  passes: number;
  parallelism: number;
  argonVersion: number;
}
type EncryptedSecret = EncryptedSecretV2 | EncryptedSecretV3;

function encode64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decode64(value: string): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error('Invalid encrypted wallet encoding');
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (encode64(bytes) !== value) throw new Error('Invalid encrypted wallet encoding');
  return bytes;
}

function assertSecret(secret: string): void {
  if (typeof secret !== 'string' || !/^[0-9a-fA-F]{64}$/.test(secret)) {
    throw new Error('Invalid software wallet secret');
  }
}

export function isStrongWalletPassword(password: string): boolean {
  return typeof password === 'string' && password.trim().length >= MIN_WALLET_PASSWORD_LENGTH;
}

export function isLegacyWalletCiphertext(value: string): boolean {
  return typeof value === 'string' && value.startsWith('U2FsdGVkX1');
}

export function isV2WalletCiphertext(value: string): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX_V2);
}

export function isV3WalletCiphertext(value: string): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX_V3);
}

export function isModernWalletCiphertext(value: string): boolean {
  return isV2WalletCiphertext(value) || isV3WalletCiphertext(value);
}

function parseEnvelope(value: string): EncryptedSecret {
  const v3 = isV3WalletCiphertext(value);
  const prefix = v3 ? PREFIX_V3 : PREFIX_V2;
  const json = new TextDecoder('utf-8', { fatal: true }).decode(decode64(value.slice(prefix.length)));
  const envelope = JSON.parse(json) as EncryptedSecret;
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
      envelope.cipher !== 'AES-256-GCM' ||
      decode64(envelope.salt).length !== SALT_LENGTH || decode64(envelope.iv).length !== IV_LENGTH ||
      decode64(envelope.data).length !== 80) throw new Error('Invalid encrypted wallet');
  if (v3) {
    if (envelope.v !== 3 || envelope.kdf !== 'Argon2id' ||
        envelope.memoryKiB !== ARGON_MEMORY_KIB || envelope.passes !== ARGON_PASSES ||
        envelope.parallelism !== ARGON_LANES || envelope.argonVersion !== ARGON_VERSION ||
        Object.keys(envelope).sort().join(',') !== 'argonVersion,cipher,data,iv,kdf,memoryKiB,parallelism,passes,salt,v') {
      throw new Error('Unsupported encrypted wallet parameters');
    }
  } else if (envelope.v !== 2 || envelope.kdf !== 'PBKDF2-SHA256' || envelope.iterations !== ITERATIONS) {
    throw new Error('Unsupported encrypted wallet parameters');
  }
  return envelope;
}

/** Validate an existing encrypted payload without performing expensive KDF work. */
export function requireEncryptedWalletCiphertext(value: unknown): string {
  if (typeof value !== 'string' || value.length < 32 || value.length > MAX_PAYLOAD_LENGTH) {
    throw new Error('Invalid encrypted wallet');
  }
  if (isModernWalletCiphertext(value)) {
    parseEnvelope(value);
    return value;
  }
  if (isLegacyWalletCiphertext(value)) {
    const raw = decode64(value);
    if (raw.length < 32 || (raw.length - 16) % 16 !== 0 ||
        new TextDecoder().decode(raw.slice(0, 8)) !== 'Salted__') {
      throw new Error('Invalid encrypted wallet');
    }
    return value;
  }
  throw new Error('Unsupported encrypted wallet format');
}

async function deriveV2Key(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const bytes = new TextEncoder().encode(password);
  try {
    const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
      material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
  } finally { bytes.fill(0); }
}

// Serialize costly derivations: concurrent requests must not multiply the
// 64 MiB workspace. The one-shot worker keeps KDF work off the UI.
let argonTail: Promise<void> = Promise.resolve();
async function deriveV3Key(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const previous = argonTail;
  let release!: () => void;
  argonTail = new Promise<void>(resolve => { release = resolve; });
  await previous;
  const bytes = new TextEncoder().encode(password);
  let raw: Uint8Array<ArrayBuffer> | undefined;
  try {
    raw = await deriveWalletArgon2(bytes, salt);
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } finally {
    if (bytes.byteLength) bytes.fill(0);
    raw?.fill(0);
    release();
  }
}

function authenticatedContext(version: 2 | 3, kind: SoftwareWalletKind, transferContext?: string): Uint8Array<ArrayBuffer> {
  // Preserve the historical v2 domains exactly; v3 is explicitly separated.
  return new TextEncoder().encode(transferContext === undefined
    ? 'nault-wallet:v' + version + ':' + kind
    : 'nault-wallet:qr-transfer:v' + (version === 2 ? 1 : 2) + ':' + kind + ':' + transferContext);
}

/** New writes use v3. No fallback to a weaker KDF on an error. */
export async function encryptWalletSecret(
  secret: string, password: string, kind: SoftwareWalletKind, transferContext?: string
): Promise<string> {
  assertSecret(secret);
  if (!isStrongWalletPassword(password)) throw new Error('Weak wallet password');
  if (!globalThis.crypto?.subtle) throw new Error('Secure WebCrypto context required');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const key = await deriveV3Key(password, salt);
  const plaintext = new TextEncoder().encode(secret);
  try {
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: authenticatedContext(3, kind, transferContext), tagLength: 128 },
      key, plaintext
    );
    const envelope: EncryptedSecretV3 = {
      v: 3, kdf: 'Argon2id', memoryKiB: ARGON_MEMORY_KIB, passes: ARGON_PASSES,
      parallelism: ARGON_LANES, argonVersion: ARGON_VERSION, salt: encode64(salt),
      cipher: 'AES-256-GCM', iv: encode64(iv), data: encode64(new Uint8Array(ciphertext))
    };
    return PREFIX_V3 + encode64(new TextEncoder().encode(JSON.stringify(envelope)));
  } finally { plaintext.fill(0); }
}

/** Read v3 and both historic formats, without silently downgrading. */
export async function decryptWalletSecret(
  stored: string, password: string, kind: SoftwareWalletKind, transferContext?: string
): Promise<string> {
  if (typeof password !== 'string' || (!password && !isLegacyWalletCiphertext(stored))) {
    throw new Error('Invalid encrypted wallet');
  }
  requireEncryptedWalletCiphertext(stored);
  if (isModernWalletCiphertext(stored)) {
    if (!globalThis.crypto?.subtle) throw new Error('Secure WebCrypto context required');
    const envelope = parseEnvelope(stored);
    const salt = decode64(envelope.salt);
    const key = await (envelope.v === 3 ? deriveV3Key(password, salt) : deriveV2Key(password, salt));
    const plaintext = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode64(envelope.iv), additionalData: authenticatedContext(envelope.v, kind, transferContext), tagLength: 128 },
      key, decode64(envelope.data)
    ));
    try {
      const secret = new TextDecoder('utf-8', { fatal: true }).decode(plaintext);
      assertSecret(secret);
      return secret;
    } finally { plaintext.fill(0); }
  }
  if (transferContext !== undefined || !isLegacyWalletCiphertext(stored)) throw new Error('Unsupported encrypted wallet format');
  try {
    const bytes = CryptoJS.AES.decrypt(stored, password);
    const secret = bytes.toString(CryptoJS.enc.Utf8);
    assertSecret(secret);
    return secret;
  } catch {
    throw new Error('Invalid encrypted wallet');
  }
}
