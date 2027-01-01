import { expect, vi } from 'vitest';
import { decryptWalletQr, encodeWalletQr, parseWalletQr, WALLET_QR_PREFIX } from './wallet-qr-transfer';
import { decryptWalletSecret, encryptWalletSecret } from './wallet-encryption';

import { fixturePassword, fixtureSecret, fixtureV2Transfer } from './wallet-encryption-fixtures';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe('Portable encrypted wallet QR', () => {
  const seed = '00'.repeat(32); // public test vector, never use for funds
  const password = 'Disposable QR test password 2026';
  let code: string;

  beforeAll(async () => {
    code = await encodeWalletQr(seed, password, 'seed', [0, 7, 42]);
  });

  it('reads the original PBKDF2 transfer format', async () => {
    const code = WALLET_QR_PREFIX + JSON.stringify({ kind: 'seed', indexes: [0, 7], ciphertext: fixtureV2Transfer });
    expect((await decryptWalletQr(code, fixturePassword)).secret).toBe(fixtureSecret);
  });

  it('authenticates the secret, wallet kind and all account indexes', async () => {
    expect(code.startsWith(WALLET_QR_PREFIX)).toBe(true);
    expect(code).not.toContain(seed);
    expect(code).not.toContain(password);
    expect(code).not.toContain('https://');
    const result = await decryptWalletQr(code, password);
    expect(result.secret).toBe(seed);
    expect(result.transfer.indexes).toEqual([0, 7, 42]);
    await expect(decryptWalletQr(code, 'Incorrect test password')).rejects.toThrow();
    const altered = { ...parseWalletQr(code), indexes: [0, 8, 42] };
    await expect(decryptWalletQr(WALLET_QR_PREFIX + JSON.stringify(altered), password)).rejects.toThrow();
    const one = await encodeWalletQr(seed, password, 'seed', [0]);
    const wrongKind = { ...parseWalletQr(one), kind: 'privateKey' };
    await expect(decryptWalletQr(WALLET_QR_PREFIX + JSON.stringify(wrongKind), password)).rejects.toThrow();
  });

  it('separates transfer authentication from ordinary backup authentication', async () => {
    await expect(decryptWalletSecret(parseWalletQr(code).ciphertext, password, 'seed')).rejects.toThrow();
    const ordinary = await encryptWalletSecret(seed, password, 'seed');
    expect(await decryptWalletSecret(ordinary, password, 'seed')).toBe(seed);
    await expect(decryptWalletQr(WALLET_QR_PREFIX + JSON.stringify({ ...parseWalletQr(code), ciphertext: ordinary }), password)).rejects.toThrow();
  });

  it('rejects malformed, oversized, plaintext, ambiguous and out-of-range data before decryption', () => {
    const original = parseWalletQr(code);
    for (const value of [
      '', 'nault-wallet-qr:v2:{}', WALLET_QR_PREFIX + '{',
      WALLET_QR_PREFIX + 'x'.repeat(1801),
      ...[
        { ...original, ciphertext: seed },
        { ...original, ciphertext: 'U2FsdGVkX1' },
        { ...original, indexes: [] },
        { ...original, indexes: [0, 0] },
        { ...original, indexes: [-1] },
        { ...original, indexes: [4294967296] },
        { ...original, indexes: [1.5] },
        { ...original, indexes: ['0'] },
        { ...original, kind: 'ledger' },
        { ...original, kind: 'privateKey' },
        { ...original, extra: true },
      ].map(v => WALLET_QR_PREFIX + JSON.stringify(v))
    ]) expect(() => parseWalletQr(value)).toThrow();
  });
});
