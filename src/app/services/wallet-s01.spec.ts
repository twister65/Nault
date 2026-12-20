import { expect, vi } from "vitest";
import * as CryptoJS from "crypto-js";
import { BehaviorSubject } from 'rxjs';
import { WalletService } from './wallet.service';
import { isModernWalletCiphertext } from './wallet-encryption';

describe('S-01 WalletService persistence', () => {
    const sample = '0'.repeat(64);
    const pass = 'long testing passphrase';
    let service: any;
    const key = 's01-unit-test';
    const deviceKey = 'nault-device-unlock-prf-v1-wallet';
    let originalDevice: string | null;

    beforeEach(() => {
        originalDevice = localStorage.getItem(deviceKey);
        localStorage.removeItem(deviceKey);
        service = Object.create(WalletService.prototype) as any;
        service.storeKey = key;
        service.wallet = {
            type: 'seed', seed: sample, locked: false, password: '',
            accounts: [], selectedAccount: null, locked$: new BehaviorSubject(false)
        };
        service.appSettings = { settings: { walletStore: 'localStorage' } };
    });

    afterEach(() => {
        localStorage.removeItem(key);
        if (originalDevice === null)
            localStorage.removeItem(deviceKey);
        else
            localStorage.setItem(deviceKey, originalDevice);
    });

    it('does not persist plaintext before encryption', () => {
        service.saveWalletExport();
        expect(localStorage.getItem(key)).toBeNull();
        expect(() => service.generateWalletExport()).toThrow();
    });

    it('stores only authenticated ciphertext after password setup', async () => {
        await service.setSoftwareWalletPassword(pass);
        const exported = service.generateWalletExport();
        expect(isModernWalletCiphertext(exported.ciphertext)).toBe(true);
        expect(exported.ciphertext).not.toBe(sample);
        expect(JSON.parse(localStorage.getItem(key) as string).ciphertext).toBe(exported.ciphertext);
        expect(service.lockWallet()).toBe(true);
        expect(service.wallet.seed).toBe(exported.ciphertext);
    });

    it('preserves the old ciphertext when the new password is weak', async () => {
        await service.setSoftwareWalletPassword(pass);
        const before = localStorage.getItem(key);
        await expect(service.setSoftwareWalletPassword('short')).rejects.toThrow();
        expect(localStorage.getItem(key)).toBe(before);
    });

    it('invalidates local device enrollment on password rotation and wallet removal', async () => {
        await service.setSoftwareWalletPassword(pass);
        localStorage.setItem(deviceKey, 'encrypted device wrapper placeholder');
        await service.setSoftwareWalletPassword('different strong password for rotation');
        expect(localStorage.getItem(deviceKey)).toBeNull();
        localStorage.setItem(deviceKey, 'another encrypted device wrapper');
        service.removeWalletData();
        expect(localStorage.getItem(deviceKey)).toBeNull();
    });

    it('does not redirect a v2 QR to an incompatible upstream app', async () => {
        await service.setSoftwareWalletPassword(pass);
        const currentIsPublicHttps = window.location.protocol === 'https:' &&
            !!window.location.hostname &&
            window.location.hostname !== 'localhost' &&
            window.location.hostname !== '127.0.0.1';
        expect(service.canExportWalletQr()).toBe(currentIsPublicHttps);
        if (currentIsPublicHttps) {
            expect(service.generateExportUrl()).toContain(window.location.origin + '/import-wallet#');
            expect(service.generateExportUrl()).not.toContain('https://nault.cc/import-wallet#');
        }
        else {
            expect(() => service.generateExportUrl()).toThrow();
            // JSON is still usable regardless of origin.
            expect(service.generateExportData().seed).toBe(service.walletCiphertext);
        }
    });

    it('keeps the historical CryptoJS QR destination for compatible v1 backups', () => {
        // A salted OpenSSL/CryptoJS fixture is sufficient for this routing test.
        service.walletCiphertext = 'U2FsdGVkX1' + 'A'.repeat(55);
        expect(service.canExportWalletQr()).toBe(true);
        expect(service.generateExportUrl()).toContain('https://nault.cc/import-wallet#');
    });
});

describe('Mandatory legacy migration', () => {
    const original = 'old fictional password';
    const replacement = 'new fictional password';
    const sample = '01'.repeat(32);
    const storeKey = 'legacy-migration-test';
    const ciphertext = CryptoJS.AES.encrypt(sample, original).toString();

    function locked(type = 'seed') {
        localStorage.setItem(storeKey, ciphertext);
        return Object.assign(Object.create(WalletService.prototype), {
            storeKey, walletCiphertext: ciphertext,
            wallet: { type, seed: ciphertext, locked: true, locked$: new BehaviorSubject(true),
                password: '', accounts: [{ index: 7, id: 'public-test-account' }] },
            util: { hex: { toUint8: () => new Uint8Array(32) }, account: {
                generateAccountSecretKeyBytes: () => new Uint8Array(32),
                generateAccountKeyPair: () => ({}) } },
            appSettings: { settings: { walletStore: 'localStorage' } },
            notifications: { removeNotification: vi.fn() }, processPendingBlocks: vi.fn(),
        });
    }
    afterEach(() => localStorage.removeItem(storeKey));

    it('never unlocks v1 on bypass, reuse, weak password, wrong credentials or cancellation', async () => {
        const service = locked();
        for (const candidate of [undefined, original, 'short']) {
            expect(await service.unlockWallet(original, candidate)).toBe(false);
        }
        expect(await service.unlockWallet('wrong', replacement)).toBe(false);
        expect(await service.unlockWallet(original, replacement, () => false)).toBe(false);
        expect(service.wallet.locked).toBe(true);
        expect(localStorage.getItem(storeKey)).toBe(ciphertext);
        expect(service.processPendingBlocks).not.toHaveBeenCalled();
    });

    it('leaves ciphertext and session intact on storage failure', async () => {
        const service = locked();
        const spy = vi.spyOn(service, 'commitSoftwareBackup').mockImplementation(() => { throw new Error('quota'); });
        try { await expect(service.unlockWallet(original, replacement)).rejects.toThrow(); }
        finally { spy.mockRestore(); }
        expect(service.wallet.locked).toBe(true);
        expect(service.wallet.seed).toBe(ciphertext);
        expect(service.walletCiphertext).toBe(ciphertext);
        expect(localStorage.getItem(storeKey)).toBe(ciphertext);
    });

    for (const kind of ['seed', 'privateKey', 'expandedKey']) {
        it('commits v2 before unlocking ' + kind + ' and requires only the new password afterwards', async () => {
            const service = locked(kind);
            let atUnlock = '';
            service.wallet.locked$.subscribe((value: boolean) => {
                if (!value) atUnlock = JSON.parse(localStorage.getItem(storeKey)!).ciphertext;
            });
            expect(await service.unlockWallet(original, replacement)).toBe(true);
            expect(atUnlock).toMatch(/^nault:v2:/);
            expect(service.wallet.seed).toBe(sample);
            expect(service.wallet.password).toBe(replacement);
            expect(JSON.parse(localStorage.getItem(storeKey)!).accounts[0].index).toBe(7);
            expect(service.lockWallet()).toBe(true);
            expect(await service.unlockWallet(original)).toBe(false);
            expect(await service.unlockWallet(replacement)).toBe(true);
        });
    }
});
