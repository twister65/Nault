import { QrModalService, QRScanResult } from './services/qr-modal.service';
import { DeeplinkService } from './services/deeplink.service';
import { BalanceHeaderComponent } from './balance-header.component';
import { QrCameraAvailabilityService } from './services/qr-camera-availability.service';
import { expect, vi } from "vitest";
import { TestBed, fakeAsync, tick, waitForAsync } from '@angular/core/testing';
import { Renderer2 } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './services/api.service';
import { WebsocketService } from './services/websocket.service';
import { DesktopService } from './services/desktop.service';
import { AppComponent } from './app.component';
import { environment } from 'environments/environment';
import { WalletService } from './services/wallet.service';
import { WalletOverviewRefreshService } from './services/wallet-overview-refresh.service';
import { NotificationService } from './services/notification.service';
import { PoWApiKeyVaultService, PoWVaultUnlockError } from './services/pow-api-key-vault.service';
import { PowService } from './services/pow.service';
import { ComponentTestModule, isolateConstructorIO } from '../testing/component-test.module';

describe('AppComponent', () => {
    it('pulls down to refresh the menu while preserving left-swipe to close', () => {
        const app = TestBed.inject(AppComponent);
        const refresh = vi.spyOn(TestBed.inject(WalletOverviewRefreshService), 'refresh').mockResolvedValue(undefined);
        const nav = { scrollTop: 0 } as HTMLElement;
        const touch = (x: number, y: number) => [{ clientX: x, clientY: y }] as unknown as TouchList;
        app.navExpanded = true;
        app.onNavTouchStart({ touches: touch(100, 90), currentTarget: nav } as unknown as TouchEvent);
        app.onNavTouchEnd({ changedTouches: touch(105, 195), currentTarget: nav } as unknown as TouchEvent);
        expect(refresh).toHaveBeenCalledTimes(1);

        app.onNavTouchStart({ touches: touch(150, 100), currentTarget: nav } as unknown as TouchEvent);
        app.onNavTouchEnd({ changedTouches: touch(40, 100), currentTarget: nav } as unknown as TouchEvent);
        expect(app.navExpanded).toBe(false);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('does not refresh the menu while scrolled down', () => {
        const app = TestBed.inject(AppComponent);
        const refresh = vi.spyOn(TestBed.inject(WalletOverviewRefreshService), 'refresh').mockResolvedValue(undefined);
        const nav = { scrollTop: 80 } as HTMLElement;
        app.navExpanded = true;
        app.onNavTouchStart({ touches: [{ clientX: 50, clientY: 50 }], currentTarget: nav } as any);
        app.onNavTouchEnd({ changedTouches: [{ clientX: 50, clientY: 200 }], currentTarget: nav } as any);
        expect(refresh).not.toHaveBeenCalled();
    });

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            // The controller-only tests do not render a host view, so Renderer2 needs
            // an explicit double. The existing smoke tests still render the real UI.
            providers: [
                AppComponent,
                { provide: Renderer2, useValue: { addClass: () => { }, removeClass: () => { } } }
            ]
        }).compileComponents();
    }));
    it('reads the current theme again on focus and page restoration without a media change event', () => {
        const app = TestBed.inject(AppComponent);
        const originalClasses = document.body.className;
        let dark = true;
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: dark })));
        const camera = vi.spyOn(app, 'refreshQrCameraAvailability').mockResolvedValue(undefined);
        try {
            app.onThemePageShow();
            expect(document.body.classList.contains('dark-mode')).toBe(true);
            expect(document.body.classList.contains('light-mode')).toBe(false);
            dark = false;
            app.onQrCameraFocus();
            expect(document.body.classList.contains('light-mode')).toBe(true);
            expect(document.body.classList.contains('dark-mode')).toBe(false);
            expect(camera).toHaveBeenCalledOnce();
            dark = true;
            app.onThemePageShow();
            expect(document.body.classList.contains('dark-mode')).toBe(true);
            expect(document.body.classList.contains('light-mode')).toBe(false);
        } finally {
            vi.unstubAllGlobals();
            camera.mockRestore();
            document.body.className = originalClasses;
        }
    });

    it('automatically attempts the enrolled software passkey and requires password after cancellation', async () => {
        const app = TestBed.inject(AppComponent);
        const wallet = app.walletService;
        vi.spyOn(wallet, 'isConfigured').mockReturnValue(true);
        wallet.wallet.locked = true;
        vi.spyOn(wallet, 'isLegacySoftwareWallet').mockReturnValue(false);
        vi.spyOn(wallet, 'getDeviceUnlockBinding').mockReturnValue('software-binding');
        vi.spyOn(app.deviceUnlock, 'has').mockReturnValue(true);
        const passkey = vi.spyOn(app.deviceUnlock, 'unlock').mockRejectedValue(new Error('Cancelled'));
        const password = vi.spyOn(wallet, 'unlockWallet').mockResolvedValue(false);
        const gate = app.authenticateRestoredWallet();
        await Promise.resolve();
        await Promise.resolve();
        expect(passkey).toHaveBeenCalledExactlyOnceWith('wallet', 'software-binding');
        expect(app.startupWalletRequired()).toBe(true);
        expect(app.startupWalletError()).toBe('device-unlock.failed');
        expect(app.startupReady()).toBe(false);
        app.startupWalletPassword = 'wrong';
        await app.unlockStartupWalletWithPassword();
        expect(app.startupWalletRequired()).toBe(true);
        password.mockResolvedValue(true);
        app.startupWalletPassword = 'correct';
        await app.unlockStartupWalletWithPassword();
        await gate;
        expect(app.startupWalletRequired()).toBe(false);
        expect(app.startupWalletPassword).toBe('');
    });

    it('automatically uses an enrolled Ledger passkey without unlocking a software wallet', async () => {
        const app = TestBed.inject(AppComponent);
        vi.spyOn(app.ledgerAppAccess, 'binding', 'get').mockReturnValue('ledger-binding');
        const verify = vi.spyOn(app.ledgerAppAccess, 'verify').mockResolvedValue(true);
        vi.spyOn(app.deviceUnlock, 'has').mockReturnValue(true);
        const passkey = vi.spyOn(app.deviceUnlock, 'unlock').mockResolvedValue('local password');
        const software = vi.spyOn(app.walletService, 'unlockWallet');
        await app.authenticateRestoredWallet(true);
        expect(passkey).toHaveBeenCalledExactlyOnceWith('ledger', 'ledger-binding');
        expect(verify).toHaveBeenCalledExactlyOnceWith('local password');
        expect(software).not.toHaveBeenCalled();
        expect(app.startupWalletRequired()).toBe(false);
    });

    it('offers saved PoW vault unlock independently of wallet RPC and PoW choice', () => {
        const app = TestBed.inject(AppComponent);
        const vault = TestBed.inject(PoWApiKeyVaultService);
        const hasVault = vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        const unlocked = vi.spyOn(vault, 'isUnlocked', 'get').mockReturnValue(false);
        const saved = app.settings.settings;
        for (const source of ['best', 'nanoTo', 'server', 'custom', 'clientCPU', 'clientWebGL'] as const) {
            saved.powSource = source;
            for (const rpc of ['https://rainstorm.city/api', 'https://rpc.nano.to/']) {
                saved.serverAPI = rpc;
                app.offerPowVaultUnlock();
                expect(app.showPowVaultUnlock).toBe(true);
            }
        }
        hasVault.mockReturnValue(false);
        app.offerPowVaultUnlock();
        expect(app.showPowVaultUnlock).toBe(false);
        hasVault.mockReturnValue(true);
        unlocked.mockReturnValue(true);
        app.offerPowVaultUnlock();
        expect(app.showPowVaultUnlock).toBe(false);
    });
    it('requires explicit passphrase unlock after restart without retaining it', async () => {
        const app = TestBed.inject(AppComponent);
        const vault = TestBed.inject(PoWApiKeyVaultService);
        const unlock = vi.spyOn(vault, 'unlock').mockResolvedValue(undefined);
        const refresh = vi.spyOn(TestBed.inject(PowService), 'syncProviderFromSettings').mockReturnValue(undefined);
        const resolveDecision = vi.spyOn(vault, 'resolveStartupUnlockDecision').mockReturnValue(undefined);
        app.showPowVaultUnlock = true;
        app.powVaultUnlockPassphrase = 'a secret phrase for work';
        await app.unlockPowVaultOnStartup();
        expect(unlock).toHaveBeenCalledTimes(1);
        expect(unlock).toHaveBeenCalledWith('a secret phrase for work');
        expect(app.showPowVaultUnlock).toBe(false);
        expect(app.powVaultUnlockPassphrase).toBe('');
        expect(resolveDecision).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledWith(true);
        app.showPowVaultUnlock = true;
        app.powVaultUnlockPassphrase = 'wrong';
        unlock.mockRejectedValue(new Error('failed'));
        await app.unlockPowVaultOnStartup();
        expect(app.showPowVaultUnlock).toBe(true);
        expect(app.powVaultUnlockError).toBe(true);
        expect(app.powVaultUnlockPassphrase).toBe('');
        expect(resolveDecision).toHaveBeenCalledTimes(1);
        app.dismissPowVaultPrompt();
        expect(app.showPowVaultUnlock).toBe(false);
        expect(resolveDecision).toHaveBeenCalledTimes(2);
    });

    it('shows remaining vault attempts and closes the startup prompt on erasure', async () => {
        const app = TestBed.inject(AppComponent);
        const vault = TestBed.inject(PoWApiKeyVaultService);
        const unlock = vi.spyOn(vault, 'unlock').mockRejectedValue(new PoWVaultUnlockError(2, false));
        const refresh = vi.spyOn(TestBed.inject(PowService), 'syncProviderFromSettings').mockReturnValue(undefined);
        const resolve = vi.spyOn(vault, 'resolveStartupUnlockDecision').mockReturnValue(undefined);
        const notify = vi.spyOn(TestBed.inject(NotificationService), 'sendError').mockReturnValue(undefined);

        app.showPowVaultUnlock = true;
        app.powVaultUnlockPassphrase = 'bad password one';
        await app.unlockPowVaultOnStartup();
        expect(app.showPowVaultUnlock).toBe(true);
        expect(app.powVaultUnlockError).toBe(true);
        expect(app.powVaultUnlockErrorKey).toBe('configure-app.pow-api-vault.unlock-incorrect');
        expect(app.powVaultUnlockRemainingAttempts).toBe(2);
        expect(resolve).not.toHaveBeenCalled();

        unlock.mockRejectedValue(new PoWVaultUnlockError(0, true));
        app.powVaultUnlockPassphrase = 'bad password three';
        await app.unlockPowVaultOnStartup();
        expect(app.showPowVaultUnlock).toBe(false);
        expect(app.powVaultUnlockPassphrase).toBe('');
        expect(resolve).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledWith(true);
        expect(notify).toHaveBeenCalledTimes(1);
    });

    it('detects video for both Desktop and PWA without starting capture', async () => {
        const app = TestBed.createComponent(BalanceHeaderComponent).componentInstance;
        const desktop = environment.desktop;
        const camera = TestBed.inject(QrCameraAvailabilityService);
        const getUserMedia = vi.fn();
        const enumerateDevices = vi.fn<MediaDevices['enumerateDevices']>().mockResolvedValue([{ kind: 'videoinput' } as MediaDeviceInfo]);
        const media = { enumerateDevices, getUserMedia } as unknown as MediaDevices;
        try {
            for (const isDesktop of [false, true]) {
                environment.desktop = isDesktop;
                await camera.refresh(media);
                expect(app.canScanQr).toBe(true);
                enumerateDevices.mockResolvedValueOnce([{ kind: 'audioinput' } as MediaDeviceInfo]);
                await camera.refresh(media);
                expect(app.canScanQr).toBe(false);
            }
            expect(getUserMedia).not.toHaveBeenCalled();
        } finally {
            environment.desktop = desktop;
            camera.stop();
        }
    });

    it('opens the appropriate QR modal and keeps the originating page on cancellation', async () => {
        const app = TestBed.createComponent(BalanceHeaderComponent).componentInstance;
        const configured = vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const open = vi.spyOn(TestBed.inject(QrModalService), 'openQR').mockRejectedValue(undefined);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const enumerateDevices = vi.fn<MediaDevices['enumerateDevices']>().mockResolvedValue([
            { kind: 'videoinput' } as MediaDeviceInfo
        ]);
        const media = { enumerateDevices } as unknown as MediaDevices;
        expect(app.canScanQr).toBe(false);
        await TestBed.inject(QrCameraAvailabilityService).refresh(media);
        expect(app.canScanQr).toBe(true);
        expect(app.qrLabel).toBe('wallet-qr.import');
        await app.openQrScanner();
        expect(open).toHaveBeenCalledWith('balance-header', 'walletTransfer', expect.any(AbortSignal));
        expect(navigate).not.toHaveBeenCalled();
        open.mockClear();

        configured.mockReturnValue(true);
        expect(app.qrLabel).toBe('general.scan-qr-code');
        expect(app.canScanQr).toBe(true);
        await app.openQrScanner();
        expect(open).toHaveBeenCalledWith('balance-header', 'deeplink', expect.any(AbortSignal));
        expect(navigate).not.toHaveBeenCalled();
        open.mockClear();

        enumerateDevices.mockResolvedValue([{ kind: 'audioinput' } as MediaDeviceInfo]);
        await TestBed.inject(QrCameraAvailabilityService).refresh(media);
        expect(app.canScanQr).toBe(false);
        await app.openQrScanner();
        expect(open).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();

        enumerateDevices.mockResolvedValue([{ kind: 'videoinput' } as MediaDeviceInfo]);
        await TestBed.inject(QrCameraAvailabilityService).refresh(media);
        expect(app.canScanQr).toBe(true);
        enumerateDevices.mockRejectedValue(new Error('Permission denied'));
        await TestBed.inject(QrCameraAvailabilityService).refresh(media);
        expect(app.canScanQr).toBe(false);
    });

    it('prevents duplicate balance scanner openings and dispatches a successful encrypted transfer', async () => {
        const fixture = TestBed.createComponent(BalanceHeaderComponent);
        const app = fixture.componentInstance;
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const navigate = vi.spyOn(TestBed.inject(DeeplinkService), 'navigate').mockReturnValue(true);
        let resolve!: (value: QRScanResult) => void;
        const open = vi.spyOn(TestBed.inject(QrModalService), 'openQR').mockImplementation(() =>
            new Promise<QRScanResult>(done => { resolve = done; }));
        await TestBed.inject(QrCameraAvailabilityService).refresh({
            enumerateDevices: async () => [{ kind: 'videoinput' }]
        } as unknown as MediaDevices);
        const pending = app.openQrScanner();
        await app.openQrScanner();
        expect(open).toHaveBeenCalledTimes(1);
        expect(app.canScanQr).toBe(false);
        resolve({ reference: 'balance-header', content: 'validated wallet transfer' });
        await pending;
        expect(navigate).toHaveBeenCalledWith('validated wallet transfer');
        expect(app.canScanQr).toBe(true);
        const next = app.openQrScanner();
        const signal = open.mock.calls[1][2];
        fixture.destroy();
        expect(signal?.aborted).toBe(true);
        resolve({ reference: 'balance-header', content: 'late result' });
        await next;
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('ignores a stale camera enumeration after a newer device check', async () => {
        const app = TestBed.createComponent(BalanceHeaderComponent).componentInstance;
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(true);
        let resolveFirst!: (devices: MediaDeviceInfo[]) => void;
        const enumerateDevices = vi.fn<MediaDevices['enumerateDevices']>()
            .mockReturnValueOnce(new Promise<MediaDeviceInfo[]>(resolve => { resolveFirst = resolve; }))
            .mockResolvedValueOnce([]);
        const media = { enumerateDevices } as unknown as MediaDevices;
        const first = TestBed.inject(QrCameraAvailabilityService).refresh(media);
        await TestBed.inject(QrCameraAvailabilityService).refresh(media);
        resolveFirst([{ kind: 'videoinput' } as MediaDeviceInfo]);
        await first;
        expect(app.canScanQr).toBe(false);
    });

    it('constructs the application with its real dependency graph', () => {
        expect(TestBed.createComponent(AppComponent).componentInstance).toBeTruthy();
    });
    it('retries a failed initial price fetch and keeps refreshing after later errors', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        const price = vi.spyOn(app.price, 'getPrice').mockReturnValueOnce(Promise.reject(new Error('offline'))).mockReturnValueOnce(Promise.resolve(1));
        void app.updateFiatPrices().catch(() => { });
        tick(0);
        expect(price).toHaveBeenCalledTimes(1);
        tick(app.fiatTimeout);
        expect(price).toHaveBeenCalledTimes(2);
        app.ngOnDestroy();
        tick(app.fiatTimeout);
        expect(price).toHaveBeenCalledTimes(2);
    }));

    it('does not request CoinGecko on startup or periodic refresh while fiat display is disabled', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        app.settings.settings.displayCurrency = '';
        const price = vi.spyOn(app.price, 'getPrice').mockResolvedValue(1);

        void (app as any).loadInitialFiatPrice();
        tick(0);
        tick(app.fiatTimeout * 2);
        expect(price).not.toHaveBeenCalled();

        // The timer remains available when the user re-enables fiat prices.
        app.settings.settings.displayCurrency = 'EUR';
        tick(app.fiatTimeout);
        expect(price).toHaveBeenCalledExactlyOnceWith('EUR');

        app.settings.settings.displayCurrency = '';
        tick(app.fiatTimeout);
        expect(price).toHaveBeenCalledTimes(1);
        app.ngOnDestroy();
    }));

    it('keeps the USD default for an absent fiat setting without overriding the explicit opt-out', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        (app.settings.settings as any).displayCurrency = undefined;
        const price = vi.spyOn(app.price, 'getPrice').mockResolvedValue(1);
        void app.updateFiatPrices();
        tick(0);
        expect(price).toHaveBeenCalledExactlyOnceWith('USD');
        app.ngOnDestroy();
    }));

    it('keeps a failed FIAT price request silent on first launch without a wallet', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const fetch = vi.spyOn(app, 'updateFiatPrices').mockRejectedValue(new Error('CoinGecko unavailable'));
        const notifications = TestBed.inject(NotificationService);
        const warn = vi.spyOn(notifications, 'sendWarning').mockReturnValue(undefined);
        const clear = vi.spyOn(notifications, 'removeNotification').mockReturnValue(undefined);
        const network = vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockReturnValue(undefined as never);

        void (app as any).loadInitialFiatPrice();
        tick(0);

        expect(fetch).toHaveBeenCalledTimes(1); // The price retry policy remains unchanged.
        expect(warn).not.toHaveBeenCalled();
        expect(clear).toHaveBeenCalledWith('price-adblock');
        expect(network).not.toHaveBeenCalled(); // No connectivity probe is needed for onboarding.
    }));

    it('still warns about failed FIAT prices for a configured wallet while online', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        app.nodeService.internetRecoveryPending = false;
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(true);
        vi.spyOn(app, 'updateFiatPrices').mockRejectedValue(new Error('CoinGecko unavailable'));
        const network = vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockResolvedValue(true);
        const warn = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning').mockReturnValue(undefined);

        void (app as any).loadInitialFiatPrice();
        tick(0);

        expect(network).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/issue retrieving latest nano price/), expect.objectContaining({ identifier: 'price-adblock' }));
    }));

    it('does not report an ad blocker if the configured wallet is offline', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        app.nodeService.internetRecoveryPending = true;
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(true);
        vi.spyOn(app, 'updateFiatPrices').mockRejectedValue(new Error('offline'));
        const warn = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning').mockReturnValue(undefined);

        void (app as any).loadInitialFiatPrice();
        tick(0);

        expect(warn).not.toHaveBeenCalled();
    }));

    it('does not show a stale FIAT warning if the wallet is removed during the connectivity check', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        app.nodeService.internetRecoveryPending = false;
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        const configured = vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(true);
        vi.spyOn(app, 'updateFiatPrices').mockRejectedValue(new Error('CoinGecko unavailable'));
        let resolveOnline: (online: boolean) => void = () => { };
        vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockReturnValue(new Promise<boolean>(resolve => { resolveOnline = resolve; }));
        const warn = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning').mockReturnValue(undefined);

        void (app as any).loadInitialFiatPrice();
        tick(0);
        configured.mockReturnValue(false);
        resolveOnline(true);
        tick(0);

        expect(warn).not.toHaveBeenCalled();
    }));

    it('refreshes FIAT once after selected WS reconnects following offline startup', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        const refresh = vi.spyOn(app, 'updateFiatPrices').mockResolvedValue(undefined);
        app.settings.settings.serverWS = 'wss://rainstorm.city/websocket';
        app.onNetworkOffline();
        const ws = TestBed.inject(WebsocketService);
        ws.socket.connected = true;
        ws.connected$.next();
        tick(0);
        expect(app.nodeService.internetRecoveryPending).toBe(false);
        expect(refresh).toHaveBeenCalledTimes(1);
    }));

    it('checks RPC immediately on WebSocket failure for a known built-in node', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        const ws = TestBed.inject(WebsocketService);
        app.settings.settings.serverName = 'nanoslo';
        app.settings.settings.serverAPI = 'https://nanoslo.0x.no/proxy';
        app.settings.settings.serverWS = 'wss://nanoslo.0x.no/websocket';
        const check = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockResolvedValue(undefined);
        ws.connectionFailure$.next('wss://nanoslo.0x.no/websocket');
        ws.connectionFailure$.next('wss://nanoslo.0x.no/websocket');
        expect(check).toHaveBeenCalledTimes(1);
        tick(0);
        ws.connectionFailure$.next('wss://nanoslo.0x.no/websocket');
        expect(check).toHaveBeenCalledTimes(1); // Cooldown prevents repeated probes.
    }));

    it('ignores stale WS errors, explicit custom RPCs and offline mode', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        const ws = TestBed.inject(WebsocketService);
        const check = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockResolvedValue(undefined);
        app.settings.settings.serverName = 'nanoslo';
        app.settings.settings.serverAPI = 'https://nanoslo.0x.no/proxy';
        app.settings.settings.serverWS = 'wss://nanoslo.0x.no/websocket';
        ws.connectionFailure$.next('wss://old.example/ws');
        app.settings.settings.serverName = 'custom';
        ws.connectionFailure$.next('wss://nanoslo.0x.no/websocket');
        app.settings.settings.serverName = 'offline';
        ws.connectionFailure$.next('wss://nanoslo.0x.no/websocket');
        expect(check).not.toHaveBeenCalled();
        tick(0);
    }));

    it('silently reconnects WebSocket after automatic failover without a wallet', () => {
        const app = TestBed.inject(AppComponent);
        const configured = vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const notice = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning').mockReturnValue(undefined);
        const reconnect = vi.spyOn(TestBed.inject(WebsocketService), 'forceReconnect').mockImplementation(() => {
        });
        (app as any).handleServerFailover('SpyNano', 'SomeNano');
        expect(notice).not.toHaveBeenCalled();
        expect(reconnect).toHaveBeenCalledTimes(1);

        configured.mockReturnValue(true);
        (app as any).handleServerFailover('SpyNano', 'SomeNano');
        expect(notice).toHaveBeenCalledTimes(1);
        expect(reconnect).toHaveBeenCalledTimes(2);
    });

    it('detects native Electron offline/online transitions when browser events are absent', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        const native = vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockReturnValueOnce(Promise.resolve(true)).mockReturnValueOnce(Promise.resolve(false)).mockReturnValueOnce(Promise.resolve(false)).mockReturnValueOnce(Promise.resolve(true));
        const offline = vi.spyOn(app, 'onNetworkOffline');
        const online = vi.spyOn(app, 'onNetworkOnline').mockImplementation(() => {
        });
        (app as any).pollNativeNetwork();
        tick(0);
        expect(offline).not.toHaveBeenCalled();
        expect(online).not.toHaveBeenCalled();
        (app as any).pollNativeNetwork();
        tick(0);
        expect(offline).toHaveBeenCalledTimes(1);
        expect(app.nodeService.internetRecoveryPending).toBe(true);
        (app as any).pollNativeNetwork();
        tick(0);
        expect(offline).toHaveBeenCalledTimes(1);
        (app as any).pollNativeNetwork();
        tick(0);
        expect(online).toHaveBeenCalledTimes(1);
        expect(native).toHaveBeenCalledTimes(4);
    }));

    it('ignores absent native network status in browser/PWA', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockResolvedValue(null);
        const offline = vi.spyOn(app, 'onNetworkOffline').mockReturnValue(undefined);
        const online = vi.spyOn(app, 'onNetworkOnline').mockReturnValue(undefined);
        (app as any).pollNativeNetwork();
        tick(0);
        expect(offline).not.toHaveBeenCalled();
        expect(online).not.toHaveBeenCalled();
    }));

    it('stops native network monitoring when the component is destroyed', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        const check = vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockResolvedValue(true);
        (app as any).startNativeNetworkMonitor();
        tick(3000);
        expect(check).toHaveBeenCalledTimes(2);
        app.ngOnDestroy();
        tick(6000);
        expect(check).toHaveBeenCalledTimes(2);
    }));

    it('retains Rainstorm on cable loss and restores its WebSocket without a synthetic RPC probe', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverName = 'rainstorm';
        app.settings.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.settings.serverWS = 'wss://rainstorm.city/websocket';
        const probe = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockResolvedValue(undefined);
        const ws = TestBed.inject(WebsocketService);
        const reconnect = vi.spyOn(ws, 'forceReconnect').mockImplementation(() => {
        });
        app.onNetworkOffline();
        expect(app.nodeService.internetRecoveryPending).toBe(true);
        ws.connectionFailure$.next('wss://rainstorm.city/websocket');
        expect(probe).not.toHaveBeenCalled();
        // The old socket can still appear connected after unplugging Ethernet.
        // Recovery must force a fresh handshake rather than trusting that flag.
        ws.socket.connected = true;
        app.onNetworkOnline();
        tick(0);
        expect(reconnect).toHaveBeenCalledTimes(1);
        expect(probe).not.toHaveBeenCalled();
        ws.socket.connected = true;
        ws.connected$.next();
        tick(0);
        expect(app.settings.settings.serverName).toBe('rainstorm');
        expect(app.nodeService.internetRecoveryPending).toBe(false);
        expect(probe).not.toHaveBeenCalled();
    }));

    it('keeps a configured wallet on its original RPC until balance recovery completes', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverName = 'twister32-rsnano';
        app.settings.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        app.settings.settings.serverWS = 'wss://twister32.changeip.net/ws';
        const wallet = TestBed.inject(WalletService);
        vi.spyOn(wallet, 'isConfigured').mockReturnValue(true);
        app.wallet.accounts = [{ id: 'nano_test' } as any];
        let finishRefresh: () => void = () => { };
        const refresh = vi.spyOn(wallet, 'reloadBalances').mockReturnValue(new Promise<void>(resolve => { finishRefresh = resolve; }));
        const api = TestBed.inject(ApiService);
        const fallback = vi.spyOn(api, 'checkNodeAvailability').mockReturnValue(undefined as never);
        const ws = TestBed.inject(WebsocketService);
        const reconnect = vi.spyOn(ws, 'forceReconnect').mockImplementation(() => {
        });

        app.onNetworkOffline();
        ws.socket.connected = true;
        ws.connected$.next();
        tick(0);
        expect(app.nodeService.internetRecoveryPending).toBe(true);
        expect(app.settings.settings.serverName).toBe('twister32-rsnano');
        expect(fallback).not.toHaveBeenCalled();
        expect(refresh).toHaveBeenCalled();

        // A WS handshake alone did not clear the guard. A real RPC refresh does.
        app.nodeService.setOnline();
        finishRefresh();
        tick(0);
        expect(app.nodeService.internetRecoveryPending).toBe(false);
        expect(app.settings.settings.serverName).toBe('twister32-rsnano');
        // The WS already completed a fresh handshake: a second forced reconnect
        // would generate a redundant wallet balance read and another failure cycle.
        expect(reconnect).not.toHaveBeenCalled();
        app.ngOnDestroy();
    }));

    it('reopens an exhausted WS after wallet RPC recovers without a fresh handshake', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverName = 'twister32-rsnano';
        app.settings.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        app.settings.settings.serverWS = 'wss://twister32.changeip.net/ws';
        const wallet = TestBed.inject(WalletService);
        vi.spyOn(wallet, 'isConfigured').mockReturnValue(true);
        app.wallet.accounts = [{ id: 'nano_test' } as any];
        const refresh = vi.spyOn(wallet, 'reloadBalances').mockResolvedValue(undefined);
        const ws = TestBed.inject(WebsocketService);
        const reconnect = vi.spyOn(ws, 'forceReconnect').mockImplementation(() => {
        });

        app.onNetworkOffline();
        app.onNetworkOnline();
        tick(0);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(reconnect).toHaveBeenCalledTimes(1);
        expect(app.nodeService.internetRecoveryPending).toBe(false);
        expect(app.settings.settings.serverName).toBe('twister32-rsnano');
        app.ngOnDestroy();
    }));

    it('does not rotate the selected wallet node on the first RPC failure after airplane mode', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverName = 'rainstorm';
        app.settings.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.settings.serverWS = 'wss://rainstorm.city/websocket';
        const wallet = TestBed.inject(WalletService);
        vi.spyOn(wallet, 'isConfigured').mockReturnValue(true);
        app.wallet.accounts = [{ id: 'nano_test' } as any];
        const refresh = vi.spyOn(wallet, 'reloadBalances').mockImplementation(() => Promise.reject(new Error('transient RPC timeout')));
        const api = TestBed.inject(ApiService);
        const fallback = vi.spyOn(api, 'checkNodeAvailability').mockReturnValue(undefined as never);
        const ws = TestBed.inject(WebsocketService);
        vi.spyOn(ws, 'forceReconnect').mockImplementation(() => {
        });

        app.onNetworkOffline();
        app.onNetworkOnline();
        tick(0);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(app.nodeService.internetRecoveryPending).toBe(true);
        expect(app.settings.settings.serverName).toBe('rainstorm');
        expect(fallback).not.toHaveBeenCalled();
        app.ngOnDestroy();
    }));

    it('does not clear Internet outage state when native network is still offline', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverWS = 'wss://rainstorm.city/websocket';
        vi.spyOn(TestBed.inject(DesktopService), 'isNetworkOnline').mockResolvedValue(false);
        app.onNetworkOffline();
        const ws = TestBed.inject(WebsocketService);
        ws.socket.connected = true;
        ws.connected$.next();
        tick(0);
        expect(app.nodeService.internetRecoveryPending).toBe(true);
    }));

    it('does not show the persistent node error during first-run network loss', () => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://nanoslo.0x.no/proxy';
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const sendError = vi.spyOn(TestBed.inject(NotificationService), 'sendError').mockReturnValue(undefined);
        app.onNetworkOffline();
        expect(app.nodeService.node.status).toBe(false);
        expect(sendError).not.toHaveBeenCalled();
    });

    it('does not probe a default RsNano RPC on first start without a wallet and with WS configured', () => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverName = 'twister32-rsnano';
        app.settings.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        app.settings.settings.serverWS = 'wss://twister32.changeip.net/ws';
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const probe = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockResolvedValue(undefined);
        (app as any).probeInitialEmptyWalletRpc();
        expect(probe).not.toHaveBeenCalled();
    });

    it('retains silent startup discovery for an RPC-only node without a wallet', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.org/proxy';
        app.settings.settings.serverWS = null;
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const probe = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockResolvedValue(undefined);
        (app as any).probeInitialEmptyWalletRpc();
        expect(probe).toHaveBeenCalledTimes(1);
        expect(probe).toHaveBeenCalledWith(true);
        tick(0);
    }));

    it('does not restart RPC discovery on network recovery while an empty-wallet WS is connected', async () => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        app.settings.settings.serverWS = 'wss://twister32.changeip.net/ws';
        app.wallet.accounts = [];
        vi.spyOn(TestBed.inject(WalletService), 'isConfigured').mockReturnValue(false);
        const probe = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockReturnValue(undefined as never);
        const ws = TestBed.inject(WebsocketService);
        ws.socket.connected = true;
        await (app as any).recoverAfterNetworkReturn();
        expect(probe).not.toHaveBeenCalled();
    });

    it('localizes automatic wallet locking with the configured singular/plural duration', async () => {
        const app = TestBed.inject(AppComponent);
        const translate = TestBed.inject(TranslocoService);
        const notify = vi.spyOn(TestBed.inject(NotificationService), 'sendSuccess').mockReturnValue(undefined);
        const lock = vi.spyOn(TestBed.inject(WalletService), 'lockWallet').mockImplementation(() => {
            app.wallet.locked = true;
            return true;
        });
        await firstValueFrom(translate.load('fr'));
        await firstValueFrom(translate.load('en'));
        const originalLang = translate.getActiveLang();
        try {
            for (const [language, minutes, expected] of [
                ['fr', 1, 'Votre portefeuille a été automatiquement verrouillé après 1 minute d’inactivité.'],
                ['fr', 30, 'Votre portefeuille a été automatiquement verrouillé après 30 minutes d’inactivité.'],
                ['en', 1, 'Wallet automatically locked after 1 minute of inactivity.'],
                ['en', 15, 'Wallet automatically locked after 15 minutes of inactivity.']
            ] as const) {
                translate.setActiveLang(language);
                app.settings.settings.lockInactivityMinutes = minutes;
                app.wallet.password = 'test-password';
                app.wallet.locked = false;
                app.inactiveSeconds = minutes * 60 - 2;
                lock.mockClear();
                notify.mockClear();

                (app as any).checkWalletInactivity();
                expect(lock).not.toHaveBeenCalled();
                expect(notify).not.toHaveBeenCalled();
                (app as any).checkWalletInactivity();
                expect(lock).toHaveBeenCalledTimes(1);
                expect(notify).toHaveBeenCalledWith(expected);
                (app as any).checkWalletInactivity();
                expect(notify).toHaveBeenCalledTimes(1);
            }
        } finally {
            translate.setActiveLang(originalLang);
        }
    });

    it('does not announce an automatic lock when disabled, unprotected, already locked or unsuccessful', () => {
        const app = TestBed.inject(AppComponent);
        const lock = vi.spyOn(TestBed.inject(WalletService), 'lockWallet').mockReturnValue(false);
        const notify = vi.spyOn(TestBed.inject(NotificationService), 'sendSuccess').mockReturnValue(undefined);
        app.inactiveSeconds = 1800;
        app.wallet.password = 'test-password';
        app.wallet.locked = false;
        app.settings.settings.lockInactivityMinutes = 0;
        (app as any).checkWalletInactivity();
        expect(lock).not.toHaveBeenCalled();

        app.settings.settings.lockInactivityMinutes = 30;
        app.wallet.password = '';
        (app as any).checkWalletInactivity();
        app.wallet.password = 'test-password';
        app.wallet.locked = true;
        (app as any).checkWalletInactivity();
        expect(lock).not.toHaveBeenCalled();

        app.wallet.locked = false;
        (app as any).checkWalletInactivity();
        expect(lock).toHaveBeenCalledTimes(1);
        expect(notify).not.toHaveBeenCalled();
    });

    it('resets the inactivity counter when the user interacts', () => {
        const app = TestBed.createComponent(AppComponent).componentInstance;
        app.inactiveSeconds = 30;
        app.updateIdleTime();
        expect(app.inactiveSeconds).toBe(0);
    });

    it('checks an RPC-only server and clears the offline alert after Wi-Fi returns', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        app.settings.settings.serverWS = null;
        const rpc = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockImplementation(async () => {
            app.nodeService.setOnline(); // ApiService does this when a real RPC succeeds.
            return;
        });
        const ws = vi.spyOn(TestBed.inject(WebsocketService), 'forceReconnect').mockImplementation(() => {
        });

        app.onNetworkOffline();
        expect(app.nodeService.node.status).toBe(false);
        app.onNetworkOnline();
        tick(0);

        expect(rpc).toHaveBeenCalledTimes(1);
        expect(app.nodeService.node.status).toBe(true);
        expect(ws).not.toHaveBeenCalled(); // No WebSocket is configured for RPC-only nodes.
    }));

    it('keeps the offline alert on an RPC-only failure and retries after a delay', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = 'https://example.test/proxy';
        app.settings.settings.serverWS = null;
        let calls = 0;
        const rpc = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockImplementation(async () => {
            calls++;
            if (calls === 1)
                throw new Error('No network');
            app.nodeService.setOnline();
            return;
        });

        app.onNetworkOffline();
        app.onNetworkOnline();
        tick(0);
        expect(app.nodeService.node.status).toBe(false);
        expect(rpc).toHaveBeenCalledTimes(1);
        tick(1000);
        expect(rpc).toHaveBeenCalledTimes(2);
        expect(app.nodeService.node.status).toBe(true);
    }));

    it('does not probe wallet RPC in the explicit offline mode', fakeAsync(() => {
        const app = TestBed.inject(AppComponent);
        app.settings.settings.serverAPI = null;
        const rpc = vi.spyOn(TestBed.inject(ApiService), 'checkNodeAvailability').mockImplementation(() => {
          return undefined as never;
        });
        app.onNetworkOnline();
        tick(0);
        expect(rpc).not.toHaveBeenCalled();
    }));
});
