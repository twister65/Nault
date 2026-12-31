import { NEVER } from 'rxjs';
import { expect, type Mock, vi } from "vitest";
import { ReceivablePushService } from './receivable-push.service';

describe('ReceivablePushService', () => {
    const configResponse = (body: unknown, status = 200) => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    }) as Response;

    let service: ReceivablePushService;
    let store: Map<string, string>;
    let requestSubscription: Mock;
    let requestPermission: Mock;
    let permissionState: NotificationPermission;
    let unsubscribe: Mock;
    let fetchSpy: Mock;
    let wallet: any;

    beforeEach(() => {
        store = new Map();
        permissionState = 'granted';
        requestPermission = vi.fn().mockImplementation(async () => permissionState);
        vi.stubGlobal('Notification', {
            get permission() { return permissionState; },
            requestPermission
        });
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(key => store.get(key) ?? null);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => { store.set(key, value); });
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(key => { store.delete(key); });
        wallet = {
            isConfigured: () => true,
            wallet: { accounts: [{ id: 'nano_' + '1'.repeat(60) }] }
        };
        requestSubscription = vi.fn().mockResolvedValue({
            endpoint: 'https://push.example.invalid/sub',
            toJSON: () => ({
                endpoint: 'https://push.example.invalid/sub',
                keys: { auth: 'test-auth', p256dh: 'test-p256dh' }
            })
        });
        unsubscribe = vi.fn().mockResolvedValue(undefined);
        const swPush = {
            isEnabled: true,
            requestSubscription,
            unsubscribe,
            pushSubscriptionChanges: { subscribe: () => { } },
            subscription: { pipe: () => ({ subscribe: (observer: any) => {
                        observer.next({ endpoint: 'https://push.example.invalid/sub' });
                        observer.complete();
                    } }) }
        } as any;
        service = new ReceivablePushService(swPush, wallet, { settings: { minimumReceive: '0.000001' } } as any, { nano: { mnanoToRaw: () => ({ toString: () => '1000000000000000000000000' }) } } as any);
        vi.spyOn(service, 'supported', 'get').mockReturnValue(true);
        vi.spyOn(service, 'isInstalledPwa').mockReturnValue(true);
        fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(async () => configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('sends the selected language and hides amounts until explicit consent', async () => {
        (service as any).settings.settings.language = 'fr';
        fetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
            if (url.endsWith('/config'))
                return configResponse({
                    enabled: true, vapidPublicKey: 'A'.repeat(87), notificationPresentationVersion: 1
                });
            if (init?.method === 'POST')
                return configResponse({ id: 'one-sub', managementToken: 'token' }, 201);
            return configResponse({});
        });
        await service.checkAvailability();
        expect(service.presentationSupported).toBe(true);
        expect(await service.enable()).toBe(true);
        const body = () => JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(body().language).toBe('fr');
        expect(body().showAmounts).toBe(false);
        expect(await service.setShowAmounts(true)).toBe(true);
        expect(body().showAmounts).toBe(true);
        expect(service.showAmounts).toBe(true);
        fetchSpy.mockResolvedValue(configResponse({}, 503));
        expect(await service.setShowAmounts(false)).toBe(false);
        expect(service.showAmounts).toBe(true);
        fetchSpy.mockResolvedValue(configResponse({}));
        expect(await service.setShowAmounts(false)).toBe(true);
        expect(body().showAmounts).toBe(false);
        expect(service.showAmounts).toBe(false);
        expect(requestSubscription).toHaveBeenCalledTimes(1);
    });

    it('maps canonical Chinese selections to the existing Web Push v1 wire IDs', () => {
        service.presentationSupported = true;
        const snapshot = () => (service as any).snapshot();
        (service as any).settings.settings.language = 'zh-Hans';
        expect(snapshot().language).toBe('zh-CN');
        (service as any).settings.settings.language = 'zh-Hant';
        expect(snapshot().language).toBe('zh-HK');
        expect(requestSubscription).not.toHaveBeenCalled();
        service.presentationSupported = false;
        expect(snapshot().language).toBeUndefined();
    });

    it('does not send presentation fields to a legacy backend', async () => {
        fetchSpy.mockImplementation(async (url: string) => url.endsWith('/config')
            ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
            : configResponse({ id: 'one-sub', managementToken: 'token' }, 201));
        await service.checkAvailability();
        expect(await service.enable()).toBe(true);
        const body = JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(body.language).toBeUndefined();
        expect(body.showAmounts).toBeUndefined();
        expect(await service.setShowAmounts(true)).toBe(false);
    });

    it('does not contact the push backend or enroll on unsupported platforms', async () => {
        (service.isInstalledPwa as Mock).mockReturnValue(false);
        await service.checkAvailability();
        expect(service.status).toBe('unsupported');
        expect(await service.enableReceivable()).toBe(false);
        expect(await service.enableUpdates()).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(requestSubscription).not.toHaveBeenCalled();
    });

    it('detects installed app display modes on any OS, not normal or fullscreen browser tabs', () => {
        // TODO: vitest-migration: Vitest does not have a direct equivalent for .and.callThrough() on an existing spy. Please migrate this manually, for example with spy.mockReset(), which restores the original implementation but also clears the recorded calls. See: https://vitest.dev/api/mock.html#mockreset
        (service.isInstalledPwa as Mock).mockImplementation(ReceivablePushService.prototype.isInstalledPwa);
        const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15)');
        const display = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query === '(display-mode: standalone)' }) as MediaQueryList);
        for (const platform of ['Mozilla/5.0 (Linux; Android 15)', 'Mozilla/5.0 (X11; CrOS x86_64)', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mozilla/5.0 (X11; Linux x86_64)']) {
            ua.mockReturnValue(platform);
            expect(service.isInstalledPwa()).toBe(true);
        }
        display.mockImplementation(query => ({ matches: query === '(display-mode: minimal-ui)' }) as MediaQueryList);
        expect(service.isInstalledPwa()).toBe(true);
        display.mockImplementation(query => ({ matches: query === '(display-mode: window-controls-overlay)' }) as MediaQueryList);
        expect(service.isInstalledPwa()).toBe(true);
        display.mockImplementation(query => ({ matches: query === '(display-mode: fullscreen)' }) as MediaQueryList);
        expect(service.isInstalledPwa()).toBe(false);
        display.mockReturnValue({ matches: false } as MediaQueryList);
        expect(service.isInstalledPwa()).toBe(false);
        (Object.getOwnPropertyDescriptor(service, 'supported')!.get as Mock).mockReturnValue(false);
        display.mockReturnValue({ matches: true } as MediaQueryList);
        expect(service.isInstalledPwa()).toBe(false);
    });

    it('recognizes the Safari Home Screen standalone flag without relying on user-agent detection', () => {
        // TODO: vitest-migration: Vitest does not have a direct equivalent for .and.callThrough() on an existing spy. Please migrate this manually, for example with spy.mockReset(), which restores the original implementation but also clears the recorded calls. See: https://vitest.dev/api/mock.html#mockreset
        (service.isInstalledPwa as Mock).mockImplementation(ReceivablePushService.prototype.isInstalledPwa);
        vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
        const original = Object.getOwnPropertyDescriptor(navigator, 'standalone');
        try {
            Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
            expect(service.isInstalledPwa()).toBe(true);
            Object.defineProperty(navigator, 'standalone', { configurable: true, value: false });
            expect(service.isInstalledPwa()).toBe(false);
        }
        finally {
            if (original)
                Object.defineProperty(navigator, 'standalone', original);
            else
                Reflect.deleteProperty(navigator, 'standalone');
        }
    });

    it('allows revocation of an existing subscription outside installed app mode', async () => {
        fetchSpy.mockImplementation(async (url: string, init?: RequestInit) => url.endsWith('/config')
            ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
            : init?.method === 'POST' ? configResponse({ id: 'legacy', managementToken: 'token' }, 201) : configResponse({}, 204));
        await service.checkAvailability();
        expect(await service.enableUpdates()).toBe(true);
        (service.isInstalledPwa as Mock).mockReturnValue(false);
        expect(await service.enableReceivable()).toBe(false);
        expect(await service.disableUpdates()).toBe(true);
        expect(service.hasSubscription).toBe(false);
    });

    it('does not request permission or contact a server in the constructor', () => {
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(requestSubscription).not.toHaveBeenCalled();
        expect(requestPermission).not.toHaveBeenCalled();
    });

    it('fails closed when no push backend is available', async () => {
        fetchSpy.mockResolvedValue(configResponse({}, 404));
        await service.checkAvailability();
        expect(service.status).toBe('unavailable');
        expect(await service.enable()).toBe(false);
        expect(requestSubscription).not.toHaveBeenCalled();
    });

    it('registers only from an explicit enable action and stores no wallet secrets', async () => {
        fetchSpy.mockImplementation(async (url: string) => url.endsWith('/config')
            ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
            : configResponse({ id: 'id-1', managementToken: 'management-token' }));
        await service.checkAvailability();
        expect(requestSubscription).not.toHaveBeenCalled();
        expect(requestPermission).not.toHaveBeenCalled();
        expect(await service.enable()).toBe(true);
        expect(requestPermission).not.toHaveBeenCalled();
        expect(requestSubscription).toHaveBeenCalledTimes(1);
        const registered = JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(registered.accounts.length).toBe(1);
        expect(registered.notifyReceivable).toBe(true);
        expect(registered.notifyUpdates).toBe(false);
        expect(registered.notifyOutgoing).toBe(false);
        expect(registered.minimumReceiveRaw).toBe('1000000000000000000000000');
        expect(JSON.stringify(registered)).not.toContain('seed');
        expect(service.hasSubscription).toBe(true);
    });

    it('allows update-only subscriptions without a configured wallet', async () => {
        wallet.isConfigured = () => false;
        wallet.wallet.accounts = [];
        fetchSpy.mockImplementation(async (url: string) => url.endsWith('/config')
            ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
            : configResponse({ id: 'updates-1', managementToken: 'management-token' }));

        await service.checkAvailability();
        expect(await service.enableUpdates()).toBe(true);

        const registered = JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(registered.accounts).toEqual([]);
        expect(registered.notifyReceivable).toBe(false);
        expect(registered.notifyUpdates).toBe(true);
        expect(service.updatesEnabled).toBe(true);
        expect(service.receivableEnabled).toBe(false);
        expect(requestSubscription).toHaveBeenCalledTimes(1);
    });

    it('reuses one subscription while toggling independent notification kinds', async () => {
        fetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
            if (url.endsWith('/config')) {
                return configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) });
            }
            if (init?.method === 'POST') {
                return configResponse({ id: 'one-sub', managementToken: 'management-token' }, 201);
            }
            return configResponse({});
        });
        await service.checkAvailability();
        expect(await service.enable()).toBe(true);
        expect(await service.enableUpdates()).toBe(true);
        expect(requestSubscription).toHaveBeenCalledTimes(1);

        expect(await service.disableReceivable()).toBe(true);
        const changed = JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(changed.accounts).toEqual([]);
        expect(changed.notifyReceivable).toBe(false);
        expect(changed.notifyUpdates).toBe(true);
        expect(service.hasSubscription).toBe(true);
        expect(unsubscribe).not.toHaveBeenCalled();

        expect(await service.disableUpdates()).toBe(true);
        expect(service.hasSubscription).toBe(false);
        expect(unsubscribe).toHaveBeenCalledTimes(1);
        expect((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).method).toBe('DELETE');
    });

    it('registers outgoing alerts independently and removes both wallet alerts atomically', async () => {
        fetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
            if (url.endsWith('/config'))
                return configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) });
            if (init?.method === 'POST')
                return configResponse({ id: 'one-sub', managementToken: 'token' }, 201);
            return configResponse({});
        });
        await service.checkAvailability();
        expect(await service.enableOutgoing()).toBe(true);
        const registration = JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(registration.notifyOutgoing).toBe(true);
        expect(registration.notifyReceivable).toBe(false);
        expect(registration.accounts.length).toBe(1);
        expect(await service.enableReceivable()).toBe(true);
        expect(await service.enableUpdates()).toBe(true);
        expect(requestSubscription).toHaveBeenCalledTimes(1);
        expect(await service.disableWalletAlerts()).toBe(true);
        const changed = JSON.parse((vi.mocked(fetchSpy).mock.lastCall![1] as RequestInit).body as string);
        expect(changed.notifyOutgoing).toBe(false);
        expect(changed.notifyReceivable).toBe(false);
        expect(changed.notifyUpdates).toBe(true);
        expect(changed.accounts).toEqual([]);
    });

    it('does not show the first-launch guide on unsupported platforms or without a backend', async () => {
        const installed = service.isInstalledPwa as Mock;
        installed.mockReturnValue(false);
        expect(await service.checkStartupGuide()).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
        installed.mockReturnValue(true);
        fetchSpy.mockResolvedValue(configResponse({}, 503));
        expect(await service.checkStartupGuide()).toBe(false);
        expect(requestSubscription).not.toHaveBeenCalled();
    });

    it('does not enroll automatically when guiding an installed PWA user', async () => {
        (service.isInstalledPwa as Mock).mockReturnValue(true);
        expect(await service.checkStartupGuide()).toBe(true);
        expect(requestSubscription).not.toHaveBeenCalled();
        service.dismissStartupGuide();
        expect(await service.checkStartupGuide()).toBe(false);
    });

    it('preserves the update preference when wallet data is removed', async () => {
        store.set('nault-receivable-push-v1', JSON.stringify({
            id: 'updates-1', managementToken: 'token',
            endpoint: 'https://push.example.invalid/sub',
            snapshot: JSON.stringify({
                notifyReceivable: false, notifyUpdates: true,
                accounts: [], minimumReceiveRaw: '0'
            })
        }));
        wallet.isConfigured = () => false;
        wallet.wallet.accounts = [];
        fetchSpy.mockResolvedValue(configResponse({}));
        expect(await service.disableReceivable()).toBe(true);
        expect(service.updatesEnabled).toBe(true);
        expect(service.hasSubscription).toBe(true);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('does not lose a previously enabled alert kind on a failed preference update', async () => {
        store.set('nault-receivable-push-v1', JSON.stringify({
            id: 'one-sub', managementToken: 'token',
            endpoint: 'https://push.example.invalid/sub',
            snapshot: JSON.stringify({
                notifyReceivable: true, notifyUpdates: true,
                accounts: ['nano_' + '1'.repeat(60)], minimumReceiveRaw: '0'
            })
        }));
        fetchSpy.mockResolvedValue(configResponse({}, 503));
        expect(await service.disableReceivable()).toBe(false);
        expect(service.receivableEnabled).toBe(true);
        expect(service.updatesEnabled).toBe(true);
        expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('does not erase the management token when server revocation fails', async () => {
        store.set('nault-receivable-push-v1', JSON.stringify({
            id: 'id-1', managementToken: 'secret', endpoint: 'endpoint', snapshot: '{}'
        }));
        fetchSpy.mockResolvedValue(configResponse({}, 503));
        expect(await service.disable()).toBe(false);
        expect(service.hasSubscription).toBe(true);
        expect(unsubscribe).not.toHaveBeenCalled();
    });

    it('releases the UI and ignores a late browser result after retry', async () => {
        vi.useFakeTimers();
        try {
            await service.checkAvailability();
            let finish!: (value: unknown) => void;
            requestSubscription.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
            const pending = service.enableUpdates();
            await vi.advanceTimersByTimeAsync(30001);
            expect(await pending).toBe(false);
            expect(service.busy).toBe(false);
            expect(service.failureKey).toBe('browser-timeout');
            await service.retryAvailability();
            expect(service.status).toBe('ready');
            expect(requestSubscription).toHaveBeenCalledTimes(1);
            fetchSpy.mockResolvedValueOnce(configResponse({ id: 'new', managementToken: 'token' }, 201));
            expect(await service.enableUpdates()).toBe(true);
            finish({ endpoint: 'late', toJSON: () => ({}) });
            await vi.advanceTimersByTimeAsync(1);
            expect(fetchSpy.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(1);
            expect(unsubscribe).not.toHaveBeenCalled();
            expect(service.updatesEnabled).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the revocation capability when the browser lookup stalls', async () => {
        await service.checkAvailability();
        fetchSpy.mockResolvedValueOnce(configResponse({ id: 'existing', managementToken: 'token' }, 201));
        expect(await service.enableUpdates()).toBe(true);
        (service as any).swPush.subscription = NEVER;
        vi.useFakeTimers();
        try {
            const syncing = service.sync();
            await vi.advanceTimersByTimeAsync(30001);
            await syncing;
            expect(service.failureKey).toBe('browser-timeout');
            expect(service.busy).toBe(false);
            expect(service.hasSubscription).toBe(true);
            expect(fetchSpy).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('requests permission synchronously on explicit opt-in, before service-worker subscription or backend enrollment', async () => {
        permissionState = 'default';
        await service.checkAvailability();
        expect(requestPermission).not.toHaveBeenCalled();
        let grant!: (permission: NotificationPermission) => void;
        requestPermission.mockReturnValueOnce(new Promise(resolve => { grant = resolve; }));
        fetchSpy.mockResolvedValueOnce(configResponse({ id: 'updates', managementToken: 'token' }, 201));
        const pending = service.enableUpdates();
        // No await: the event handler is still on the same synchronous stack.
        expect(requestPermission).toHaveBeenCalledTimes(1);
        expect(requestSubscription).not.toHaveBeenCalled();
        expect(fetchSpy.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(0);
        permissionState = 'granted';
        grant('granted');
        expect(await pending).toBe(true);
        expect(requestSubscription).toHaveBeenCalledTimes(1);
        expect(fetchSpy.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(1);
    });

    it('does not subscribe or enroll when notification permission is denied or dismissed', async () => {
        for (const result of ['denied', 'default'] as const) {
            permissionState = 'default';
            await service.checkAvailability();
            requestPermission.mockImplementationOnce(async () => {
                permissionState = result;
                return result;
            });
            expect(await service.enableUpdates()).toBe(false);
            expect(service.failureKey).toBe(result === 'denied' ? 'permission-help' : 'status.error');
            expect(service.hasSubscription).toBe(false);
            expect(service.busy).toBe(false);
            expect(requestSubscription).not.toHaveBeenCalled();
            expect(fetchSpy.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(0);
        }
        permissionState = 'denied';
        const prior = requestPermission.mock.calls.length;
        expect(await service.enableUpdates()).toBe(false);
        expect(requestPermission).toHaveBeenCalledTimes(prior);
    });

    it('allows up to 30 seconds for permission but never enrolls from a late permission result', async () => {
        vi.useFakeTimers();
        try {
            permissionState = 'default';
            await service.checkAvailability();
            let grant!: (permission: NotificationPermission) => void;
            requestPermission.mockReturnValueOnce(new Promise(resolve => { grant = resolve; }));
            const pending = service.enableUpdates();
            await vi.advanceTimersByTimeAsync(15001);
            expect(service.busy).toBe(true);
            await vi.advanceTimersByTimeAsync(15000);
            expect(await pending).toBe(false);
            expect(service.failureKey).toBe('browser-timeout');
            expect(service.busy).toBe(false);
            permissionState = 'granted';
            grant('granted');
            await vi.advanceTimersByTimeAsync(1);
            expect(requestSubscription).not.toHaveBeenCalled();
            expect(fetchSpy.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(0);
            await service.retryAvailability();
            fetchSpy.mockResolvedValueOnce(configResponse({ id: 'retry', managementToken: 'token' }, 201));
            expect(await service.enableUpdates()).toBe(true);
            expect(requestPermission).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('limits the service worker subscription to 15 seconds after permission is granted', async () => {
        vi.useFakeTimers();
        try {
            await service.checkAvailability();
            requestSubscription.mockReturnValueOnce(new Promise(() => {}));
            const pending = service.enableUpdates();
            await vi.advanceTimersByTimeAsync(15001);
            expect(await pending).toBe(false);
            expect(service.failureKey).toBe('browser-timeout');
            expect(service.busy).toBe(false);
            expect(requestPermission).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});
