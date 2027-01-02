import { expect, vi } from "vitest";
import { ConfigureWalletComponent } from './configure-wallet.component';
import { LedgerStatus } from '../../services/ledger.service';
import { WalletService } from '../../services/wallet.service';

describe('Use Ledger explicitly configures the attached device', () => {
    // Use real component methods and getters, while avoiding constructor I/O.
    // In particular, do not stub out the new locked-wallet guard.
    function componentFixture(fields: Record<string, any>): any {
        return Object.assign(Object.create(ConfigureWalletComponent.prototype), {
            destroyed: false,
            ledgerSetupInProgress: false,
            walletService: { isLocked: () => false }
        }, fields);
    }

    it('imports the attached Ledger when switching to USB even with a saved Ledger wallet', async () => {
        const enableBluetoothMode = vi.fn().mockName('enableBluetoothMode');
        const importLedgerWallet = vi.fn().mockName('importLedgerWallet').mockResolvedValue(undefined);
        const component: any = componentFixture({
            ledgerService: { isAndroidWeb: false, isDesktop: false, enableBluetoothMode,
                resetLedger: vi.fn().mockName('resetLedger'),
                ledgerStatus$: { next: vi.fn().mockName('next') } },
            ledger: { status: LedgerStatus.READY },
            importLedgerWallet
        });
        await ConfigureWalletComponent.prototype.connectLedgerByUsb.call(component);
        expect(enableBluetoothMode).toHaveBeenCalledWith(false);
        expect(importLedgerWallet).toHaveBeenCalledWith();
    });

    it('does not close the transport twice when changing Bluetooth to USB during setup', async () => {
        const resetLedger = vi.fn().mockName('resetLedger');
        const ledger = { status: LedgerStatus.READY };
        const component: any = componentFixture({
            ledger,
            ledgerService: {
                isAndroidWeb: false,
                isDesktop: false,
                transportMode: 'Bluetooth',
                enableBluetoothMode: vi.fn().mockName('enableBluetoothMode').mockImplementation(() => {
                    resetLedger(); // Already done inside LedgerService.enableBluetoothMode.
                }),
                resetLedger,
                ledgerStatus$: { next: vi.fn().mockName('next') },
            },
            importLedgerWallet: vi.fn().mockName('importLedgerWallet').mockResolvedValue(undefined)
        });

        await ConfigureWalletComponent.prototype.connectLedgerByUsb.call(component);

        expect(resetLedger).toHaveBeenCalledTimes(1);
        expect(component.ledgerService.enableBluetoothMode).toHaveBeenCalledWith(false);
        expect(component.importLedgerWallet).toHaveBeenCalled();
        expect(ledger.status).toBe(LedgerStatus.NOT_CONNECTED);
    });

    it('does not reuse an old Bluetooth Nano-app warning after switching to USB', () => {
        const component: any = componentFixture({
            ledgerService: {
                bluetoothErrorMessage: 'Nano app is not open on your Ledger. Open the Nano app, then click Reconnect.'
            },
            translocoService: { translate: (key: string) => key === 'ui-notifications.ledger-nano-app-not-open' ? 'L’application Nano n’est pas ouverte.' : key }
        });
        expect(Object.getOwnPropertyDescriptor(ConfigureWalletComponent.prototype, 'bluetoothConnectionHint')!
            .get!.call(component)).toBe('L’application Nano n’est pas ouverte.');
    });

    it('publishes disconnected status to sidebar before new USB wallet configuration', async () => {
        const ledgerStatus$ = { next: vi.fn().mockName('next') };
        const ledger = { status: LedgerStatus.READY };
        const component: any = componentFixture({
            ledger,
            ledgerService: {
                isAndroidWeb: false,
                isDesktop: false,
                enableBluetoothMode: vi.fn().mockName('enableBluetoothMode'),
                resetLedger: vi.fn().mockName('resetLedger'),
                ledgerStatus$
            },
            importLedgerWallet: vi.fn().mockName('importLedgerWallet').mockResolvedValue(undefined)
        });

        await ConfigureWalletComponent.prototype.connectLedgerByUsb.call(component);

        expect(ledger.status).toBe(LedgerStatus.NOT_CONNECTED);
        expect(ledgerStatus$.next).toHaveBeenCalledWith({
            status: LedgerStatus.NOT_CONNECTED, statusText: ''
        });
        expect(component.importLedgerWallet).toHaveBeenCalled();
    });

    it('imports the attached Ledger when switching to Bluetooth', async () => {
        const enableBluetoothMode = vi.fn().mockName('enableBluetoothMode');
        const importLedgerWallet = vi.fn().mockName('importLedgerWallet').mockResolvedValue(undefined);
        const component: any = componentFixture({ ledgerService: { enableBluetoothMode }, importLedgerWallet });
        await ConfigureWalletComponent.prototype.connectLedgerByBluetooth.call(component);
        expect(enableBluetoothMode).toHaveBeenCalledWith(true);
        expect(importLedgerWallet).toHaveBeenCalledWith();
    });

    it('does not change transports during an existing Ledger wallet import', async () => {
        const changeMode = vi.fn().mockName('enableBluetoothMode');
        const load = vi.fn().mockName('importLedgerWallet');
        const component: any = componentFixture({
            ledgerSetupInProgress: true,
            ledgerService: { isAndroidWeb: false, enableBluetoothMode: changeMode },
            importLedgerWallet: load
        });

        await ConfigureWalletComponent.prototype.connectLedgerByBluetooth.call(component);
        await ConfigureWalletComponent.prototype.connectLedgerByUsb.call(component);

        expect(changeMode).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
    });

    it('never opens a USB connection on Android', async () => {
        const enableBluetoothMode = vi.fn().mockName('enableBluetoothMode');
        const importLedgerWallet = vi.fn().mockName('importLedgerWallet');
        const component: any = componentFixture({
            ledgerService: { isAndroidWeb: true, enableBluetoothMode },
            importLedgerWallet
        });
        await ConfigureWalletComponent.prototype.connectLedgerByUsb.call(component);
        expect(enableBluetoothMode).not.toHaveBeenCalled();
        expect(importLedgerWallet).not.toHaveBeenCalled();
    });

    function setup(options: {
        ready?: boolean;
        walletType?: 'ledger' | 'seed';
        scan?: Promise<any[]>;
        configured?: boolean;
        locked?: boolean;
    } = {}) {
        const walletType = options.walletType || 'ledger';
        const stored = 'nault-test-use-ledger';
        localStorage.setItem(stored, JSON.stringify({ type: walletType, accounts: [{ id: 'nano_x', index: 0 }] }));
        const accounts = [{ id: 'nano_s_plus', index: 0 }];
        const ledger = { status: options.ready === false ? LedgerStatus.NOT_CONNECTED : LedgerStatus.READY };
        const notifications = {
            sendInfo: vi.fn().mockName('sendInfo'),
            removeNotification: vi.fn().mockName('removeNotification'),
            sendWarning: vi.fn().mockName('sendWarning'),
            sendSuccess: vi.fn().mockName('sendSuccess')
        };
        const walletService: any = {
            storeKey: stored,
            isLedgerWallet: () => walletType === 'ledger',
            isLocked: vi.fn().mockReturnValue(options.locked ?? false),
            walletSecurityRevision: 0,
            walletCiphertext: 'fixture-ciphertext',
            passwordWriteInProgress: false,
            captureLedgerReplacementGuard: WalletService.prototype.captureLedgerReplacementGuard,
            prepareLedgerReplacementAccounts: vi.fn().mockName('prepareLedgerReplacementAccounts').mockImplementation(() => options.scan || Promise.resolve(accounts)),
            activatePreparedLedgerWallet: vi.fn().mockName('activatePreparedLedgerWallet'),
            loadStoredWallet: vi.fn().mockName('loadStoredWallet').mockResolvedValue(undefined)
        };
        const ledgerService: any = {
            configuringWallet: false,
            loadLedger: vi.fn().mockName('loadLedger').mockResolvedValue(options.ready !== false),
            resetLedger: vi.fn().mockName('resetLedger'),
            ledgerStatus$: { next: vi.fn().mockName('next') }
        };
        const component: any = componentFixture({
            isConfigured: () => options.configured !== false,
            walletService, ledgerService, ledger, notifications,
            translocoService: { translate: (key: string) => key },
            route: { navigate: vi.fn().mockName('navigate').mockResolvedValue(true) },
            confirmWalletOverwrite: vi.fn().mockName('confirmWalletOverwrite').mockResolvedValue(true)
        });
        return {
            component, walletService, ledgerService, notifications, accounts,
            cleanup: () => localStorage.removeItem(stored)
        };
    }

    it('confirms before replacing existing Nano X accounts with Nano S Plus accounts', async () => {
        const c = setup();
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.walletService.prepareLedgerReplacementAccounts).toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).toHaveBeenCalledWith(c.accounts, expect.any(Function));
            expect(c.component.confirmWalletOverwrite).toHaveBeenCalledTimes(1);
            expect(c.component.route.navigate).toHaveBeenCalledWith(['accounts']);
            expect(c.ledgerService.configuringWallet).toBe(false);
        }
        finally {
            c.cleanup();
        }
    });

    it('rejects overlapping wallet imports while a Ledger account scan is running', async () => {
        let finishScan!: (v: any[]) => void;
        const pendingScan = new Promise<any[]>(resolve => { finishScan = resolve; });
        const c = setup({ scan: pendingScan });
        try {
            const first = ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.component.ledgerSetupInProgress).toBe(true);
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            // Let the first call finish the simulated connection and confirmation.
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
            expect(c.walletService.prepareLedgerReplacementAccounts).toHaveBeenCalledTimes(1);
            expect(c.component.confirmWalletOverwrite).toHaveBeenCalledTimes(1);
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            finishScan(c.accounts);
            await first;
            expect(c.walletService.activatePreparedLedgerWallet).toHaveBeenCalledTimes(1);
            expect(c.component.ledgerSetupInProgress).toBe(false);
        }
        finally {
            c.cleanup();
        }
    });

    it('leaves saved Ledger wallet accounts untouched if replacement is cancelled', async () => {
        const c = setup();
        c.component.confirmWalletOverwrite.mockResolvedValue(false);
        const previous = localStorage.getItem(c.walletService.storeKey);
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.component.confirmWalletOverwrite).toHaveBeenCalledTimes(1);
            expect(c.walletService.prepareLedgerReplacementAccounts).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.component.route.navigate).not.toHaveBeenCalled();
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(previous);
            expect(c.ledgerService.configuringWallet).toBe(false);
            expect(c.ledgerService.resetLedger).toHaveBeenCalled();
            expect(c.ledgerService.ledgerStatus$.next).toHaveBeenCalledWith({
                status: LedgerStatus.NOT_CONNECTED, statusText: ''
            });
        }
        finally {
            c.cleanup();
        }
    });

    it('does not request replacement confirmation if no wallet is configured', async () => {
        const c = setup({ configured: false });
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.component.confirmWalletOverwrite).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).toHaveBeenCalledWith(c.accounts, expect.any(Function));
        }
        finally {
            c.cleanup();
        }
    });

    it('shows a translated replacement warning for an existing Ledger wallet', async () => {
        const modalConfirm = vi.fn().mockName('confirm').mockResolvedValue(true);
        const original = (window as any).UIkit;
        (window as any).UIkit = { modal: { confirm: modalConfirm } };
        const component: any = componentFixture({
            isConfigured: () => true,
            walletService: { isLedgerWallet: () => true },
            translocoService: { translate: (key: string) => ({
                    'ui-wallet-setup.overwrite-ledger-before': 'A wallet is already configured in Nault. This will',
                    'ui-wallet-setup.overwrite-ledger-strong': 'replace its saved accounts with those of the connected Ledger',
                    'ui-wallet-setup.overwrite-ledger-after': 'Your funds and Ledger devices will not be changed.',
                    'ui-wallet-setup.confirm-overwrite': 'Confirmer le remplacement',
                    'general.cancel': 'Annuler'
                } as Record<string, string>)[key] || key },
            notifications: { sendInfo: vi.fn().mockName('sendInfo') }
        });
        try {
            expect(await ConfigureWalletComponent.prototype.confirmWalletOverwrite.call(component)).toBe(true);
            expect(modalConfirm).toHaveBeenCalledTimes(1);
            const message: string = vi.mocked(modalConfirm).mock.lastCall![0];
            expect(message).toContain('A wallet is already configured in Nault.');
            expect(message).not.toContain('A Ledger wallet is already configured');
            expect(message).toContain('replace its saved accounts');
            expect(message).toContain('Your funds and Ledger devices will not be changed');
            expect(vi.mocked(modalConfirm).mock.lastCall![1]).toEqual({
                labels: { ok: 'Confirmer le remplacement', cancel: 'Annuler' }
            });
        }
        finally {
            (window as any).UIkit = original;
        }
    });

    it('keeps the previous wallet without a failure notification when the USB chooser is cancelled', async () => {
        const c = setup({ ready: false });
        c.ledgerService.lastUsbSelectionCancelled = true;
        const previous = localStorage.getItem(c.walletService.storeKey);
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.walletService.prepareLedgerReplacementAccounts).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.component.confirmWalletOverwrite).not.toHaveBeenCalled();
            expect(c.notifications.sendWarning).not.toHaveBeenCalled();
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(previous);
            expect(c.ledgerService.ledgerStatus$.next).toHaveBeenCalledWith({
                status: LedgerStatus.NOT_CONNECTED, statusText: ''
            });
        }
        finally {
            c.cleanup();
        }
    });

    it('does not report a connection error when new-wallet Bluetooth selection is cancelled', async () => {
        const c = setup({ ready: false });
        c.ledgerService.lastBluetoothSelectionCancelled = true;
        const saved = localStorage.getItem(c.walletService.storeKey);
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.walletService.prepareLedgerReplacementAccounts).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.notifications.sendWarning).not.toHaveBeenCalled();
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(saved);
        }
        finally {
            c.cleanup();
        }
    });

    it('shows the localized Bluetooth-unavailable hint rather than the generic setup error', async () => {
        const c = setup({ ready: false });
        c.ledgerService.transportMode = 'Bluetooth';
        c.ledgerService.bluetoothErrorMessage = 'Bluetooth unavailable. Check Bluetooth on your computer and Ledger, or choose Reconnect via USB.';
        const saved = localStorage.getItem(c.walletService.storeKey);
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.notifications.sendWarning).toHaveBeenCalledWith('ui-notifications.bluetooth-unavailable');
            expect(c.component.confirmWalletOverwrite).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(saved);
        } finally {
            c.cleanup();
        }
    });

    it('keeps the previous wallet while the Ledger account scan is in progress', async () => {
        let finishScan!: (v: any[]) => void;
        const pending = new Promise<any[]>(resolve => { finishScan = resolve; });
        const c = setup({ scan: pending });
        try {
            const loading = ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            await Promise.resolve();
            await Promise.resolve();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            finishScan(c.accounts);
            await loading;
            expect(c.walletService.activatePreparedLedgerWallet).toHaveBeenCalledWith(c.accounts, expect.any(Function));
        }
        finally {
            c.cleanup();
        }
    });

    it('leaves the Nano X wallet intact when the Nano S Plus is not ready', async () => {
        const c = setup({ ready: false });
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.ledgerService.resetLedger).toHaveBeenCalled();
            expect(c.ledgerService.configuringWallet).toBe(false);
        }
        finally {
            c.cleanup();
        }
    });

    it('keeps the previous wallet if the RPC scan fails', async () => {
        const c = setup({ scan: Promise.reject(new Error('RPC offline')) });
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.notifications.sendWarning).toHaveBeenCalled();
            expect(c.ledgerService.resetLedger).toHaveBeenCalled();
        }
        finally {
            c.cleanup();
        }
    });

    it('blocks both transports and direct setup before discovery when a software wallet is locked', async () => {
        const c = setup({ walletType: 'seed', locked: true });
        c.ledgerService.enableBluetoothMode = vi.fn();
        const previous = localStorage.getItem(c.walletService.storeKey);
        try {
            await c.component.connectLedgerByUsb();
            await c.component.connectLedgerByBluetooth();
            await c.component.importLedgerWallet();
            await c.component.refreshLedgerStatus();
            expect(c.ledgerService.enableBluetoothMode).not.toHaveBeenCalled();
            expect(c.ledgerService.loadLedger).not.toHaveBeenCalled();
            expect(c.walletService.prepareLedgerReplacementAccounts).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.notifications.sendWarning).toHaveBeenCalledTimes(4);
            expect(c.notifications.sendWarning).toHaveBeenCalledWith('wallet-qr.unlock-destination');
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(previous);
        } finally {
            c.cleanup();
        }
    });

    it('cancels replacement if the wallet locks during the confirmation dialog', async () => {
        const c = setup({ walletType: 'seed' });
        c.component.confirmWalletOverwrite.mockImplementation(async () => {
            c.walletService.isLocked.mockReturnValue(true);
            c.walletService.walletSecurityRevision++;
            return true;
        });
        const previous = localStorage.getItem(c.walletService.storeKey);
        try {
            await c.component.importLedgerWallet();
            expect(c.walletService.prepareLedgerReplacementAccounts).not.toHaveBeenCalled();
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.notifications.sendWarning).toHaveBeenCalledWith('wallet-qr.unlock-destination');
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(previous);
            expect(c.component.ledgerSetupInProgress).toBe(false);
        } finally {
            c.cleanup();
        }
    });

    it('rejects a stale replacement if the wallet locks and unlocks during account discovery', async () => {
        const c = setup({ walletType: 'seed' });
        c.walletService.prepareLedgerReplacementAccounts.mockImplementation(async () => {
            c.walletService.isLocked.mockReturnValue(true);
            c.walletService.walletSecurityRevision++;
            c.walletService.isLocked.mockReturnValue(false);
            return c.accounts;
        });
        const previous = localStorage.getItem(c.walletService.storeKey);
        try {
            await c.component.importLedgerWallet();
            expect(c.walletService.prepareLedgerReplacementAccounts).toHaveBeenCalledTimes(1);
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
            expect(c.notifications.sendWarning).toHaveBeenCalledWith('ui-notifications.ledger-replace-failed');
            expect(localStorage.getItem(c.walletService.storeKey)).toBe(previous);
        } finally {
            c.cleanup();
        }
    });

    it('requires backup confirmation when replacing a software wallet', async () => {
        const c = setup({ walletType: 'seed' });
        c.component.confirmWalletOverwrite.mockResolvedValue(false);
        try {
            await ConfigureWalletComponent.prototype.importLedgerWallet.call(c.component);
            expect(c.component.confirmWalletOverwrite).toHaveBeenCalledTimes(1);
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
        }
        finally {
            c.cleanup();
        }
    });

    it('refreshes Ledger status without replacing any wallet accounts', async () => {
        const c = setup();
        c.ledgerService.transportMode = 'USB';
        try {
            await ConfigureWalletComponent.prototype.refreshLedgerStatus.call(c.component);
            expect(c.ledgerService.loadLedger).toHaveBeenCalledWith(true, false);
            expect(c.walletService.activatePreparedLedgerWallet).not.toHaveBeenCalled();
        }
        finally {
            c.cleanup();
        }
    });
});
