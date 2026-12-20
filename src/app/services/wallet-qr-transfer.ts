import { decryptWalletSecret, encryptWalletSecret, isModernWalletCiphertext, requireEncryptedWalletCiphertext, SoftwareWalletKind } from './wallet-encryption';

export const WALLET_QR_PREFIX = 'nault-wallet-qr:v1:';
// Below QR byte capacity at error correction M; oversized wallets use JSON.
export const MAX_WALLET_QR_LENGTH = 1800;
export const MAX_WALLET_QR_ACCOUNTS = 128;
export interface WalletQrTransfer {
  kind: SoftwareWalletKind;
  indexes: number[];
  ciphertext: string;
}

function checkIndexes(kind: SoftwareWalletKind, indexes: unknown): number[] {
  if (!Array.isArray(indexes) || !indexes.length || indexes.length > MAX_WALLET_QR_ACCOUNTS ||
      indexes.some(i => !Number.isInteger(i) || i < 0 || i > 0xffffffff) ||
      new Set(indexes).size !== indexes.length ||
      (kind !== 'seed' && (indexes.length !== 1 || indexes[0] !== 0))) {
    throw new Error('Invalid QR account indexes');
  }
  return [...indexes];
}

function checkKind(kind: unknown): SoftwareWalletKind {
  if (kind !== 'seed' && kind !== 'privateKey' && kind !== 'expandedKey') throw new Error('Invalid QR wallet type');
  return kind;
}

export function parseWalletQr(code: string): WalletQrTransfer {
  if (typeof code !== 'string' || !code.startsWith(WALLET_QR_PREFIX) || code.length > MAX_WALLET_QR_LENGTH) {
    throw new Error('Invalid wallet QR format');
  }
  const value = JSON.parse(code.slice(WALLET_QR_PREFIX.length));
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'ciphertext,indexes,kind') throw new Error('Invalid wallet QR envelope');
  const kind = checkKind(value.kind);
  const indexes = checkIndexes(kind, value.indexes);
  const ciphertext = requireEncryptedWalletCiphertext(value.ciphertext);
  if (!isModernWalletCiphertext(ciphertext)) throw new Error('Legacy QR encryption is not supported');
  return { kind, indexes, ciphertext };
}

export async function encodeWalletQr(secret: string, password: string, kind: SoftwareWalletKind, indexes: number[]): Promise<string> {
  kind = checkKind(kind);
  indexes = checkIndexes(kind, indexes);
  const ciphertext = await encryptWalletSecret(secret, password, kind, JSON.stringify(indexes));
  const code = WALLET_QR_PREFIX + JSON.stringify({ kind, indexes, ciphertext });
  parseWalletQr(code);
  return code;
}

export async function decryptWalletQr(code: string, password: string): Promise<{ transfer: WalletQrTransfer; secret: string }> {
  const transfer = parseWalletQr(code);
  const secret = await decryptWalletSecret(transfer.ciphertext, password, transfer.kind, JSON.stringify(transfer.indexes));
  return { transfer, secret };
}
