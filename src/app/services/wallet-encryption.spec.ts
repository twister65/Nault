import { expect, vi } from "vitest";
import * as CryptoJS from 'crypto-js';
import { encryptWalletSecret, decryptWalletSecret, isLegacyWalletCiphertext, isModernWalletCiphertext, isStrongWalletPassword, isV3WalletCiphertext, requireEncryptedWalletCiphertext } from './wallet-encryption';

import { fixturePassword, fixtureSecret, fixtureV2, fixtureV3 } from './wallet-encryption-fixtures';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe('S-01: authenticated software wallet backup format', () => {
    const seed = '0123456789ABCDEF'.repeat(4);
    const password = 'long test passphrase 2026';

    it('encrypts seeds without exposing their plaintext or password and round-trips', async () => {
        const cipher = await encryptWalletSecret(seed, password, 'seed');
        expect(isModernWalletCiphertext(cipher)).toBe(true);
        expect(isV3WalletCiphertext(cipher)).toBe(true);
        expect(cipher).not.toContain(seed);
        expect(cipher).not.toContain(password);
        expect(await decryptWalletSecret(cipher, password, 'seed')).toBe(seed);
    });

    it('reads independently generated native v2 and Argon2id v3 known-answer fixtures', async () => {
        expect(await decryptWalletSecret(fixtureV2, fixturePassword, 'seed')).toBe(fixtureSecret);
        expect(await decryptWalletSecret(fixtureV3, fixturePassword, 'seed')).toBe(fixtureSecret);
    });

    it('rejects hostile v3 KDF parameters before allocating memory', () => {
        const original = JSON.parse(atob(fixtureV3.slice('nault:v3:'.length)));
        for (const change of [{memoryKiB: 2147483648}, {passes: 100000}, {parallelism: 0}, {argonVersion: 16}, {v: 2}, {kdf: 'PBKDF2-SHA256'}, {extra: true}]) {
            const invalid = 'nault:v3:' + btoa(JSON.stringify({...original, ...change}));
            expect(() => requireEncryptedWalletCiphertext(invalid)).toThrow();
        }
    });

    it('uses fresh salts and IVs even for identical inputs', async () => {
        const a = await encryptWalletSecret(seed, password, 'seed');
        const b = await encryptWalletSecret(seed, password, 'seed');
        expect(a).not.toEqual(b);
    });

    it('rejects an incorrect password, tampering, and a changed wallet type', async () => {
        const cipher = await encryptWalletSecret(seed, password, 'seed');
        await expect(decryptWalletSecret(cipher, 'another secure passphrase', 'seed')).rejects.toThrow();
        await expect(decryptWalletSecret(cipher, password, 'privateKey')).rejects.toThrow();
        // Corrupt the authenticated payload without changing its shape.
        const altered = cipher.slice(0, -3) + (cipher.at(-3) === 'A' ? 'B' : 'A') + cipher.slice(-2);
        await expect(decryptWalletSecret(altered, password, 'seed')).rejects.toThrow();
    });

    it('reads original CryptoJS/OpenSSL backups without rewriting them', async () => {
        const oldCipher = CryptoJS.AES.encrypt(seed, 'old-pass').toString();
        expect(isLegacyWalletCiphertext(oldCipher)).toBe(true);
        expect(await decryptWalletSecret(oldCipher, 'old-pass', 'seed')).toBe(seed);
        await expect(decryptWalletSecret(oldCipher, 'incorrect', 'seed')).rejects.toThrow();
    });

    it('does not accept an unknown version, plaintext or malformed data', async () => {
        await expect(decryptWalletSecret('nault:v3:AAAA', password, 'seed')).rejects.toThrow();
        await expect(decryptWalletSecret(seed, password, 'seed')).rejects.toThrow();
        await expect(decryptWalletSecret('nault:v2:@@@@', password, 'seed')).rejects.toThrow();
    });

    it('enforces minimum passphrase strength for all new writes', async () => {
        expect(isStrongWalletPassword('hello1')).toBe(false);
        expect(isStrongWalletPassword('                 ')).toBe(false);
        expect(isStrongWalletPassword(password)).toBe(true);
        await expect(encryptWalletSecret(seed, '', 'seed')).rejects.toThrow();
        await expect(encryptWalletSecret(seed, 'short1', 'seed')).rejects.toThrow();
    });
});
