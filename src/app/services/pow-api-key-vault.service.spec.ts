import { expect } from "vitest";
import { TestBed } from '@angular/core/testing';
import { PoWApiKeyVaultService, PoWVaultUnlockError } from './pow-api-key-vault.service';

describe('PoWApiKeyVaultService encrypted local credentials', () => {
    let vault: PoWApiKeyVaultService;
    let original: string | null;
    let originalFailures: string | null;
    const keyName = 'nault-pow-provider-keys-v2';
    const deviceName = 'nault-device-unlock-prf-v1-pow';
    let originalDevice: string | null;
    const failuresName = 'nault-pow-provider-keys-v2-failed-attempts';
    const pass = 'a strong local PoW passphrase';
    beforeEach(() => {
        original = localStorage.getItem(keyName);
        originalDevice = localStorage.getItem(deviceName);
        localStorage.removeItem(deviceName);
        originalFailures = localStorage.getItem(failuresName);
        localStorage.removeItem(keyName);
        localStorage.removeItem(failuresName);
        TestBed.configureTestingModule({});
        vault = TestBed.inject(PoWApiKeyVaultService);
        vault.lock();
    });
    afterEach(() => {
        vault.lock();
        if (original === null)
            localStorage.removeItem(keyName);
        else
            localStorage.setItem(keyName, original);
        if (originalFailures === null)
            localStorage.removeItem(failuresName);
        else
            localStorage.setItem(failuresName, originalFailures);
        if (originalDevice === null)
            localStorage.removeItem(deviceName);
        else
            localStorage.setItem(deviceName, originalDevice);
    });
    it('erases only the encrypted PoW vault after exactly three consecutive bad passwords', async () => {
        const secret = 'NANO-TEST-KEY-98765432';
        await vault.saveKey('nano-to', secret, pass, 'My Nano key');
        vault.lock();
        const encrypted = localStorage.getItem(keyName);
        localStorage.setItem(deviceName, 'encrypted device wrapper placeholder');
        for (let attempt = 1; attempt <= 3; attempt++) {
            let error: unknown;
            try {
                await vault.unlock('definitely not the vault password');
            }
            catch (caught) {
                error = caught;
            }
            expect(error instanceof PoWVaultUnlockError).toBe(true);
            const failure = error as PoWVaultUnlockError;
            expect(failure.remainingAttempts).toBe(3 - attempt);
            expect(failure.erased).toBe(attempt === 3);
            expect(vault.isUnlocked).toBe(false);
            expect(vault.getAuthorizedHeaders('https://rpc.nano.to/')).toBeNull();
            if (attempt < 3) {
                expect(localStorage.getItem(keyName)).toBe(encrypted);
                expect(vault.getKeySummaries('nano-to').length).toBe(1);
                const stored = localStorage.getItem(failuresName) || '';
                expect(stored).not.toContain(pass);
                expect(stored).not.toContain(secret);
            }
        }
        expect(vault.hasVault).toBe(false);
        expect(localStorage.getItem(deviceName)).toBeNull();
        expect(vault.getKeySummaries()).toEqual([]);
        expect(localStorage.getItem(keyName)).toBeNull();
        expect(localStorage.getItem(failuresName)).toBeNull();
        await expect(vault.unlock(pass)).rejects.toThrow(); // Cannot recover erased keys.
    });

    it('persists the shared failed-unlock counter across sessions and resets after success', async () => {
        await vault.saveKey('nano-to', 'NANO-PERSIST-KEY-1234567', pass);
        vault.lock();
        let firstError: unknown;
        try {
            await vault.unlock('wrong password for vault');
        }
        catch (error) {
            firstError = error;
        }
        expect((firstError as PoWVaultUnlockError).remainingAttempts).toBe(2);
        // A new service instance simulates startup/reloading the PWA.
        const restartedVault = new PoWApiKeyVaultService();
        let secondError: unknown;
        try {
            await restartedVault.unlock('wrong again on restart');
        }
        catch (error) {
            secondError = error;
        }
        expect((secondError as PoWVaultUnlockError).remainingAttempts).toBe(1);
        expect(restartedVault.hasVault).toBe(true);
        await restartedVault.unlock(pass);
        expect(localStorage.getItem(failuresName)).toBeNull();
        restartedVault.lock();
        let afterSuccess: unknown;
        try {
            await restartedVault.unlock('wrong after success');
        }
        catch (error) {
            afterSuccess = error;
        }
        expect((afterSuccess as PoWVaultUnlockError).remainingAttempts).toBe(2);
        expect(restartedVault.hasVault).toBe(true);
    });

    it('does not count malformed vault storage as an incorrect password', async () => {
        await vault.saveKey('nano-to', 'NANO-ERROR-KEY-1234567', pass);
        const valid = localStorage.getItem(keyName)!;
        vault.lock();
        localStorage.setItem(keyName, '{"v":2,"salt":"corrupt"}');
        await expect(vault.unlock('wrong-password')).rejects.toThrow();
        expect(localStorage.getItem(failuresName)).toBeNull();
        expect(vault.hasVault).toBe(true);
        localStorage.setItem(keyName, valid);
        await vault.unlock(pass);
        expect(vault.isUnlocked).toBe(true);
    });

    it('removes the failed-unlock counter when clearing the vault', async () => {
        await vault.saveKey('nano-to', 'NANO-ERASE-KEY-1234567', pass);
        vault.lock();
        await expect(vault.unlock('wrong-password')).rejects.toThrow();
        expect(localStorage.getItem(failuresName)).toBeTruthy();
        vault.clearVault();
        expect(localStorage.getItem(failuresName)).toBeNull();
        expect(localStorage.getItem(keyName)).toBeNull();
        await vault.saveKey('nano-to', 'NANO-NEW-KEY-1234567', 'new vault password 123');
        expect(localStorage.getItem(failuresName)).toBeNull();
    });

    it('encrypts AES-GCM at rest and requires an explicit unlock after restart', async () => {
        const secret = 'nano-TEST-KEY-987654321';
        await vault.saveKey('nano-to', secret, pass);
        const encrypted = localStorage.getItem(keyName) || '';
        expect(encrypted).not.toContain(secret);
        expect(encrypted).not.toContain(pass);
        const parsed = JSON.parse(encrypted);
        expect(parsed.v).toBe(2);
        expect(parsed.salt).toBeTruthy();
        expect(parsed.iv).toBeTruthy();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + secret });
        vault.lock();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/')).toBeNull();
        await expect(vault.unlock('incorrect passphrase')).rejects.toThrow();
        expect(vault.isUnlocked).toBe(false);
        await vault.unlock(pass);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + secret });
        expect(vault.getAuthorizedHeaders('https://evil.example/')).toBeNull();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to.evil.example/')).toBeNull();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/?key=x')).toBeNull();
    });

    it('never sends Nano.to credentials to a different endpoint or accepts removed providers', async () => {
        await vault.saveKey('nano-to', 'nano-TEST-KEY-987654321', pass);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer nano-TEST-KEY-987654321' });
        expect(vault.getAuthorizedHeaders('https://rainstorm.city/api')).toBeNull();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/untrusted-endpoint')).toBeNull();
        expect(vault.getAuthorizedHeaders('http://rpc.nano.to/')).toBeNull();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/?key=secret')).toBeNull();
        await expect(vault.saveKey('unknown-provider' as any, 'FORBIDDEN-KEY-12345678', pass)).rejects.toThrow();
        expect(vault.getKeySummaries().map(key => key.provider)).toEqual(['nano-to']);
    });
    it('holds paid PoW until unlock/skip, without blocking public sources', async () => {
        await vault.saveKey('nano-to', 'nano-TEST-KEY-1234567', pass);
        vault.lock();
        vault.beginStartupUnlockDecision();
        let settled = false;
        const waiting = vault.waitForStartupUnlockDecision('https://rpc.nano.to/')
            .then(() => { settled = true; });
        await vault.waitForStartupUnlockDecision('https://twister32.changeip.net/pow');
        await Promise.resolve();
        expect(settled).toBe(false);
        await vault.unlock(pass);
        // Explicit resolution after successful unlock by the startup dialog.
        vault.resolveStartupUnlockDecision();
        await waiting;
        expect(settled).toBe(true);
        expect(vault.hasKey('nano-to')).toBe(true);
    });

    it('releases the paid PoW gate on Later and never stores a passphrase', async () => {
        await vault.saveKey('nano-to', 'nano-TEST-KEY-1234567', pass);
        vault.lock();
        vault.beginStartupUnlockDecision();
        let settled = false;
        const waiting = vault.waitForStartupUnlockDecision('https://rpc.nano.to/')
            .then(() => { settled = true; });
        await Promise.resolve();
        expect(settled).toBe(false);
        vault.resolveStartupUnlockDecision();
        await waiting;
        expect(settled).toBe(true);
        expect(vault.isUnlocked).toBe(false);
    });

    it('keeps two named Nano.to keys independently and persists the active selection', async () => {
        const first = 'nano-TEST-FIRST-KEY-98765';
        const second = 'nano-TEST-SECOND-KEY-54321';
        const firstId = await vault.saveKey('nano-to', first, pass, 'Main key');
        const secondId = await vault.saveKey('nano-to', second, pass, 'Test key');
        expect(firstId).not.toBe(secondId);
        expect(vault.getKeySummaries('nano-to').map(key => key.label))
            .toEqual(['Main key', 'Test key']);
        expect(vault.getKeySummaries('nano-to').filter(key => key.active).map(key => key.id))
            .toEqual([secondId]);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + second });

        vault.lock();
        const visible = vault.getKeySummaries();
        expect(visible.map(key => key.label)).toEqual(['Main key', 'Test key']);
        expect(JSON.stringify(visible)).not.toContain(first);
        expect(JSON.stringify(visible)).not.toContain(second);
        expect(localStorage.getItem(keyName)).not.toContain(first);
        expect(localStorage.getItem(keyName)).not.toContain(second);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/')).toBeNull();

        await vault.unlock(pass);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + second });
        await vault.activateKey('nano-to', firstId);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + first });
        vault.lock();
        await vault.unlock(pass);
        expect(vault.getKeySummaries('nano-to').find(key => key.active)?.id).toBe(firstId);
        await vault.removeKey('nano-to', pass, secondId);
        expect(vault.getKeySummaries('nano-to').map(key => key.label)).toEqual(['Main key']);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + first });
        expect(vault.hasVault).toBe(true);
        await vault.removeKey('nano-to', pass, firstId);
        expect(vault.hasVault).toBe(false);
        expect(vault.isUnlocked).toBe(false);
    });

    it('activates an existing Nano.to key without a new passphrase while unlocked', async () => {
        const first = 'NANO-ACTIVATION-KEY-11111111';
        const second = 'NANO-ACTIVATION-KEY-22222222';
        const firstId = await vault.saveKey('nano-to', first, pass, 'Primary');
        const secondId = await vault.saveKey('nano-to', second, '', 'Secondary');
        const previous = JSON.parse(localStorage.getItem(keyName)!);

        await vault.activateKey('nano-to', firstId);
        const updated = JSON.parse(localStorage.getItem(keyName)!);
        expect(vault.isUnlocked).toBe(true);
        expect(updated.salt).toBe(previous.salt);
        expect(updated.iv).not.toBe(previous.iv);
        expect(updated.data).not.toContain(first);
        expect(updated.data).not.toContain(second);
        expect(vault.getKeySummaries('nano-to').find(entry => entry.active)?.id).toBe(firstId);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + first });

        vault.lock();
        await expect(vault.activateKey('nano-to', secondId)).rejects.toThrow();
        expect(vault.isUnlocked).toBe(false);
        await vault.unlock(pass);
        expect(vault.getKeySummaries('nano-to').find(entry => entry.active)?.id).toBe(firstId);
        await vault.activateKey('nano-to', secondId);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + second });
    });

    it('preserves unlocked vault and encrypted keys if activation fails', async () => {
        const first = 'NANO-ACTIVATION-KEY-33333333';
        const id = await vault.saveKey('nano-to', first, pass, 'Primary');
        const before = localStorage.getItem(keyName);
        await expect(vault.activateKey('nano-to', 'unknown-id')).rejects.toThrow();
        expect(vault.isUnlocked).toBe(true);
        expect(localStorage.getItem(keyName)).toBe(before);
        expect(vault.getKeySummaries('nano-to').find(entry => entry.active)?.id).toBe(id);

        const modified = JSON.parse(before!);
        modified.metadata[0].label = 'Unexpected other-session update';
        localStorage.setItem(keyName, JSON.stringify(modified));
        await expect(vault.activateKey('nano-to', id)).rejects.toThrow();
        expect(vault.isUnlocked).toBe(true); // No implicit re-unlock or session loss.
        expect(localStorage.getItem(keyName)).toBe(JSON.stringify(modified));
    });

    it('deleting an active Nano.to key promotes a saved key of the same provider', async () => {
        const firstId = await vault.saveKey('nano-to', 'FIRST-NANO-KEY-123456', pass, 'First');
        const secondId = await vault.saveKey('nano-to', 'SECOND-NANO-KEY-123456', pass, 'Second');
        const thirdId = await vault.saveKey('nano-to', 'THIRD-NANO-KEY-123456', pass, 'Third');
        await vault.removeKey('nano-to', pass, thirdId);
        expect(vault.getKeySummaries('nano-to').find(key => key.active)?.id).toBe(firstId);
        expect(vault.getKeySummaries('nano-to').map(key => key.id)).toEqual([firstId, secondId]);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer FIRST-NANO-KEY-123456' });
    });
    it('deletes the active Nano.to key after unlocking without another key or passphrase', async () => {
        const firstId = await vault.saveKey('nano-to', 'NANO-FIRST-KEY-12345678', pass, 'Original');
        const activeId = await vault.saveKey('nano-to', 'NANO-ACTIVE-KEY-12345678', pass, 'Active');
        await vault.removeKey('nano-to', null, activeId);
        expect(vault.isUnlocked).toBe(true);
        expect(vault.getKeySummaries('nano-to')).toEqual([
            { id: firstId, provider: 'nano-to', label: 'Original', active: true }
        ]);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer NANO-FIRST-KEY-12345678' });
        expect(localStorage.getItem(keyName)).not.toContain('NANO-FIRST-KEY-12345678');
        vault.lock();
        await vault.unlock(pass);
        expect(vault.getKeySummaries('nano-to').find(key => key.active)?.id).toBe(firstId);
        await vault.removeKey('nano-to', null, firstId);
        expect(vault.hasVault).toBe(false);
    });
    it('deleting the last key after unlocking destroys the encrypted vault', async () => {
        const id = await vault.saveKey('nano-to', 'ONE-NANO-KEY-12345678', pass, 'Last');
        await vault.removeKey('nano-to', null, id);
        expect(vault.hasVault).toBe(false);
        expect(vault.isUnlocked).toBe(false);
        expect(localStorage.getItem(keyName)).toBeNull();
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/')).toBeNull();
    });

    it('requires unlock for a passphrase-free delete and detects concurrent vault changes', async () => {
        const id = await vault.saveKey('nano-to', 'NANO-KEY-123456789', pass, 'First');
        vault.lock();
        await expect(vault.removeKey('nano-to', null, id)).rejects.toThrow();
        await vault.unlock(pass);
        const original = localStorage.getItem(keyName)!;
        const modified = JSON.parse(original);
        modified.metadata[0].label = 'Changed in another tab';
        localStorage.setItem(keyName, JSON.stringify(modified));
        await expect(vault.removeKey('nano-to', null, id)).rejects.toThrow();
        expect(localStorage.getItem(keyName)).toBe(JSON.stringify(modified));
    });

    it('rejects altered cleartext key labels without releasing decrypted secrets', async () => {
        await vault.saveKey('nano-to', 'TEST-NANO-KEY-12345678', pass, 'Original');
        const stored = JSON.parse(localStorage.getItem(keyName) || '{}');
        stored.metadata[0].label = 'Malicious';
        localStorage.setItem(keyName, JSON.stringify(stored));
        vault.lock();
        await expect(vault.unlock(pass)).rejects.toThrow();
        expect(vault.isUnlocked).toBe(false);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/')).toBeNull();
    });

    it('does not accidentally delete every key for a provider when a key ID is omitted', async () => {
        await vault.saveKey('nano-to', 'NANO-KEY-A-123456789', pass, 'A');
        await vault.saveKey('nano-to', 'NANO-KEY-B-123456789', pass, 'B');
        await expect(vault.removeKey('nano-to', pass)).rejects.toThrow();
        expect(vault.getKeySummaries('nano-to').length).toBe(2);
        expect(vault.hasVault).toBe(true);
    });


    it('clears encrypted Nano.to keys, labels and in-memory credentials without a passphrase', async () => {
        const first = await vault.saveKey('nano-to', 'TEST-KEY-ONE-12345678', pass, 'Testing');
        await vault.saveKey('nano-to', 'TEST-KEY-TWO-12345678', pass, 'Another');
        expect(vault.hasVault).toBe(true);
        expect(vault.isUnlocked).toBe(true);
        expect(vault.getKeySummaries().length).toBe(2);
        expect(first).toBeTruthy();
        vault.clearVault();
        expect(localStorage.getItem(keyName)).toBeNull();
        expect(vault.hasVault).toBe(false);
        expect(vault.isUnlocked).toBe(false);
        expect(vault.getKeySummaries()).toEqual([]);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/')).toBeNull();
        await expect(vault.unlock(pass)).rejects.toThrow();
    });
    it('deletes a locked vault and releases the pending paid-PoW startup decision', async () => {
        await vault.saveKey('nano-to', 'TEST-KEY-ONE-12345678', pass, 'Testing');
        vault.lock();
        vault.beginStartupUnlockDecision();
        let released = false;
        const waiting = vault.waitForStartupUnlockDecision('https://rpc.nano.to/')
            .then(() => { released = true; });
        await Promise.resolve();
        expect(released).toBe(false);
        vault.clearVault();
        await waiting;
        expect(released).toBe(true);
        expect(localStorage.getItem(keyName)).toBeNull();
        expect(vault.getKeySummaries()).toEqual([]);
    });
    it('adds a key to an unlocked vault without re-entering or changing its passphrase', async () => {
        const first = 'NANO-FIRST-SECRET-KEY-123';
        const second = 'NANO-SECOND-SECRET-KEY-456';
        const firstId = await vault.saveKey('nano-to', first, pass, 'Primary');
        const original = JSON.parse(localStorage.getItem(keyName)!);
        const secondId = await vault.saveKey('nano-to', second, '', 'Secondary');
        // A stray value in the passphrase field must not rekey or lock an
        // authenticated session while another API key is being added.
        const third = 'NANO-THIRD-SECRET-KEY-789';
        const thirdId = await vault.saveKey('nano-to', third, 'a different unused passphrase', 'Third');
        const updated = JSON.parse(localStorage.getItem(keyName)!);

        expect(vault.isUnlocked).toBe(true);
        expect(updated.salt).toBe(original.salt); // No silent passphrase change.
        expect(updated.iv).not.toBe(original.iv); // Unique AES-GCM IV on re-seal.
        expect(JSON.stringify(updated)).not.toContain(first);
        expect(JSON.stringify(updated)).not.toContain(second);
        expect(JSON.stringify(updated)).not.toContain(third);
        expect(vault.getKeySummaries('nano-to').map(entry => entry.id))
            .toEqual([firstId, secondId, thirdId]);
        expect(vault.getKeySummaries('nano-to').find(entry => entry.active)?.id).toBe(thirdId);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + third });

        vault.lock();
        await vault.unlock(pass);
        expect(vault.getKeySummaries('nano-to').map(entry => entry.label))
            .toEqual(['Primary', 'Secondary', 'Third']);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer ' + third });
    });

    it('keeps a decrypted vault open after invalid key entries or duplicate labels', async () => {
        await vault.saveKey('nano-to', 'NANO-EXISTING-KEY-123456', pass, 'Primary');
        const before = localStorage.getItem(keyName);

        await expect(vault.saveKey('nano-to', 'too-short', '', 'Primary')).rejects.toThrow(); // Duplicate label, not a password prompt.
        await expect(vault.saveKey('nano-to', 'bad', '', 'Invalid')).rejects.toThrow(); // Invalid API key must not lock the session.
        expect(vault.isUnlocked).toBe(true);
        expect(localStorage.getItem(keyName)).toBe(before);
        expect(vault.getAuthorizedHeaders('https://rpc.nano.to/'))
            .toEqual({ Authorization: 'Bearer NANO-EXISTING-KEY-123456' });
    });

    it('requires unlocking an existing vault before adding another key', async () => {
        await expect(vault.saveKey('nano-to', 'NANO-NEW-KEY-12345678', 'short')).rejects.toThrow();
        await vault.saveKey('nano-to', 'NANO-EXISTING-KEY-123456', pass, 'Primary');
        const before = localStorage.getItem(keyName);
        vault.lock();

        await expect(vault.saveKey('nano-to', 'NANO-SECOND-KEY-123456', pass, 'Secondary')).rejects.toThrow(); // The add-key action never attempts an implicit unlock.
        expect(vault.isUnlocked).toBe(false);
        expect(localStorage.getItem(keyName)).toBe(before);

        await vault.unlock(pass);
        await vault.saveKey('nano-to', 'NANO-SECOND-KEY-123456', '', 'Secondary');
        expect(vault.isUnlocked).toBe(true);
        expect(vault.getKeySummaries('nano-to').map(entry => entry.label))
            .toEqual(['Primary', 'Secondary']);
    });
});
