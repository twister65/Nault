import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { WalletWidgetComponent } from './wallet-widget.component';

describe('WalletWidgetComponent', () => {
    let component: WalletWidgetComponent;
    let fixture: ComponentFixture<WalletWidgetComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(WalletWidgetComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('blocks legacy unlock until a distinct password and recovery confirmation are provided', async () => {
        vi.spyOn(component.walletService, 'isLegacySoftwareWallet').mockReturnValue(true);
        const unlock = vi.spyOn(component.walletService, 'unlockWallet').mockResolvedValue(false);
        component.unlockPassword = 'fictional original';
        const form = component.migration;
        form.password = form.confirm = component.unlockPassword;
        form.verified = true;
        await component.unlockWallet();
        expect(unlock).not.toHaveBeenCalled();
        form.password = 'fictional replacement';
        expect(form.valid(component.unlockPassword)).toBe(false);
        form.confirm = form.password;
        form.verified = false;
        expect(form.valid(component.unlockPassword)).toBe(false);
        form.verified = true;
        expect(form.valid(component.unlockPassword)).toBe(true);
        component.onModalHidden();
        expect(component.migration.password).toBe('');
        expect(component.migration.verified).toBe(false);
    });

    describe('passkey-first unlock dialog', () => {
        let prompt: ReturnType<typeof vi.spyOn>;
        let unlock: ReturnType<typeof vi.spyOn>;

        beforeEach(() => {
            component.wallet.locked = true;
            component.deviceUnlockSupported = true;
            component.modal = { show: vi.fn(), hide: vi.fn() };
            vi.spyOn(component.walletService, 'isLegacySoftwareWallet').mockReturnValue(false);
            vi.spyOn(component.walletService, 'getDeviceUnlockBinding').mockReturnValue('test-binding');
            vi.spyOn(component.deviceUnlock, 'has').mockReturnValue(true);
            prompt = vi.spyOn(component.deviceUnlock, 'unlock').mockResolvedValue('test-password');
            unlock = vi.spyOn(component.walletService, 'unlockWallet').mockResolvedValue(true);
        });

        it('automatically prompts once when opening the locked wallet dialog', async () => {
            component.showModal();
            component.showModal();
            expect(component.modal.show).toHaveBeenCalledTimes(1);
            expect(prompt).toHaveBeenCalledExactlyOnceWith('wallet', 'test-binding');
            await vi.waitFor(() => expect(component.modal.hide).toHaveBeenCalledTimes(1));
            expect(unlock).toHaveBeenCalledWith('test-password', undefined, expect.any(Function), true);
        });

        it('keeps the password dialog open after cancellation and permits password fallback', async () => {
            prompt.mockRejectedValue(new Error('Cancelled'));
            component.showModal();
            await vi.waitFor(() => expect(component.deviceUnlockBusy).toBe(false));
            expect(unlock).not.toHaveBeenCalled();
            expect(component.modal.hide).not.toHaveBeenCalled();
            expect(prompt).toHaveBeenCalledTimes(1);
            component.unlockPassword = 'test-password';
            await component.unlockWallet();
            expect(unlock).toHaveBeenCalledWith('test-password', undefined, expect.any(Function));
            expect(component.modal.hide).toHaveBeenCalledTimes(1);
        });

        it('does not auto-prompt without an enrolled passkey or for a legacy wallet', () => {
            vi.mocked(component.deviceUnlock.has).mockReturnValue(false);
            component.showModal();
            expect(prompt).not.toHaveBeenCalled();
            component.onModalHidden();
            vi.mocked(component.deviceUnlock.has).mockReturnValue(true);
            vi.mocked(component.walletService.isLegacySoftwareWallet).mockReturnValue(true);
            component.showModal();
            expect(prompt).not.toHaveBeenCalled();
            expect(component.modal.show).toHaveBeenCalledTimes(2);
        });

        it('ignores a late passkey result after closing the modal and blocks parallel password attempts', async () => {
            let resolvePrompt!: (password: string) => void;
            prompt.mockImplementation(() => new Promise<string>(resolve => { resolvePrompt = resolve; }));
            component.showModal();
            component.unlockPassword = 'test-password';
            await component.unlockWallet();
            expect(unlock).not.toHaveBeenCalled();
            component.onModalHidden();
            resolvePrompt('test-password');
            await vi.waitFor(() => expect(component.deviceUnlockBusy).toBe(false));
            expect(unlock).not.toHaveBeenCalled();
            expect(component.modal.hide).not.toHaveBeenCalled();
        });

        it('invalidates an in-progress wallet decryption if its dialog is closed', async () => {
            let stillActive!: () => boolean;
            let resolveUnlock!: (value: boolean) => void;
            unlock.mockImplementation((_password: string, _replacement: string | undefined, active: () => boolean) => {
                stillActive = active;
                return new Promise<boolean>(resolve => { resolveUnlock = resolve; });
            });
            component.showModal();
            await vi.waitFor(() => expect(unlock).toHaveBeenCalledTimes(1));
            expect(stillActive()).toBe(true);
            component.onModalHidden();
            expect(stillActive()).toBe(false);
            resolveUnlock(false);
            await vi.waitFor(() => expect(component.deviceUnlockBusy).toBe(false));
            expect(component.modal.hide).not.toHaveBeenCalled();
        });
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
    it('never shows Ledger ready after the shared device status was reset without an event', () => {
        const ledger = component.ledgerService.ledger;
        const initialStatus = ledger.status;
        try {
            ledger.status = 'ready';
            (component as any).lastReportedLedgerStatus = {
                status: 'ready', statusText: 'Nano Ledger application connected'
            };
            expect(component.ledgerStatus.status).toBe('ready');

            // Configuring another wallet changes the service before the status event.
            ledger.status = 'not-connected';
            expect(component.ledgerStatus.status).toBe('not-connected');
            expect(component.ledgerStatus.statusText).toBe('');
        }
        finally {
            ledger.status = initialStatus;
        }
    });

    it('localizes a Bluetooth pairing warning in the sidebar without changing the raw status', () => {
        const ledger = component.ledgerService.ledger;
        const initialStatus = ledger.status;
        const raw = 'Ledger Nano X Bluetooth authentication failed. Your device may not be paired correctly. Re-pair it in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.';
        const localized = 'L’appairage ou l’authentification Bluetooth® de la Ledger peut être invalide.';
        const translate = vi.spyOn(component['translocoService'], 'translate').mockReturnValue(localized);
        try {
            ledger.status = 'not-connected';
            (component as any).lastReportedLedgerStatus = { status: 'not-connected', statusText: raw };
            expect(component.localizedLedgerStatusText).toBe(localized);
            expect(translate).toHaveBeenCalledWith('ui-notifications.ledger-ble-pairing-help', undefined);
            expect(component.ledgerStatus.statusText).toBe(raw);

            (component as any).lastReportedLedgerStatus.statusText = 'Unknown authentication diagnostic';
            expect(component.localizedLedgerStatusText).toBe('Unknown authentication diagnostic');

            ledger.status = 'ready';
            expect(component.localizedLedgerStatusText).toBe('');
        }
        finally {
            ledger.status = initialStatus;
        }
    });

    it('uses the authoritative ready status even when the previous event was disconnected', () => {
        const ledger = component.ledgerService.ledger;
        const initialStatus = ledger.status;
        try {
            (component as any).lastReportedLedgerStatus = {
                status: 'not-connected', statusText: 'Ledger disconnected'
            };
            ledger.status = 'ready';
            expect(component.ledgerStatus.status).toBe('ready');
            expect(component.ledgerStatus.statusText).toBe('');
        }
        finally {
            ledger.status = initialStatus;
        }
    });

    it('shows the USB reconnect label in a ChromeOS PWA with a Nano S Plus', () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.transportMode = 'USB';
        expect(component.reconnectTransportTranslationKey).toBe('ui-ledger.reconnect-via-usb');
    });

    it('also shows USB for a WebHID fallback', () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.transportMode = 'HID';
        expect(component.reconnectTransportTranslationKey).toBe('ui-ledger.reconnect-via-usb');
    });

    it('keeps the Bluetooth label for a Nano X using Web Bluetooth', () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.transportMode = 'Bluetooth';
        expect(component.reconnectTransportTranslationKey).toBe('ui-ledger.reconnect-via-bluetooth');
    });

    it('exposes both USB and Bluetooth reconnect links on a ChromeOS PWA that supports both', () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.supportsUSB = true;
        component.ledgerService.supportsBluetooth = true;
        component.ledgerService.transportMode = 'USB';
        expect(component.canReconnectUsb).toBe(true);
        expect(component.canReconnectBluetooth).toBe(true);
        component.ledgerService.transportMode = 'Bluetooth';
        expect(component.canReconnectUsb).toBe(true);
        expect(component.canReconnectBluetooth).toBe(true);
    });

    it('only offers USB reconnect when a saved Nano S Plus has no Bluetooth hardware', () => {
        const oldModel = component.walletService.wallet.ledgerDeviceModel;
        const oldUsb = component.ledgerService.supportsUSB;
        const oldBluetooth = component.ledgerService.supportsBluetooth;
        try {
            component.ledgerService.supportsUSB = true;
            component.ledgerService.supportsBluetooth = true; // browser supports it, device does not
            component.walletService.wallet.ledgerDeviceModel = 'nanoSPlus';
            expect(component.canReconnectUsb).toBe(true);
            expect(component.canReconnectBluetooth).toBe(false);
            component.walletService.wallet.ledgerDeviceModel = 'nanoX';
            expect(component.canReconnectBluetooth).toBe(true);
            component.walletService.wallet.ledgerDeviceModel = null; // legacy exports
            expect(component.canReconnectBluetooth).toBe(true);
        }
        finally {
            component.walletService.wallet.ledgerDeviceModel = oldModel;
            component.ledgerService.supportsUSB = oldUsb;
            component.ledgerService.supportsBluetooth = oldBluetooth;
        }
    });

    it('hides Bluetooth on Windows and Linux Desktop after native HID identifies Nano S Plus', () => {
        const oldModel = component.walletService.wallet.ledgerDeviceModel;
        const oldDesktop = component.ledgerService.isDesktop;
        const oldUsb = component.ledgerService.supportsUSB;
        const oldBluetooth = component.ledgerService.supportsBluetooth;
        try {
            component.ledgerService.isDesktop = true;
            component.ledgerService.supportsUSB = true;
            component.ledgerService.supportsBluetooth = true;
            component.walletService.wallet.ledgerDeviceModel = 'nanoSPlus';
            expect(component.canReconnectUsb).toBe(true);
            expect(component.canReconnectBluetooth).toBe(false);
            component.walletService.wallet.ledgerDeviceModel = 'nanoS';
            expect(component.canReconnectBluetooth).toBe(false);
            component.walletService.wallet.ledgerDeviceModel = 'nanoX';
            expect(component.canReconnectBluetooth).toBe(true);
            component.walletService.wallet.ledgerDeviceModel = null;
            expect(component.canReconnectBluetooth).toBe(true); // older wallets remain compatible
        }
        finally {
            component.walletService.wallet.ledgerDeviceModel = oldModel;
            component.ledgerService.isDesktop = oldDesktop;
            component.ledgerService.supportsUSB = oldUsb;
            component.ledgerService.supportsBluetooth = oldBluetooth;
        }
    });

    it('does not change transport after a blocked Nano S Plus Bluetooth reconnect', async () => {
        const model = component.walletService.wallet.ledgerDeviceModel;
        const bluetooth = component.ledgerService.supportsBluetooth;
        try {
            component.walletService.wallet.ledgerDeviceModel = 'nanoSPlus';
            component.ledgerService.supportsBluetooth = true;
            const mode = vi.spyOn(component.ledgerService, 'enableBluetoothMode').mockReturnValue(undefined);
            const load = vi.spyOn(component.ledgerService, 'loadLedger').mockReturnValue(undefined as never);
            await component.reconnectBluetooth();
            expect(mode).not.toHaveBeenCalled();
            expect(load).not.toHaveBeenCalled();
        }
        finally {
            component.walletService.wallet.ledgerDeviceModel = model;
            component.ledgerService.supportsBluetooth = bluetooth;
        }
    });

    it('switches an existing ChromeOS USB Ledger wallet to Web Bluetooth reconnect without wallet setup', async () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.supportsUSB = true;
        component.ledgerService.supportsBluetooth = true;
        component.ledgerService.transportMode = 'USB';
        const accounts = component.walletService.wallet.accounts;
        const enableBluetoothMode = vi.spyOn(component.ledgerService, 'enableBluetoothMode').mockImplementation(enabled => {
            component.ledgerService.transportMode = enabled ? 'Bluetooth' : 'USB';
        });
        const loadLedger = vi.spyOn(component.ledgerService, 'loadLedger').mockResolvedValue(true);
        vi.spyOn(component['notificationService'], 'sendInfo').mockReturnValue(undefined);
        vi.spyOn(component['notificationService'], 'removeNotification').mockReturnValue(undefined);

        await component.reconnectBluetooth();

        expect(enableBluetoothMode).toHaveBeenCalledWith(true);
        expect(loadLedger).toHaveBeenCalledWith(false, true);
        expect(component.walletService.wallet.accounts).toBe(accounts);
    });

    it('switches an existing ChromeOS Bluetooth wallet back to USB without wallet setup', async () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.supportsUSB = true;
        component.ledgerService.supportsBluetooth = true;
        component.ledgerService.transportMode = 'Bluetooth';
        const accounts = component.walletService.wallet.accounts;
        const enableBluetoothMode = vi.spyOn(component.ledgerService, 'enableBluetoothMode').mockImplementation(enabled => {
            component.ledgerService.transportMode = enabled ? 'Bluetooth' : 'USB';
        });
        const loadLedger = vi.spyOn(component.ledgerService, 'loadLedger').mockResolvedValue(true);
        vi.spyOn(component['notificationService'], 'sendInfo').mockReturnValue(undefined);
        vi.spyOn(component['notificationService'], 'removeNotification').mockReturnValue(undefined);

        await component.reconnectUsb();

        expect(enableBluetoothMode).toHaveBeenCalledWith(false);
        expect(loadLedger).toHaveBeenCalledWith(false, false);
        expect(component.walletService.wallet.accounts).toBe(accounts);
    });

    it('does not offer USB reconnect on Android web but keeps Bluetooth when supported', () => {
        component.ledgerService.isDesktop = false;
        (component.ledgerService as any).isAndroidWeb = true;
        component.ledgerService.supportsUSB = true;
        component.ledgerService.supportsBluetooth = true;
        expect(component.canReconnectUsb).toBe(false);
        expect(component.canReconnectBluetooth).toBe(true);
    });

    it('does not attempt an unavailable Bluetooth transport', async () => {
        component.ledgerService.supportsBluetooth = false;
        const loadLedger = vi.spyOn(component.ledgerService, 'loadLedger').mockReturnValue(undefined as never);
        const switchTransport = vi.spyOn(component.ledgerService, 'enableBluetoothMode').mockReturnValue(undefined);

        await component.reconnectBluetooth();

        expect(loadLedger).not.toHaveBeenCalled();
        expect(switchTransport).not.toHaveBeenCalled();
    });

    it('reconnects with the selected USB transport even if the link was previously mislabeled', async () => {
        component.ledgerService.isDesktop = false;
        component.ledgerService.transportMode = 'USB';
        const loadLedger = vi.spyOn(component.ledgerService, 'loadLedger').mockResolvedValue(true);
        vi.spyOn(component['notificationService'], 'sendInfo').mockReturnValue(undefined);
        vi.spyOn(component['notificationService'], 'removeNotification').mockReturnValue(undefined);

        await component.reloadLedger();

        expect(loadLedger).toHaveBeenCalledWith(false, false);
        expect(component.ledgerService.transportMode).toBe('USB');
    });
});
