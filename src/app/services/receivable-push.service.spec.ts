import { ReceivablePushService } from './receivable-push.service';

describe('ReceivablePushService', () => {
  const configResponse = (body: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

  let service: ReceivablePushService;
  let store: Map<string, string>;
  let requestSubscription: jasmine.Spy;
  let unsubscribe: jasmine.Spy;
  let fetchSpy: jasmine.Spy;
  let wallet: any;

  beforeEach(() => {
    store = new Map();
    spyOn(localStorage, 'getItem').and.callFake(key => store.get(key) ?? null);
    spyOn(localStorage, 'setItem').and.callFake((key, value) => { store.set(key, value); });
    spyOn(localStorage, 'removeItem').and.callFake(key => { store.delete(key); });
    wallet = {
      isConfigured: () => true,
      wallet: { accounts: [{ id: 'nano_' + '1'.repeat(60) }] }
    };
    requestSubscription = jasmine.createSpy().and.resolveTo({
      endpoint: 'https://push.example.invalid/sub',
      toJSON: () => ({
        endpoint: 'https://push.example.invalid/sub',
        keys: { auth: 'test-auth', p256dh: 'test-p256dh' }
      })
    });
    unsubscribe = jasmine.createSpy().and.resolveTo(undefined);
    const swPush = {
      isEnabled: true,
      requestSubscription,
      unsubscribe,
      pushSubscriptionChanges: { subscribe: () => {} },
      subscription: { pipe: () => ({ subscribe: (observer: any) => {
        observer.next({ endpoint: 'https://push.example.invalid/sub' });
        observer.complete();
      } }) }
    } as any;
    service = new ReceivablePushService(
      swPush,
      wallet,
      { settings: { minimumReceive: '0.000001' } } as any,
      { nano: { mnanoToRaw: () => ({ toString: () => '1000000000000000000000000' }) } } as any
    );
    spyOn(service, 'isAndroidInstalledPwa').and.returnValue(true);
    spyOnProperty(service, 'permissionDenied', 'get').and.returnValue(false);
    fetchSpy = spyOn(window, 'fetch').and.callFake(async () =>
      configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) }));
  });

  it('sends the selected language and hides amounts until explicit consent', async () => {
    (service as any).settings.settings.language = 'fr';
    fetchSpy.and.callFake(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/config')) return configResponse({
        enabled: true, vapidPublicKey: 'A'.repeat(87), notificationPresentationVersion: 1
      });
      if (init?.method === 'POST') return configResponse({ id: 'one-sub', managementToken: 'token' }, 201);
      return configResponse({});
    });
    await service.checkAvailability();
    expect(service.presentationSupported).toBeTrue();
    expect(await service.enable()).toBeTrue();
    const body = () => JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(body().language).toBe('fr');
    expect(body().showAmounts).toBeFalse();
    expect(await service.setShowAmounts(true)).toBeTrue();
    expect(body().showAmounts).toBeTrue();
    expect(service.showAmounts).toBeTrue();
    fetchSpy.and.resolveTo(configResponse({}, 503));
    expect(await service.setShowAmounts(false)).toBeFalse();
    expect(service.showAmounts).toBeTrue();
    fetchSpy.and.resolveTo(configResponse({}));
    expect(await service.setShowAmounts(false)).toBeTrue();
    expect(body().showAmounts).toBeFalse();
    expect(service.showAmounts).toBeFalse();
    expect(requestSubscription).toHaveBeenCalledTimes(1);
  });

  it('does not send presentation fields to a legacy backend', async () => {
    fetchSpy.and.callFake(async (url: string) => url.endsWith('/config')
      ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
      : configResponse({ id: 'one-sub', managementToken: 'token' }, 201));
    await service.checkAvailability();
    expect(await service.enable()).toBeTrue();
    const body = JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(body.language).toBeUndefined();
    expect(body.showAmounts).toBeUndefined();
    expect(await service.setShowAmounts(true)).toBeFalse();
  });

  it('does not contact the push backend or enroll on unsupported platforms', async () => {
    (service.isAndroidInstalledPwa as jasmine.Spy).and.returnValue(false);
    await service.checkAvailability();
    expect(service.status).toBe('unsupported');
    expect(await service.enableReceivable()).toBeFalse();
    expect(await service.enableUpdates()).toBeFalse();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(requestSubscription).not.toHaveBeenCalled();
  });

  it('detects Android standalone/fullscreen PWA, not ChromeOS or browser tabs', () => {
    (service.isAndroidInstalledPwa as jasmine.Spy).and.callThrough();
    spyOnProperty(service, 'supported', 'get').and.returnValue(true);
    const ua = spyOnProperty(navigator, 'userAgent', 'get').and.returnValue('Mozilla/5.0 (Linux; Android 15)');
    const display = spyOn(window, 'matchMedia').and.callFake(query => ({matches: query === '(display-mode: standalone)'}) as MediaQueryList);
    expect(service.isAndroidInstalledPwa()).toBeTrue();
    display.and.callFake(query => ({matches: query === '(display-mode: fullscreen)'}) as MediaQueryList);
    expect(service.isAndroidInstalledPwa()).toBeTrue();
    display.and.returnValue({matches: false} as MediaQueryList);
    expect(service.isAndroidInstalledPwa()).toBeFalse();
    display.and.returnValue({matches: true} as MediaQueryList);
    ua.and.returnValue('Mozilla/5.0 (X11; CrOS x86_64)');
    expect(service.isAndroidInstalledPwa()).toBeFalse();
    ua.and.returnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    expect(service.isAndroidInstalledPwa()).toBeFalse();
  });

  it('allows revocation of an existing subscription outside Android', async () => {
    fetchSpy.and.callFake(async (url: string, init?: RequestInit) => url.endsWith('/config')
      ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
      : init?.method === 'POST' ? configResponse({ id: 'legacy', managementToken: 'token' }, 201) : configResponse({}, 204));
    await service.checkAvailability();
    expect(await service.enableUpdates()).toBeTrue();
    (service.isAndroidInstalledPwa as jasmine.Spy).and.returnValue(false);
    expect(await service.enableReceivable()).toBeFalse();
    expect(await service.disableUpdates()).toBeTrue();
    expect(service.hasSubscription).toBeFalse();
  });

  it('does not request permission or contact a server in the constructor', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(requestSubscription).not.toHaveBeenCalled();
  });

  it('fails closed when no push backend is available', async () => {
    fetchSpy.and.resolveTo(configResponse({}, 404));
    await service.checkAvailability();
    expect(service.status).toBe('unavailable');
    expect(await service.enable()).toBeFalse();
    expect(requestSubscription).not.toHaveBeenCalled();
  });

  it('registers only from an explicit enable action and stores no wallet secrets', async () => {
    fetchSpy.and.callFake(async (url: string) =>
      url.endsWith('/config')
        ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
        : configResponse({ id: 'id-1', managementToken: 'management-token' }));
    await service.checkAvailability();
    expect(requestSubscription).not.toHaveBeenCalled();
    expect(await service.enable()).toBeTrue();
    expect(requestSubscription).toHaveBeenCalledTimes(1);
    const registered = JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(registered.accounts.length).toBe(1);
    expect(registered.notifyReceivable).toBeTrue();
    expect(registered.notifyUpdates).toBeFalse();
    expect(registered.notifyOutgoing).toBeFalse();
    expect(registered.minimumReceiveRaw).toBe('1000000000000000000000000');
    expect(JSON.stringify(registered)).not.toContain('seed');
    expect(service.hasSubscription).toBeTrue();
  });

  it('allows update-only subscriptions without a configured wallet', async () => {
    wallet.isConfigured = () => false;
    wallet.wallet.accounts = [];
    fetchSpy.and.callFake(async (url: string) =>
      url.endsWith('/config')
        ? configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) })
        : configResponse({ id: 'updates-1', managementToken: 'management-token' }));

    await service.checkAvailability();
    expect(await service.enableUpdates()).toBeTrue();

    const registered = JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(registered.accounts).toEqual([]);
    expect(registered.notifyReceivable).toBeFalse();
    expect(registered.notifyUpdates).toBeTrue();
    expect(service.updatesEnabled).toBeTrue();
    expect(service.receivableEnabled).toBeFalse();
    expect(requestSubscription).toHaveBeenCalledTimes(1);
  });

  it('reuses one subscription while toggling independent notification kinds', async () => {
    fetchSpy.and.callFake(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/config')) {
        return configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) });
      }
      if (init?.method === 'POST') {
        return configResponse({ id: 'one-sub', managementToken: 'management-token' }, 201);
      }
      return configResponse({});
    });
    await service.checkAvailability();
    expect(await service.enable()).toBeTrue();
    expect(await service.enableUpdates()).toBeTrue();
    expect(requestSubscription).toHaveBeenCalledTimes(1);

    expect(await service.disableReceivable()).toBeTrue();
    const changed = JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(changed.accounts).toEqual([]);
    expect(changed.notifyReceivable).toBeFalse();
    expect(changed.notifyUpdates).toBeTrue();
    expect(service.hasSubscription).toBeTrue();
    expect(unsubscribe).not.toHaveBeenCalled();

    expect(await service.disableUpdates()).toBeTrue();
    expect(service.hasSubscription).toBeFalse();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect((fetchSpy.calls.mostRecent().args[1] as RequestInit).method).toBe('DELETE');
  });

  it('registers outgoing alerts independently and removes both wallet alerts atomically', async () => {
    fetchSpy.and.callFake(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/config')) return configResponse({ enabled: true, vapidPublicKey: 'A'.repeat(87) });
      if (init?.method === 'POST') return configResponse({ id: 'one-sub', managementToken: 'token' }, 201);
      return configResponse({});
    });
    await service.checkAvailability();
    expect(await service.enableOutgoing()).toBeTrue();
    const registration = JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(registration.notifyOutgoing).toBeTrue();
    expect(registration.notifyReceivable).toBeFalse();
    expect(registration.accounts.length).toBe(1);
    expect(await service.enableReceivable()).toBeTrue();
    expect(await service.enableUpdates()).toBeTrue();
    expect(requestSubscription).toHaveBeenCalledTimes(1);
    expect(await service.disableWalletAlerts()).toBeTrue();
    const changed = JSON.parse((fetchSpy.calls.mostRecent().args[1] as RequestInit).body as string);
    expect(changed.notifyOutgoing).toBeFalse();
    expect(changed.notifyReceivable).toBeFalse();
    expect(changed.notifyUpdates).toBeTrue();
    expect(changed.accounts).toEqual([]);
  });

  it('does not show the first-launch guide on unsupported platforms or without a backend', async () => {
    const android = service.isAndroidInstalledPwa as jasmine.Spy;
    android.and.returnValue(false);
    expect(await service.checkStartupGuide()).toBeFalse();
    expect(fetchSpy).not.toHaveBeenCalled();
    android.and.returnValue(true);
    fetchSpy.and.resolveTo(configResponse({}, 503));
    expect(await service.checkStartupGuide()).toBeFalse();
    expect(requestSubscription).not.toHaveBeenCalled();
  });

  it('does not enroll automatically when guiding an Android PWA user', async () => {
    (service.isAndroidInstalledPwa as jasmine.Spy).and.returnValue(true);
    expect(await service.checkStartupGuide()).toBeTrue();
    expect(requestSubscription).not.toHaveBeenCalled();
    service.dismissStartupGuide();
    expect(await service.checkStartupGuide()).toBeFalse();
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
    fetchSpy.and.resolveTo(configResponse({}));
    expect(await service.disableReceivable()).toBeTrue();
    expect(service.updatesEnabled).toBeTrue();
    expect(service.hasSubscription).toBeTrue();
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
    fetchSpy.and.resolveTo(configResponse({}, 503));
    expect(await service.disableReceivable()).toBeFalse();
    expect(service.receivableEnabled).toBeTrue();
    expect(service.updatesEnabled).toBeTrue();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('does not erase the management token when server revocation fails', async () => {
    store.set('nault-receivable-push-v1', JSON.stringify({
      id: 'id-1', managementToken: 'secret', endpoint: 'endpoint', snapshot: '{}'
    }));
    fetchSpy.and.resolveTo(configResponse({}, 503));
    expect(await service.disable()).toBeFalse();
    expect(service.hasSubscription).toBeTrue();
    expect(unsubscribe).not.toHaveBeenCalled();
  });
});
