import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed, inject } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { buildDiagnosticReport, clearDiagnostics } from './diagnostic-report';

import { LedgerService, LedgerStatus, isAndroidBrowser, LedgerNotReadyError, LedgerSigningBusyError, getLedgerReadinessIssue, getLedgerSigningIssue, identifyLedgerUsbModel, recordLedgerConnectionCause } from './ledger.service';

describe('LedgerService', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [LedgerService]
        });
    });

    it('should be created', inject([LedgerService], (service: LedgerService) => {
        expect(service).toBeTruthy();
    }));

    it('detects Android browser user agents without excluding ChromeOS or desktop browsers', () => {
        expect(isAndroidBrowser('Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 Chrome/120')).toBe(true);
        expect(isAndroidBrowser('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/154')).toBe(false);
        expect(isAndroidBrowser('Mozilla/5.0 (X11; Linux x86_64) Chrome/154')).toBe(false);
    });
});

describe('Ledger USB model and transport capabilities', () => {
    it('recognizes Ledger Nano S Plus and Nano X from library model descriptors', () => {
        expect(identifyLedgerUsbModel({ deviceModel: { id: 'nanoSP' } })).toBe('nanoSPlus');
        expect(identifyLedgerUsbModel({ deviceModel: { id: 'nanoX' } })).toBe('nanoX');
        expect(identifyLedgerUsbModel({ deviceModel: { id: 'nanoS' } })).toBe('nanoS');
    });

    it('recognizes official USB product IDs with interface masks', () => {
        expect(identifyLedgerUsbModel({ device: { productId: 0x50 } })).toBe('nanoSPlus');
        expect(identifyLedgerUsbModel({ device: { productId: 0x5011 } })).toBe('nanoSPlus');
        expect(identifyLedgerUsbModel({ device: { productId: 0x40 } })).toBe('nanoX');
        expect(identifyLedgerUsbModel({ device: { productId: 0x4011 } })).toBe('nanoX');
    });

    it('leaves unidentified devices unknown instead of guessing their Bluetooth support', () => {
        expect(identifyLedgerUsbModel(null)).toBeNull();
        expect(identifyLedgerUsbModel({})).toBeNull();
        expect(identifyLedgerUsbModel({ device: { productId: 0x9999 } })).toBeNull();
        expect(identifyLedgerUsbModel({ device: { productId: 0x0005 } })).toBeNull();
    });

    it('reads the USB model while connected and does not infer a disconnected device', () => {
        const service = Object.create(LedgerService.prototype) as LedgerService;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.READY, nano: {}, transport: { deviceModel: { id: 'nanoSP' } } as any };
        expect(service.connectedDeviceModel).toBe('nanoSPlus');
        service.ledger.transport = null;
        expect(service.connectedDeviceModel).toBeNull();
    });
});

describe('Electron HID model forwarding', () => {
    it('verifies the account before persisting the model and clears a disconnected hint', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.isDesktop = true;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.NOT_CONNECTED, transport: null, nano: null };
        service.ledgerStatus$ = new Subject();
        service.configuringWallet = false;
        service.supportsBluetooth = false;
        service.configuredWalletAccount = () => ({ index: 0, id: 'nano_expected' });
        const verified = vi.fn().mockName('onVerifiedDeviceModel');
        service.onVerifiedDeviceModel = verified;
        let handler: (_event: unknown, message: any) => void;
        service.desktop = {
            connect: () => { },
            on: (_channel: string, listener: (_event: unknown, message: any) => void) => { handler = listener; }
        };
        service.appSettings = { getAppSetting: () => 'usb' };
        const readAccount = vi.fn().mockName('getLedgerAccount').mockResolvedValue({ address: 'nano_expected' });
        service.getLedgerAccount = readAccount;

        service.configureDesktop();
        handler!(null, { event: 'ledger-status',
            data: { status: LedgerStatus.READY, statusText: 'Ledger ready', deviceModel: 'nanoSPlus' } });
        expect(verified).not.toHaveBeenCalled();
        await Promise.resolve();
        await Promise.resolve();
        expect(readAccount).toHaveBeenCalledWith(0);
        expect(verified).toHaveBeenCalledTimes(1);
        expect(verified).toHaveBeenCalledWith('nanoSPlus');
        expect(service.connectedDeviceModel).toBe('nanoSPlus');

        handler!(null, { event: 'ledger-status',
            data: { status: LedgerStatus.NOT_CONNECTED, statusText: 'Disconnected', deviceModel: null } });
        expect(service.connectedDeviceModel).toBeNull();
        handler!(null, { event: 'ledger-status',
            data: { status: LedgerStatus.READY, statusText: 'Ledger ready', deviceModel: 'unexpected' } });
        await Promise.resolve();
        expect(service.connectedDeviceModel).toBeNull();
    });
});

describe('Ledger readiness error classification', () => {
    it('recognizes a device locked at firmware level (0x5515)', () => {
        expect(getLedgerReadinessIssue({ statusCode: 0x5515, message: 'UNKNOWN_ERROR' })).toBe('locked');
        expect(getLedgerReadinessIssue(new Error('Ledger device: UNKNOWN_ERROR (0x5515)'))).toBe('locked');
    });

    it('recognizes an unavailable Nano app (0x6e01)', () => {
        expect(getLedgerReadinessIssue({ statusCode: 0x6e01, message: 'UNKNOWN_ERROR' })).toBe('app-not-open');
        expect(getLedgerReadinessIssue(new Error('Ledger device: UNKNOWN_ERROR (0x6e01)'))).toBe('app-not-open');
    });

    it('records only known app-closed and missing-device causes, never raw errors', () => {
        clearDiagnostics();
        try {
            recordLedgerConnectionCause({ statusCode: 0x6e01, message: 'private' });
            recordLedgerConnectionCause(new Error('Ledger device: UNKNOWN_ERROR (0x6e01)'));
            recordLedgerConnectionCause(new Error('Unable to load Ledger transport: NoDevice'));
            recordLedgerConnectionCause({ id: 'NoDevice', message: 'private' });
            recordLedgerConnectionCause(new Error('USB unavailable'));
            recordLedgerConnectionCause(new Error('Bluetooth disconnected'));
            recordLedgerConnectionCause({ name: 'TransportOpenUserCancelled', message: 'NoDevice' });
            recordLedgerConnectionCause({ statusCode: 0x6985, message: 'rejected' });
            const report = buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
            expect(report.events.map(event => event.code)).toEqual([
                'ledger-app-not-open', 'ledger-app-not-open', 'ledger-device-not-found', 'ledger-device-not-found'
            ]);
            expect(JSON.stringify(report)).not.toMatch(/private|UNKNOWN_ERROR|NoDevice|0x6e01/);
        } finally {
            clearDiagnostics();
        }
    });

    it('records the actual Electron status failure after an explicit load', async () => {
        clearDiagnostics();
        const service = Object.create(LedgerService.prototype) as any;
        service.isDesktop = true;
        service.isAndroidWeb = false;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.NOT_CONNECTED };
        service.ledgerStatus$ = new Subject();
        service.desktop = { send: () => true };
        try {
            for (const statusText of ['Ledger device: UNKNOWN_ERROR (0x6e01)', 'Unable to load Ledger transport: NoDevice']) {
                const attempt = service.loadLedger(true);
                service.ledgerStatus$.next({ status: LedgerStatus.NOT_CONNECTED, statusText });
                expect(await attempt).toBeNull();
            }
            const report = buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
            expect(report.events.map(event => event.code)).toEqual(['ledger-app-not-open', 'ledger-device-not-found']);
        } finally {
            clearDiagnostics();
        }
    });

    it('never classifies a denied signature or an unrelated transport error as locked', () => {
        expect(getLedgerReadinessIssue({ statusCode: 0x6985, message: 'Conditions not satisfied' })).toBeNull();
        expect(getLedgerReadinessIssue(new Error('Bluetooth disconnected'))).toBeNull();
    });

    it('shows an actionable message when Nano app closes during the polling cycle', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        const sendWarning = vi.fn().mockName('sendWarning');
        const next = vi.fn().mockName('next');
        const resetLedger = vi.fn().mockName('resetLedger');
        service.ledger = { status: LedgerStatus.READY };
        service.bluetoothGeneration = 0;
        service.pollingLedger = true;
        service.notifications = { sendWarning };
        service.ledgerStatus$ = { next };
        service.resetLedger = resetLedger;
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockRejectedValue({ statusCode: 0x6e01, message: 'UNKNOWN_ERROR (0x6e01)' });

        await service.checkLedgerStatus();

        expect(service.ledger.status).toBe(LedgerStatus.NOT_CONNECTED);
        expect(sendWarning).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendWarning).mock.lastCall![0]).toContain('Open the Nano app');
        expect(resetLedger).toHaveBeenCalled();
        expect(vi.mocked(next).mock.lastCall![0].statusText).toContain('Open the Nano app');
    });

    it('marks a firmware-locked Ledger as locked during polling', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        const sendWarning = vi.fn().mockName('sendWarning');
        const next = vi.fn().mockName('next');
        service.ledger = { status: LedgerStatus.READY };
        service.bluetoothGeneration = 0;
        service.pollingLedger = true;
        service.notifications = { sendWarning };
        service.ledgerStatus$ = { next };
        service.resetLedger = vi.fn().mockName('resetLedger');
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockRejectedValue({ statusCode: 0x5515, message: 'UNKNOWN_ERROR (0x5515)' });

        await service.checkLedgerStatus();

        expect(service.ledger.status).toBe(LedgerStatus.LOCKED);
        expect(vi.mocked(sendWarning).mock.lastCall![0]).toContain('Unlock your Ledger');
        expect(vi.mocked(next).mock.lastCall![0].status).toBe(LedgerStatus.LOCKED);
    });
});

describe('LedgerService pending-receive reconnect message', () => {
    it('shows one reconnect notification until a confirmed reconnection', () => {
        const service = Object.create(LedgerService.prototype) as any;
        const sendWarning = vi.fn().mockName('sendWarning');
        const removeNotification = vi.fn().mockName('removeNotification');
        service.notifications = { sendWarning, removeNotification };
        service.ledger = { status: LedgerStatus.NOT_CONNECTED };

        service.notifyPendingReconnect();
        service.notifyPendingReconnect();
        expect(sendWarning).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendWarning).mock.lastCall![1].identifier).toBe('ledger-pending-reconnect');
        service.clearPendingReconnect();
        expect(removeNotification).toHaveBeenCalledWith('ledger-pending-reconnect');
        service.notifyPendingReconnect();
        expect(sendWarning).toHaveBeenCalledTimes(2);
    });

    it('classifies an unavailable Nano app without treating it as a refused transaction', () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.ledger = { status: LedgerStatus.READY };
        expect(service.isUnavailableError(new Error('Ledger device: UNKNOWN_ERROR (0x6e01)'))).toBe(true);
        expect(service.isUnavailableError(new LedgerNotReadyError())).toBe(true);
        expect(service.isUnavailableError(new Error('Transaction denied on Ledger device'))).toBe(false);
    });
});

describe('Ledger browser USB connection serialization', () => {
    function setup() {
        const service = Object.create(LedgerService.prototype) as any;
        service.isDesktop = false;
        service.isAndroidWeb = false;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.NOT_CONNECTED, transport: null, nano: null };
        service.waitTimeout = 30000;
        return service;
    }

    it('waits for a previous WebUSB interface to close before opening again', async () => {
        const service = setup();
        let finishClose: () => void;
        const closed = new Promise<void>(resolve => { finishClose = resolve; });
        const close = vi.fn().mockName('close').mockReturnValue(closed);
        service.ledger.transport = { close };
        service.resetLedger();

        const newTransport = {
            close: vi.fn().mockName('newClose').mockResolvedValue(undefined),
            setScrambleKey: vi.fn().mockName('setScrambleKey'),
            decorateAppAPIMethods: vi.fn().mockName('decorateAppAPIMethods')
        };
        const create = vi.fn().mockName('create').mockResolvedValue(newTransport);
        service.DynamicTransport = { create };

        const opening = service.loadTransport();
        await Promise.resolve();
        expect(close).toHaveBeenCalledTimes(1);
        expect(create).not.toHaveBeenCalled();

        finishClose!();
        await opening;
        expect(create).toHaveBeenCalledTimes(1);
        expect(service.ledger.transport).toBe(newTransport);
        expect(service.ledger.nano).toBeTruthy();
    });

    it('keeps multiple asynchronous USB closes ordered ahead of the next open', async () => {
        const service = setup();
        let releaseFirst: () => void;
        const firstClose = new Promise<void>(resolve => { releaseFirst = resolve; });
        const closeFirst = vi.fn().mockName('closeFirst').mockReturnValue(firstClose);
        const closeSecond = vi.fn().mockName('closeSecond').mockResolvedValue(undefined);
        service.ledger.transport = { close: closeFirst };
        service.resetLedger();
        service.ledger.transport = { close: closeSecond };
        service.resetLedger();

        const create = vi.fn().mockName('create').mockResolvedValue({
            close: vi.fn().mockName('close').mockResolvedValue(undefined),
            setScrambleKey: vi.fn().mockName('setScrambleKey'),
            decorateAppAPIMethods: vi.fn().mockName('decorateAppAPIMethods')
        });
        service.DynamicTransport = { create };
        const opening = service.loadTransport();
        await Promise.resolve();
        await Promise.resolve();
        expect(closeSecond).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();

        releaseFirst!();
        await opening;
        expect(closeSecond).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it('discards a USB transport opened after a reset during device selection', async () => {
        const service = setup();
        let finishOpen: (transport: any) => void;
        const deviceOpen = new Promise<any>(resolve => { finishOpen = resolve; });
        const create = vi.fn().mockName('create').mockReturnValue(deviceOpen);
        service.DynamicTransport = { create };
        const opening = service.loadTransport();

        await Promise.resolve();
        await Promise.resolve();
        expect(create).toHaveBeenCalledTimes(1);
        service.resetLedger();
        const stale = { close: vi.fn().mockName('close').mockResolvedValue(undefined) };
        finishOpen!(stale);

        await expect(opening).rejects.toThrowError('USB connection cancelled');
        expect(stale.close).toHaveBeenCalledTimes(1);
        expect(service.ledger.transport).toBeNull();
    });

    it('shares concurrent USB loads and releases the guard for a future attempt', async () => {
        const service = setup();
        let complete: (value: boolean) => void;
        const pending = new Promise<boolean>(resolve => { complete = resolve; });
        const loadSession = vi.fn().mockName('loadLedgerSession').mockReturnValueOnce(pending).mockReturnValueOnce(Promise.resolve(true));
        service.loadLedgerSession = loadSession;

        const first = service.loadLedger(true);
        const second = service.loadLedger(true);
        expect(loadSession).toHaveBeenCalledTimes(1);

        complete!(true);
        expect(await first).toBe(true);
        expect(await second).toBe(true);
        expect(await service.loadLedger(true)).toBe(true);
        expect(loadSession).toHaveBeenCalledTimes(2);
    });

    it('releases the USB guard on failure so a retry is possible', async () => {
        const service = setup();
        const loadSession = vi.fn().mockName('loadLedgerSession').mockReturnValueOnce(Promise.reject(new Error('USB connection failed'))).mockReturnValueOnce(Promise.resolve(true));
        service.loadLedgerSession = loadSession;
        await expect(service.loadLedger(true)).rejects.toThrowError('USB connection failed');
        expect(await service.loadLedger(true)).toBe(true);
        expect(loadSession).toHaveBeenCalledTimes(2);
    });

    it('does not serialize Bluetooth load attempts through the browser USB guard', async () => {
        const service = setup();
        service.transportMode = 'Bluetooth';
        const loadSession = vi.fn().mockName('loadLedgerSession').mockResolvedValue(false);
        service.loadLedgerSession = loadSession;
        await Promise.all([service.loadLedger(true), service.loadLedger(true)]);
        expect(loadSession).toHaveBeenCalledTimes(2);
    });
});

describe('Ledger USB account readiness after transport changes', () => {
    function setup(error: unknown) {
        const service = Object.create(LedgerService.prototype) as any;
        service.isAndroidWeb = false;
        service.isDesktop = false;
        service.supportsWebUSB = true;
        service.supportsWebHID = false;
        service.transportMode = 'USB';
        service.configuringWallet = true;
        service.pollingLedger = false;
        service.ledger = {
            status: LedgerStatus.NOT_CONNECTED,
            transport: { close: vi.fn().mockName('close').mockResolvedValue(undefined) },
            nano: { getAppConfiguration: vi.fn().mockName('getAppConfiguration').mockResolvedValue({ version: '1.0' }) }
        };
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockRejectedValue(error);
        service.verifyConnectedWallet = vi.fn().mockName('verifyConnectedWallet');
        service.ledgerStatus$ = { next: vi.fn().mockName('next') };
        service.notifications = { sendWarning: vi.fn().mockName('sendWarning') };
        return service;
    }

    it('never returns a successful connection after the USB account read fails', async () => {
        const service = setup(new Error('USB transport session not yet ready'));

        expect(await service.loadLedger(true)).toBe(false);
        expect(service.ledger.status).toBe(LedgerStatus.NOT_CONNECTED);
        expect(service.ledgerStatus$.next).toHaveBeenCalledWith({
            status: LedgerStatus.NOT_CONNECTED,
            statusText: 'Unable to read Ledger account. Check the Nano app and retry the connection.'
        });
        expect(service.verifyConnectedWallet).not.toHaveBeenCalled();
    });

    it('classifies an unavailable Nano app rather than reporting successful USB readiness', async () => {
        const service = setup({ statusCode: 0x6e01, message: 'UNKNOWN_ERROR (0x6e01)' });

        expect(await service.loadLedger(true)).toBe(false);
        expect(service.ledger.status).toBe(LedgerStatus.NOT_CONNECTED);
        expect(vi.mocked(service.ledgerStatus$.next).mock.lastCall![0].statusText)
            .toContain('Open the Nano app');
    });
});

describe('Ledger WebUSB device picker cancellation', () => {
    it('returns disconnected without an error notification when the user dismisses the chooser', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.isAndroidWeb = false;
        service.isDesktop = false;
        service.supportsWebUSB = true;
        service.supportsWebHID = false;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.NOT_CONNECTED, transport: null, nano: null };
        service.appSettings = { setAppSetting: vi.fn().mockName('setAppSetting') };
        service.detectUsbTransport = vi.fn().mockName('detectUsbTransport');
        service.loadTransport = vi.fn().mockName('loadTransport').mockRejectedValue({
            name: 'TransportOpenUserCancelled', message: 'User cancelled the device selection'
        });
        service.resetLedger = vi.fn().mockName('resetLedger');
        const notifications = { sendWarning: vi.fn().mockName('sendWarning') };
        service.notifications = notifications;
        service.ledgerStatus$ = { next: vi.fn().mockName('next') };

        expect(await service.loadLedger(false)).toBe(false);
        expect(service.lastUsbSelectionCancelled).toBe(true);
        expect(service.resetLedger).toHaveBeenCalled();
        expect(notifications.sendWarning).not.toHaveBeenCalled();
    });

    it('still distinguishes a real USB failure from user cancellation', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.isAndroidWeb = false;
        service.isDesktop = false;
        service.supportsWebUSB = true;
        service.supportsWebHID = false;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.NOT_CONNECTED, transport: null, nano: null };
        service.appSettings = { setAppSetting: vi.fn().mockName('setAppSetting') };
        service.detectUsbTransport = vi.fn().mockName('detectUsbTransport');
        service.loadTransport = vi.fn().mockName('loadTransport').mockRejectedValue(new Error('USB unavailable'));
        service.resetLedger = vi.fn().mockName('resetLedger');
        const notifications = { sendWarning: vi.fn().mockName('sendWarning') };
        service.notifications = notifications;
        service.ledgerStatus$ = { next: vi.fn().mockName('next') };

        expect(await service.loadLedger(false)).toBe(false);
        expect(service.lastUsbSelectionCancelled).toBe(false);
        expect(notifications.sendWarning).toHaveBeenCalled();
    });
});

describe('Ledger wallet identity guard and Android USB policy', () => {
    it('accepts the same seed/account on a different supported transport', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.configuringWallet = false;
        service.configuredWalletAccount = () => ({ id: 'nano_same', index: 4 });
        const getAccount = vi.fn().mockName('getLedgerAccount').mockResolvedValue({ address: 'xrb_same' });
        service.getLedgerAccount = getAccount;
        await expect(service.verifyConnectedWallet()).resolves.not.toThrow();
        expect(getAccount).toHaveBeenCalledWith(4);
    });

    it('updates a model hint only after the new hardware passes the same-seed address check', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.configuringWallet = false;
        service.transportMode = 'USB';
        service.ledger = { transport: { deviceModel: { id: 'nanoX' } } };
        service.configuredWalletAccount = () => ({ id: 'nano_saved', index: 0 });
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockResolvedValue({ address: 'nano_saved' });
        service.onVerifiedDeviceModel = vi.fn().mockName('onVerifiedDeviceModel');
        await service.verifyConnectedWallet();
        expect(service.onVerifiedDeviceModel).toHaveBeenCalledWith('nanoX');

        service.getLedgerAccount.mockResolvedValue({ address: 'nano_other_seed' });
        await expect(service.verifyConnectedWallet()).rejects.toThrowError('Ledger does not match the configured wallet.');
        expect(service.onVerifiedDeviceModel).toHaveBeenCalledTimes(1);
    });

    it('rejects a Ledger whose account is different from the configured wallet', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.configuringWallet = false;
        service.configuredWalletAccount = () => ({ id: 'nano_expected', index: 0 });
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockResolvedValue({ address: 'nano_other' });
        await expect(service.verifyConnectedWallet()).rejects.toThrowError('Ledger does not match the configured wallet.');
    });

    it('allows a different hardware wallet only during the explicit wallet setup operation', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.configuringWallet = true;
        service.configuredWalletAccount = () => ({ id: 'nano_previous', index: 0 });
        const getAccount = vi.fn().mockName('getLedgerAccount');
        service.getLedgerAccount = getAccount;
        await expect(service.verifyConnectedWallet()).resolves.not.toThrow();
        expect(getAccount).not.toHaveBeenCalled();
    });

    it('disconnects and explains a mismatch detected during periodic status checking', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.ledger = { status: LedgerStatus.READY };
        service.bluetoothGeneration = 0;
        service.pollingLedger = true;
        service.configuringWallet = false;
        service.configuredWalletAccount = () => ({ id: 'nano_original', index: 0 });
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockResolvedValue({ address: 'nano_different' });
        service.resetLedger = vi.fn().mockName('resetLedger');
        const sendWarning = vi.fn().mockName('sendWarning');
        service.notifications = { sendWarning };
        service.ledgerStatus$ = { next: vi.fn().mockName('next') };

        await service.checkLedgerStatus();

        expect(service.ledger.status).toBe(LedgerStatus.NOT_CONNECTED);
        expect(service.resetLedger).toHaveBeenCalled();
        expect(sendWarning).toHaveBeenCalledWith('Ledger does not match the configured wallet.', { identifier: 'ledger-wallet-mismatch', length: 10000 });
        expect(service.ledgerStatus$.next).toHaveBeenCalledWith({
            status: LedgerStatus.NOT_CONNECTED,
            statusText: 'Ledger does not match the configured wallet.'
        });
    });

    it('refuses USB on Android before trying to open a transport', async () => {
        const service = Object.create(LedgerService.prototype) as any;
        service.isAndroidWeb = true;
        service.isDesktop = false;
        service.transportMode = 'USB';
        service.ledger = { status: LedgerStatus.NOT_CONNECTED };
        service.ledgerStatus$ = { next: vi.fn().mockName('next') };
        const connect = vi.fn().mockName('loadTransport');
        service.loadTransport = connect;

        expect(await service.loadLedger()).toBe(false);
        expect(connect).not.toHaveBeenCalled();
        expect(service.ledgerStatus$.next).toHaveBeenCalledWith(expect.objectContaining({ status: LedgerStatus.NOT_CONNECTED,
            statusText: expect.stringMatching(/disabled on Android/) }));
    });
});

describe('Ledger signing session and status polling isolation (#58)', () => {
    function setup() {
        const service = Object.create(LedgerService.prototype) as any;
        service.ledger = { status: LedgerStatus.READY };
        service.bluetoothGeneration = 0;
        service.signingSessionActive = false;
        service.statusCheckInFlight = null;
        service.configuringWallet = true;
        service.ledgerStatus$ = { next: vi.fn().mockName('next') };
        service.getLedgerAccount = vi.fn().mockName('getLedgerAccount').mockResolvedValue({ address: 'nano_test' });
        return service;
    }

    it('waits for an already-running status check before the cache/sign sequence', async () => {
        const service = setup();
        let finishPoll: (value: any) => void;
        const pendingPoll = new Promise<any>(resolve => { finishPoll = resolve; });
        service.getLedgerAccount.mockReturnValue(pendingPoll);
        const poll = service.checkLedgerStatus();
        const sequence: string[] = [];
        const signing = service.withSigningSession(async () => {
            sequence.push('cache');
            sequence.push('sign');
            return 'signed';
        });

        await Promise.resolve();
        expect(sequence).toEqual([]);
        await service.checkLedgerStatus(); // Skipped, not a second concurrent APDU.
        expect(service.getLedgerAccount).toHaveBeenCalledTimes(1);

        finishPoll!({ address: 'nano_test' });
        await poll;
        expect(await signing).toBe('signed');
        expect(sequence).toEqual(['cache', 'sign']);
        await service.checkLedgerStatus();
        expect(service.getLedgerAccount).toHaveBeenCalledTimes(2);
    });

    it('skips periodic probes during a pending Ledger signature and resumes afterward', async () => {
        const service = setup();
        let finishSignature: () => void;
        const signature = new Promise<void>(resolve => { finishSignature = resolve; });
        const signing = service.withSigningSession(async () => {
            await signature;
            return 'approved';
        });
        await service.checkLedgerStatus();
        expect(service.getLedgerAccount).not.toHaveBeenCalled();
        finishSignature!();
        expect(await signing).toBe('approved');
        await service.checkLedgerStatus();
        expect(service.getLedgerAccount).toHaveBeenCalledTimes(1);
    });

    it('refuses overlapping user-initiated signatures and always releases the guard on error', async () => {
        const service = setup();
        let release: () => void;
        const blocked = new Promise<void>(resolve => { release = resolve; });
        const first = service.withSigningSession(async () => {
            await blocked;
            throw new Error('Transport disconnected');
        });
        await expect(service.withSigningSession(async () => 'second')).rejects.toThrowError(LedgerSigningBusyError);
        release!();
        await expect(first).rejects.toThrowError('Transport disconnected');
        expect(await service.withSigningSession(async () => 'manual retry')).toBe('manual retry');
    });

    it('invalidates a signing request if the BLE session changes while waiting for the poll', async () => {
        const service = setup();
        let finishPoll: (value: any) => void;
        service.getLedgerAccount.mockReturnValue(new Promise<any>(resolve => { finishPoll = resolve; }));
        const poll = service.checkLedgerStatus();
        const cache = vi.fn().mockName('cache').mockResolvedValue('cached');
        const signing = service.withSigningSession(cache);
        service.bluetoothGeneration++;
        finishPoll!({ address: 'nano_test' });
        await poll;
        await expect(signing).rejects.toThrowError(LedgerNotReadyError);
        expect(cache).not.toHaveBeenCalled();
    });

    it('classifies busy, refusal and connection problems without treating refusal as contention', () => {
        expect(getLedgerSigningIssue({ name: 'TransportRaceCondition' })).toBe('busy');
        expect(getLedgerSigningIssue({ id: 'TransportLocked' })).toBe('busy');
        expect(getLedgerSigningIssue(new LedgerSigningBusyError())).toBe('busy');
        expect(getLedgerSigningIssue({ statusCode: 0x6985, message: 'Conditions not satisfied' })).toBe('rejected');
        expect(getLedgerSigningIssue(new Error('Ledger device: UNKNOWN_ERROR (0x6985)'))).toBe('rejected');
        expect(getLedgerSigningIssue(new LedgerNotReadyError())).toBe('not-ready');
        expect(getLedgerSigningIssue({ name: 'NotAllowedError', message: 'Access denied' })).toBe('failed');
        expect(getLedgerSigningIssue(new Error('Ledger HID read timed out'))).toBe('timed-out');
        expect(getLedgerSigningIssue(new Error('Desktop Ledger sign-block response timed out'))).toBe('timed-out');
        expect(getLedgerSigningIssue(new Error('Desktop Ledger cache-block response timed out'))).toBe('timed-out');
    });
});

describe('Desktop Ledger IPC command correlation', () => {
    it('ignores stale, mismatched and untagged poll responses', async () => {
        const service = Object.create(LedgerService.prototype) as LedgerService;
        const messages = new Subject<any>();
        (service as any).desktopMessage$ = messages;
        const pending = service.getDesktopResponse('sign-block', 41);
        messages.next({ event: 'sign-block', data: { requestId: 40, signature: 'stale' } });
        messages.next({ event: 'account-details', data: { accountIndex: 0 } });
        messages.next({ event: 'sign-block', data: { requestId: 41, signature: 'expected' } });
        const result = await pending;
        expect(result.signature).toBe('expected');
        expect(messages.observers.length).toBe(0);
    });

    it('reserves desktop USB for address verification but not ordinary address reads', async () => {
        const service = Object.create(LedgerService.prototype) as LedgerService;
        service.isDesktop = true;
        service.transportMode = 'USB';
        const nativeRead = vi.fn().mockName('nativeRead').mockResolvedValue({ address: 'nano_example' });
        const reservation = vi.fn().mockName('withSigningSession').mockImplementation(async (op: () => Promise<any>) => op());
        service.getLedgerAccountDesktop = nativeRead;
        service.withSigningSession = reservation;

        expect((await service.getLedgerAccount(0, true)).address).toBe('nano_example');
        expect(reservation).toHaveBeenCalledTimes(1);
        expect(nativeRead).toHaveBeenCalledTimes(1);
        expect(nativeRead).toHaveBeenCalledWith(0, true);

        reservation.mockClear();
        nativeRead.mockClear();
        await service.getLedgerAccount(0, false);
        expect(reservation).not.toHaveBeenCalled();
        expect(nativeRead).toHaveBeenCalledTimes(1);
        expect(nativeRead).toHaveBeenCalledWith(0, false);
    });

    it('keeps hardware signing IPC pending until a physical decision rather than a timer', async () => {
        const service = Object.create(LedgerService.prototype) as LedgerService;
        const messages = new Subject<any>();
        (service as any).desktopMessage$ = messages;
        const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');

        const signing = service.getDesktopResponse('sign-block', 57);
        const caching = service.getDesktopResponse('cache-block', 58);
        const addressConfirmation = service.getDesktopResponse('account-details', 59, true);
        expect(timeoutSpy).not.toHaveBeenCalled();

        const backgroundRead = service.getDesktopResponse('account-details', 60, false);
        expect(timeoutSpy).toHaveBeenCalledTimes(1);
        expect(vi.mocked(timeoutSpy).mock.lastCall![1]).toBe(45000);

        // Stale account replies cannot finish an active address confirmation.
        messages.next({ event: 'account-details', data: { requestId: 60, address: 'background' } });
        messages.next({ event: 'sign-block', data: { requestId: 57, signature: 'signed' } });
        messages.next({ event: 'cache-block', data: { requestId: 58, signature: 'cached' } });
        messages.next({ event: 'account-details', data: { requestId: 59, address: 'confirmed' } });
        expect((await signing).signature).toBe('signed');
        expect((await caching).signature).toBe('cached');
        expect((await addressConfirmation).address).toBe('confirmed');
        expect((await backgroundRead).address).toBe('background');
        expect(messages.observers.length).toBe(0);
    });

    it('preserves user-denied APDU status instead of losing it at the IPC boundary', async () => {
        const service = Object.create(LedgerService.prototype) as LedgerService;
        const messages = new Subject<any>();
        (service as any).desktopMessage$ = messages;
        const pending = service.getDesktopResponse('sign-block', 42);
        messages.next({ event: 'sign-block', data: {
                requestId: 42, error: true, errorMessage: 'Denied by user', statusCode: 0x6985
            } });
        try {
            await pending;
            expect.fail('Expected rejected signature');
        }
        catch (error) {
            expect(getLedgerSigningIssue(error)).toBe('rejected');
        }
        expect(messages.observers.length).toBe(0);
    });
});
