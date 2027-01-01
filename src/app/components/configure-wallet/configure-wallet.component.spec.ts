import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { Router } from '@angular/router';
import { entropyToMnemonic } from '../../services/bip39-browser';
import { environment } from 'environments/environment';
import { QrCameraAvailabilityService } from '../../services/qr-camera-availability.service';

import { ConfigureWalletComponent } from './configure-wallet.component';

describe('ConfigureWalletComponent', () => {
    let component: ConfigureWalletComponent;
    let fixture: ComponentFixture<ConfigureWalletComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        vi.spyOn(TestBed.inject(Router), 'getCurrentNavigation').mockReturnValue({ extras: {} } as any);
        fixture = TestBed.createComponent(ConfigureWalletComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('opens the dedicated encrypted QR route only from the file panel on both Desktop and web with video hardware', async () => {
        const original = environment.desktop;
        const camera = TestBed.inject(QrCameraAvailabilityService);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        try {
            environment.desktop = false;
            component.setPanel(component.panels.import);
            component.selectedImportOption = 'file';
            await component.openWalletQr();
            expect(navigate).not.toHaveBeenCalled();
            await camera.refresh({ enumerateDevices: async () => [{ kind: 'videoinput' } as MediaDeviceInfo] } as unknown as MediaDevices);
            component.selectedImportOption = 'seed';
            await component.openWalletQr();
            expect(navigate).not.toHaveBeenCalled();
            component.selectedImportOption = 'file';
            await component.openWalletQr();
            expect(navigate).toHaveBeenCalledWith(['qr-scan', 'wallet']);
            environment.desktop = true;
            expect(component.canScanImportQr).toBe(true);
            navigate.mockClear();
            await component.openWalletQr();
            expect(navigate).toHaveBeenCalledWith(['qr-scan', 'wallet']);
            await camera.refresh({ enumerateDevices: async () => [] } as unknown as MediaDevices);
            expect(component.canScanImportQr).toBe(false);
        } finally {
            environment.desktop = original;
            camera.stop();
        }
    });

    it('returns to the file import panel after cancelling the camera', () => {
        vi.mocked(TestBed.inject(Router).getCurrentNavigation).mockReturnValue({ extras: { state: { walletQrReturn: true } } } as any);
        const returned = TestBed.createComponent(ConfigureWalletComponent).componentInstance;
        expect(returned.activePanel).toBe(returned.panels.import);
        expect(returned.selectedImportOption).toBe('file');
    });

    it('remasks recovery fields on navigation without a raw-secret QR import path', () => {
        component.maskSecret = false;
        component.maskMnemonic = false;
        component.setPanel(component.panels.import);
        expect(component.maskSecret).toBe(true);
        expect(component.maskMnemonic).toBe(true);
    });

    it('checks exact hexadecimal lengths and rejects invalid characters in every secret field', () => {
        for (const [model, valid] of [
            ['importSeedModel', 'seedValid'],
            ['importPrivateKeyModel', 'privateKeyValid'],
            ['importExpandedKeyModel', 'expandedKeyValid'],
        ] as const) {
            for (const value of ['', 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), 'a'.repeat(32) + ' ' + 'a'.repeat(31)]) {
                component[model] = value;
                expect(component[valid]).toBe(false);
            }
            component[model] = '  ' + 'aB09'.repeat(16) + ' ';
            expect(component[valid]).toBe(true);
        }
        component.importSeedModel = 'a'.repeat(128);
        expect(component.seedValid).toBe(false);
        component.importExpandedKeyModel = 'a'.repeat(128);
        expect(component.expandedKeyValid).toBe(true);
        component.importExpandedKeyModel = 'a'.repeat(64) + 'g'.repeat(64);
        expect(component.expandedKeyValid).toBe(false);
    });

    it('validates Nano word count, dictionary and checksum while rejecting stale results', async () => {
        const phrase = await entropyToMnemonic('00'.repeat(32)); // public test vector only
        component.importSeedMnemonicModel = phrase.split(' ').slice(0, 23).join(' ');
        expect(component.nanoWordCount).toBe(23);
        expect(component.nanoMnemonicStatus).toBe('invalid');
        component.importSeedMnemonicModel = phrase + ' abandon';
        expect(component.nanoMnemonicStatus).toBe('invalid');
        component.importSeedMnemonicModel = 'notaword ' + phrase.split(' ').slice(1).join(' ');
        await vi.waitFor(() => expect(component.nanoMnemonicStatus).toBe('invalid'));
        component.importSeedMnemonicModel = Array(24).fill('abandon').join(' ');
        await vi.waitFor(() => expect(component.nanoMnemonicStatus).toBe('invalid'));
        component.importSeedMnemonicModel = phrase.replace(/ /g, '\n  ').toUpperCase();
        expect(component.nanoWordCount).toBe(24);
        await vi.waitFor(() => expect(component.nanoMnemonicStatus).toBe('valid'));
        component.importSeedMnemonicModel = phrase;
        component.importSeedMnemonicModel = '';
        await Promise.resolve();
        expect(component.nanoMnemonicStatus).toBe('idle');
    });

    it('keeps the supported BIP39 lengths without accepting them as native Nano phrases', async () => {
        for (const bytes of [16, 20, 24, 28, 32]) {
            const phrase = await entropyToMnemonic('00'.repeat(bytes));
            component.importSeedBip39MnemonicModel = phrase;
            await vi.waitFor(() => expect(component.bip39MnemonicStatus).toBe('valid'));
            if (bytes !== 32) {
                component.importSeedMnemonicModel = phrase;
                expect(component.nanoMnemonicStatus).toBe('invalid');
            }
        }
        component.importSeedBip39MnemonicModel = 'abandon';
        expect(component.bip39MnemonicStatus).toBe('invalid');
    });

    it('preserves word boundaries when hiding multiline mnemonic input', () => {
        component.importSeedMnemonicModel = 'fictional\ntest   words';
        component.setMnemonicMask(true);
        expect(component.importSeedMnemonicModel).toBe('fictional test words');
        expect(component.maskMnemonic).toBe(true);
    });

    it('completes secure wallet creation before attempting an unavailable RPC refresh', async () => {
        const stages: string[] = [];
        component.hasConfirmedBackup = true;
        component.encryptedBackup = 'fixture-encrypted-backup';
        component.backupDownloadStarted = true;
        vi.spyOn(component.walletService, 'importPortableWalletQr').mockImplementation(async () => {
            stages.push('commit');
        });
        vi.spyOn(component, 'saveNewWallet').mockImplementation(() => {
            stages.push('success');
        });
        const rpc = vi.spyOn(component.walletService, 'reloadBalances').mockImplementation(async () => {
            stages.push('rpc-refresh');
            throw new Error('RPC offline');
        });
        vi.spyOn((component as any).notifications, 'sendWarning').mockImplementation(() => {});

        await component.confirmNewSeed();
        expect(stages.slice(0, 3)).toEqual(['commit', 'success', 'rpc-refresh']);
        expect(component.activePanel).toBe(component.panels.final);
        expect(component.creatingNewWallet).toBe(false);
        expect(component.encryptedBackup).toBe('');
        await Promise.resolve();
        await Promise.resolve();
        expect(rpc).toHaveBeenCalledTimes(1);
    });

    it('discards the failed backup and requires a fresh confirmation without publishing it', async () => {
        component.hasConfirmedBackup = true;
        component.encryptedBackup = 'fixture-encrypted-backup';
        component.backupDownloadStarted = true;
        component.newPassword = 'fictional test password';
        vi.spyOn(component.walletService, 'importPortableWalletQr').mockRejectedValue(new Error('quota'));
        vi.spyOn((component as any).notifications, 'sendError').mockImplementation(() => {});
        const success = vi.spyOn(component, 'saveNewWallet');
        const refresh = vi.spyOn(component.walletService, 'reloadBalances');
        await component.confirmNewSeed();
        expect(success).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
        expect(component.activePanel).toBe(component.panels.landing);
        expect(component.hasConfirmedBackup).toBe(false);
        expect(component.backupDownloadStarted).toBe(false);
        expect(component.newPassword + component.encryptedBackup).toBe('');
    });

    it('refuses to create a wallet before a backup download and explicit confirmation', async () => {
        component.encryptedBackup = 'fixture-encrypted-backup';
        component.hasConfirmedBackup = true;
        const commit = vi.spyOn(component.walletService, 'importPortableWalletQr');
        vi.spyOn((component as any).notifications, 'sendWarning').mockImplementation(() => {});
        await component.confirmNewSeed();
        expect(commit).not.toHaveBeenCalled();
    });

    it('clears external recovery inputs when returning to the landing panel', () => {
        component.importSeedModel = 'ab'.repeat(32);
        component.importSeedMnemonicModel = 'fictional words';
        component.importPrivateKeyModel = 'cd'.repeat(32);
        component.setPanel(component.panels.landing);
        expect(component.importSeedModel + component.importSeedMnemonicModel + component.importPrivateKeyModel).toBe('');
    });

    it('does not perform a second encrypted save when notifying wallet creation', () => {
        const save = vi.spyOn(component.walletService, 'saveWalletExport');
        const announce = vi.spyOn(component.walletService, 'informNewWallet').mockImplementation(() => {});
        vi.spyOn((component as any).notifications, 'sendSuccess').mockImplementation(() => {});
        component.saveNewWallet();
        expect(save).not.toHaveBeenCalled();
        expect(announce).toHaveBeenCalledTimes(1);
    });

    it('ignores a second create click while the first encrypted write is pending', async () => {
        component.hasConfirmedBackup = true;
        component.encryptedBackup = 'fixture-encrypted-backup';
        component.backupDownloadStarted = true;
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        const create = vi.spyOn(component.walletService, 'importPortableWalletQr')
            .mockImplementation(async () => {
                await pending;
            });

        vi.spyOn(component, 'saveNewWallet').mockImplementation(() => {});
        vi.spyOn(component.walletService, 'reloadBalances').mockResolvedValue(undefined);

        const first = component.confirmNewSeed();
        await component.confirmNewSeed();
        expect(create).toHaveBeenCalledTimes(1);
        expect(component.creatingNewWallet).toBe(true);
        release();
        await first;
        expect(component.creatingNewWallet).toBe(false);
    });
});
