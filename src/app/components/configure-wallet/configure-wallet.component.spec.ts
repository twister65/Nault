import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { Router } from '@angular/router';
import { entropyToMnemonic } from '../../services/bip39-browser';
import { environment } from 'environments/environment';
import { QrCameraAvailabilityService } from '../../services/qr-camera-availability.service';
import { QrModalService } from '../../services/qr-modal.service';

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

    it('only opens import scanners on web with detected video hardware, without a configured wallet', async () => {
        const original = environment.desktop;
        const camera = TestBed.inject(QrCameraAvailabilityService);
        const open = vi.spyOn(TestBed.inject(QrModalService), 'openQR').mockResolvedValue({
            reference: 'mnemo1', content: 'fictional test words'
        });
        try {
            environment.desktop = false;
            expect(component.maskMnemonic).toBe(true);
            expect(component.canScanImportQr).toBe(false);
            component.openQR('mnemo1', 'mnemonic');
            expect(open).not.toHaveBeenCalled();
            await camera.refresh({ enumerateDevices: async () => [{ kind: 'videoinput' } as MediaDeviceInfo] } as unknown as MediaDevices);
            expect(component.canScanImportQr).toBe(true);
            component.maskMnemonic = false;
            component.openQR('mnemo1', 'mnemonic');
            await Promise.resolve();
            expect(open).toHaveBeenCalledWith('mnemo1', 'mnemonic');
            expect(component.maskMnemonic).toBe(true);
            expect(component.importSeedMnemonicModel).toBe('fictional test words');
            environment.desktop = true;
            expect(component.showImportCamera).toBe(false);
            expect(component.canScanImportQr).toBe(false);
        } finally {
            environment.desktop = original;
            camera.stop();
        }
    });

    it('remasks seed and private-key fields on navigation and QR import', async () => {
        const original = environment.desktop;
        const camera = TestBed.inject(QrCameraAvailabilityService);
        const open = vi.spyOn(TestBed.inject(QrModalService), 'openQR').mockResolvedValue({
            reference: 'seed1', content: 'fictional test secret'
        });
        try {
            environment.desktop = false;
            expect(component.maskSecret).toBe(true);
            component.maskSecret = false;
            component.setPanel(component.panels.import);
            expect(component.maskSecret).toBe(true);
            await camera.refresh({ enumerateDevices: async () => [{ kind: 'videoinput' } as MediaDeviceInfo] } as unknown as MediaDevices);
            for (const [reference, model] of [
                ['seed1', 'importSeedModel'],
                ['priv1', 'importPrivateKeyModel'],
                ['expanded1', 'importExpandedKeyModel'],
            ] as const) {
                component.maskSecret = false;
                open.mockResolvedValue({ reference, content: 'fictional test secret' });
                component.openQR(reference, 'hash');
                await Promise.resolve();
                expect(component.maskSecret).toBe(true);
                expect(component[model]).toBe('fictional test secret');
            }
        } finally {
            environment.desktop = original;
            camera.stop();
        }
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
        component.newWalletSeed = '0123456789ABCDEF'.repeat(4);
        component.newWalletMnemonic = 'test mnemonic only';
        component.newWalletMnemonicLines = [['test']];
        vi.spyOn(component.walletService, 'createNewWallet').mockImplementation(async () => {
            stages.push('local-account');
            return component.newWalletSeed;
        });
        vi.spyOn(component, 'storePassword').mockImplementation(async () => {
            stages.push('encrypted-backup');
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
        expect(stages.slice(0, 3)).toEqual(['local-account', 'encrypted-backup', 'success']);
        expect(component.activePanel).toBe(component.panels.final);
        expect(component.creatingNewWallet).toBe(false);
        expect(component.newWalletSeed).toBe('');
        expect(component.newWalletMnemonic).toBe('');
        await Promise.resolve();
        await Promise.resolve();
        expect(rpc).toHaveBeenCalledTimes(1);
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
        component.newWalletSeed = '0123456789ABCDEF'.repeat(4);
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        const create = vi.spyOn(component.walletService, 'createNewWallet')
            .mockImplementation(async () => {
                await pending;
                return component.newWalletSeed;
            });
        vi.spyOn(component, 'storePassword').mockResolvedValue(undefined);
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
