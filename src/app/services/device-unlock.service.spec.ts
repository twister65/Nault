import { expect, vi } from "vitest";
import { DeviceUnlockService, isWindowsWebDeviceUnlockDisabled } from './device-unlock.service';

// The browser performs the platform authenticator ceremony; these tests
// exercise only our local PRF-derived authenticated envelope and bindings.
class MockAuthenticatorUnlock extends DeviceUnlockService {
    prf = new Uint8Array(32).fill(11);
    credentialId = new Uint8Array(32).fill(17);
    available = true;
    authenticated = true;
    createProvidesPrf = true;
    getPrfOverride: Uint8Array<ArrayBuffer> | null | undefined;
    getCredentialCalls = 0;
    failGetOnCall = 0;

    async isSupported(): Promise<boolean> { return this.available; }
    protected async createCredential(): Promise<Credential | null> {
        return this.credential(this.createProvidesPrf ? this.prf : null);
    }
    protected async getCredential(): Promise<Credential | null> {
        this.getCredentialCalls++;
        if (!this.authenticated || this.getCredentialCalls === this.failGetOnCall) return null;
        return this.credential(this.getPrfOverride === undefined ? this.prf : this.getPrfOverride);
    }
    private credential(output: Uint8Array<ArrayBuffer> | null): Credential {
        const id = this.credentialId.slice().buffer;
        const extension = output
            ? { prf: { results: { first: output.slice().buffer } } }
            : { prf: {} };
        return {
            rawId: id, getClientExtensionResults: () => extension
        } as unknown as Credential;
    }
}

describe('WebAuthn PRF local device unlock', () => {
    it('blocks Windows browsers/PWAs but preserves Android, ChromeOS, Linux and macOS', () => {
        expect(isWindowsWebDeviceUnlockDisabled('Win32', 'Mozilla/5.0')).toBe(true);
        expect(isWindowsWebDeviceUnlockDisabled('Win64', 'Mozilla/5.0')).toBe(true);
        expect(isWindowsWebDeviceUnlockDisabled('Linux x86_64', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(true);
        expect(isWindowsWebDeviceUnlockDisabled('Linux armv8l', 'Mozilla/5.0 (Linux; Android 14; Pixel)')).toBe(false);
        expect(isWindowsWebDeviceUnlockDisabled('Linux x86_64', 'Mozilla/5.0 (X11; CrOS x86_64 16000.0.0)')).toBe(false);
        expect(isWindowsWebDeviceUnlockDisabled('MacIntel', 'Mozilla/5.0 (Macintosh)')).toBe(false);
    });

    it('does not probe platform authenticators on Windows, but checks capability on other platforms', async () => {
        const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32');
        const userAgent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
        const availability = vi.spyOn(PublicKeyCredential, 'isUserVerifyingPlatformAuthenticatorAvailable');
        try {
            const device = new DeviceUnlockService();
            availability.mockResolvedValue(true);
            expect(await device.isSupported()).toBe(false);
            expect(availability).not.toHaveBeenCalled();

            platform.mockReturnValue('Linux x86_64');
            userAgent.mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
            expect(await device.isSupported()).toBe(true);
            expect(availability).toHaveBeenCalledTimes(1);
            availability.mockResolvedValue(false);
            expect(await device.isSupported()).toBe(false);
            availability.mockRejectedValue(new Error('Platform authenticator unavailable'));
            expect(await device.isSupported()).toBe(false);
        } finally {
            availability.mockRestore();
            userAgent.mockRestore();
            platform.mockRestore();
        }
    });

    let service: MockAuthenticatorUnlock;
    beforeEach(() => {
        service = new MockAuthenticatorUnlock();
        service.remove('pow');
        service.remove('wallet');
    });
    afterEach(() => {
        service.remove('pow');
        service.remove('wallet');
    });

    it('requires a new get() assertion before saving PRF enrollment', async () => {
        await service.enroll('wallet', 'Verified wallet password', 'seed:wallet-v2');
        expect(service.getCredentialCalls).toBe(1);
        expect(service.has('wallet')).toBe(true);
        expect(await service.unlock('wallet', 'seed:wallet-v2')).toBe('Verified wallet password');
    });

    it('rejects Windows Hello get() failures after successful create() without persisting', async () => {
        service.authenticated = false; // create succeeds, new get fails
        await expect(service.enroll('wallet', 'Windows test password', 'seed:wallet-v2'))
            .rejects.toThrow('Device verification was not completed');
        expect(service.getCredentialCalls).toBe(1);
        expect(service.has('wallet')).toBe(false);
    });

    it('does not overwrite a previous enrollment if the validation assertion fails', async () => {
        await service.enroll('wallet', 'Old wallet password', 'seed:wallet-v2');
        const prior = localStorage.getItem('nault-device-unlock-prf-v1-wallet');
        service.failGetOnCall = service.getCredentialCalls + 1;
        await expect(service.enroll('wallet', 'New wallet password', 'seed:wallet-v2'))
            .rejects.toThrow('Device verification was not completed');
        expect(localStorage.getItem('nault-device-unlock-prf-v1-wallet')).toBe(prior);
        expect(await service.unlock('wallet', 'seed:wallet-v2')).toBe('Old wallet password');
    });

    it('refuses mismatched PRF keys between create() and get() without storing', async () => {
        service.getPrfOverride = new Uint8Array(32).fill(22);
        await expect(service.enroll('pow', 'PoW vault password', 'pow-salt-v2'))
            .rejects.toThrow('Device cannot reproduce secure PRF unlock');
        expect(service.has('pow')).toBe(false);
    });

    it('refuses a missing get() PRF result after a successful create()', async () => {
        service.getPrfOverride = null;
        await expect(service.enroll('pow', 'PoW vault password', 'pow-salt-v2'))
            .rejects.toThrow('Device does not support secure PRF unlock');
        expect(service.has('pow')).toBe(false);
    });

    it('verifies fallback PRF from get() with a second independent assertion', async () => {
        service.createProvidesPrf = false;
        await service.enroll('pow', 'PoW vault password', 'pow-salt-v2');
        expect(service.getCredentialCalls).toBe(2);
        expect(await service.unlock('pow', 'pow-salt-v2')).toBe('PoW vault password');
    });

    it('rejects an unavailable second assertion after create() returned no PRF', async () => {
        service.createProvidesPrf = false;
        service.failGetOnCall = 2;
        await expect(service.enroll('pow', 'PoW vault password', 'pow-salt-v2'))
            .rejects.toThrow('Device verification was not completed');
        expect(service.getCredentialCalls).toBe(2);
        expect(service.has('pow')).toBe(false);
    });

    it('stores only AES-GCM ciphertext and decrypts on a verified device', async () => {
        const password = 'Test vault password 1234';
        await service.enroll('pow', password, 'vault-salt-v2');
        const stored = localStorage.getItem('nault-device-unlock-prf-v1-pow') || '';
        expect(stored).not.toContain(password);
        expect(stored).not.toContain('vault-salt-v2');
        expect(JSON.parse(stored).v).toBe(1);
        expect(await service.unlock('pow', 'vault-salt-v2')).toBe(password);
    });

    it('separates wallet and PoW credentials and refuses changed ciphertext', async () => {
        await service.enroll('wallet', 'Correct wallet password', 'seed:encrypted-wallet-v2');
        await service.enroll('pow', 'Correct vault password', 'pow-salt-v2');
        expect(await service.unlock('wallet', 'seed:encrypted-wallet-v2')).toBe('Correct wallet password');
        expect(await service.unlock('pow', 'pow-salt-v2')).toBe('Correct vault password');
        await expect(service.unlock('wallet', 'seed:changed-after-password-rotation')).rejects.toThrow();
        await expect(service.unlock('pow', 'new-vault-salt')).rejects.toThrow();
    });

    it('rejects a missing/incorrect PRF and a cancelled device prompt', async () => {
        await service.enroll('wallet', 'Test software wallet password', 'wallet-cipher');
        service.prf.fill(12);
        await expect(service.unlock('wallet', 'wallet-cipher')).rejects.toThrow();
        service.authenticated = false;
        await expect(service.unlock('wallet', 'wallet-cipher')).rejects.toThrow();
        expect(service.has('wallet')).toBe(true); // password fallback remains available
    });

    it('refuses unsupported device auth without writing a record', async () => {
        service.available = false;
        await expect(service.enroll('pow', 'my vault password', 'vault')).rejects.toThrow();
        expect(service.has('pow')).toBe(false);
    });

    it('rejects malformed storage and does not leak another origin or purpose', async () => {
        localStorage.setItem('nault-device-unlock-prf-v1-wallet', '{"v":1,"id":"bad"}');
        expect(service.has('wallet')).toBe(false);
        await expect(service.unlock('wallet', 'anything')).rejects.toThrow();
        expect(service.has('pow')).toBe(false);
    });

    it('blocks enrollment and unlock for both purposes on Windows without deleting existing records', async () => {
        await service.enroll('wallet', 'Test wallet password', 'wallet-v2');
        await service.enroll('pow', 'Test vault password', 'vault-v2');
        const walletRecord = localStorage.getItem('nault-device-unlock-prf-v1-wallet');
        const powRecord = localStorage.getItem('nault-device-unlock-prf-v1-pow');
        expect(walletRecord).toBeTruthy();
        expect(powRecord).toBeTruthy();
        const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32');
        const userAgent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
        try {
            const windowsService = new DeviceUnlockService();
            const create = vi.spyOn(navigator.credentials, 'create');
            const get = vi.spyOn(navigator.credentials, 'get');
            try {
                expect(await windowsService.isSupported()).toBe(false);
                for (const [purpose, binding] of [['wallet', 'wallet-v2'], ['pow', 'vault-v2']] as const) {
                    await expect(windowsService.enroll(purpose, 'Another password', binding)).rejects.toThrow('Secure device unlock is not available');
                    await expect(windowsService.unlock(purpose, binding)).rejects.toThrow('Secure device unlock is not available');
                }
                expect(create).not.toHaveBeenCalled();
                expect(get).not.toHaveBeenCalled();
                expect(localStorage.getItem('nault-device-unlock-prf-v1-wallet')).toBe(walletRecord);
                expect(localStorage.getItem('nault-device-unlock-prf-v1-pow')).toBe(powRecord);
            } finally {
                get.mockRestore();
                create.mockRestore();
            }
        } finally {
            userAgent.mockRestore();
            platform.mockRestore();
        }
    });

    it('preserves existing encrypted enrollment across a compatible browser upgrade', async () => {
        await service.enroll('pow', 'vault passphrase', 'vault-v2');
        const stored = localStorage.getItem('nault-device-unlock-prf-v1-pow');
        expect(stored).toBeTruthy();

        // A restart or browser upgrade must not require enrollment again.
        const reloadedService = new MockAuthenticatorUnlock();
        expect(await reloadedService.unlock('pow', 'vault-v2')).toBe('vault passphrase');
        expect(localStorage.getItem('nault-device-unlock-prf-v1-pow')).toBe(stored);
    });

    it('removes only the requested per-purpose local enrollment', async () => {
        await service.enroll('pow', 'vault passphrase', 'vault-v2');
        await service.enroll('wallet', 'wallet passphrase', 'seed:wallet-v2');
        service.remove('pow');
        expect(service.has('pow')).toBe(false);
        expect(service.has('wallet')).toBe(true);
        expect(await service.unlock('wallet', 'seed:wallet-v2')).toBe('wallet passphrase');
    });
});

describe('Apple device unlock', () => {
    const id = 'A'.repeat(100);
    const output = 'A'.repeat(43);
    const bridge = vi.fn(async (_action: string) => ({ available: true, id, output }));
    class AppleUnlock extends DeviceUnlockService {
        protected nativeBridge() { return bridge; }
    }
    const service = new AppleUnlock();
    beforeEach(() => {
        bridge.mockClear();
        service.remove('wallet');
        service.remove('pow');
    });
    afterEach(() => {
        service.remove('wallet');
        service.remove('pow');
    });

    it('shares simultaneous startup probes and retries after a transient failure', async () => {
        bridge.mockRejectedValueOnce(new Error('Device unlock in progress'));
        const probe = () => Promise.all([service.isSupported(), service.isSupported()]);
        expect(await probe()).toEqual([false, false]);
        expect(await probe()).toEqual([true, true]);
        expect(bridge.mock.calls.map(call => call[0])).toEqual(['available', 'available']);
    });

    it('requires a protected read before saving and checks binding before reopening', async () => {
        await service.enroll('wallet', 'example', 'first');
        expect(bridge.mock.calls.map(call => call[0])).toEqual(['available', 'create', 'open']);
        await expect(service.unlock('wallet', 'other')).rejects.toThrow();
        expect(bridge).toHaveBeenCalledTimes(4);
        expect(await service.unlock('wallet', 'first')).toBe('example');
        expect(service.has('pow')).toBe(false);
    });

    it('refuses cancelled unlock and preserves the existing record', async () => {
        await service.enroll('wallet', 'example', 'first');
        bridge.mockResolvedValueOnce({ available: true, id, output })
            .mockRejectedValueOnce(new Error('Cancelled'));
        await expect(service.unlock('wallet', 'first')).rejects.toThrow();
        expect(service.has('wallet')).toBe(true);
        expect(await service.unlock('wallet', 'first')).toBe('example');
    });

    it('does not save after cancelled verification', async () => {
        bridge.mockResolvedValueOnce({ available: true, id, output })
            .mockResolvedValueOnce({ available: true, id, output })
            .mockRejectedValueOnce(new Error('Cancelled'));
        await expect(service.enroll('pow', 'example', 'vault')).rejects.toThrow();
        expect(service.has('pow')).toBe(false);
    });
});
