import { expect, type Mock, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, fakeAsync, tick, waitForAsync } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { ConfigureAppComponent } from './configure-app.component';
import { PoWVaultUnlockError } from '../../services/pow-api-key-vault.service';
import { WebsocketService } from '../../services/websocket.service';
import { TranslocoService } from '@jsverse/transloco';
import { RepresentativeMonitorService } from '../../services/representative-monitor.service';
import { firstValueFrom } from 'rxjs';

describe('ConfigureAppComponent', () => {
    let component: ConfigureAppComponent;
    let fixture: ComponentFixture<ConfigureAppComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(ConfigureAppComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('offers only remote PoW sources in the remote-only profile', () => {
        const original = environment.localPow;
        environment.localPow = false;
        try {
            const remote = TestBed.createComponent(ConfigureAppComponent);
            expect(remote.componentInstance.powOptions.map(option => option.value)).toEqual(['best', 'nanoTo', 'server', 'custom']);
        } finally {
            environment.localPow = original;
        }
    });

    // Angular can capture ngOnInit before the instance spy is installed.
    // Keep fixture.whenStable() independent of the node statistics requests
    // and the delayed representative lookup in these PoW settings tests.
    async function loadSettingsTranslations(): Promise<TranslocoService> {
        vi.spyOn(component, 'updateNodeStats').mockResolvedValue(undefined);
        const monitor = TestBed.inject(RepresentativeMonitorService);
        vi.spyOn(monitor, 'getSnapshot').mockImplementation(async () => {
            console.info('[Vitest timing] isolated representative monitor request');
            return null;
        });
        const transloco = TestBed.inject(TranslocoService);
        const started = performance.now();
        await firstValueFrom(transloco.load(transloco.getActiveLang()));
        console.info('[Vitest timing] settings dictionary:', Math.round(performance.now() - started), 'ms');
        return transloco;
    }

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('keeps the receipt checkbox unchecked when enabling fails despite other active alerts', async () => {
        vi.spyOn(component.receivablePush, 'receivableEnabled', 'get').mockReturnValue(false);
        vi.spyOn(component.receivablePush, 'outgoingEnabled', 'get').mockReturnValue(true);
        vi.spyOn(component.receivablePush, 'enableReceivable').mockResolvedValue(false);
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = true;
        const pending = component.onPushPreferenceChange('receivable', { target: input } as unknown as Event);
        expect(input.checked).toBe(false);
        await pending;
        expect(input.checked).toBe(false);
        expect(component.receivablePush.outgoingEnabled).toBe(true);
    });

    it('reflects the confirmed preference after a successful checkbox update', async () => {
        let enabled = false;
        vi.spyOn(component.receivablePush, 'updatesEnabled', 'get').mockImplementation(() => enabled);
        vi.spyOn(component.receivablePush, 'enableUpdates').mockImplementation(async () => {
            enabled = true;
            return true;
        });
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = true;
        await component.onPushPreferenceChange('updates', { target: input } as unknown as Event);
        expect(input.checked).toBe(true);
    });

    it('does not close the default representative picker after an address-input blur', fakeAsync(() => {
        component.defaultRepresentative = null;
        component.defaultRepSearch = '';
        component.browseDefaultReps = false;
        component.showRepresentatives = false;
        component.representativeList = [
            { id: 'nano_3hn3r6bnnmcy39gu6fgtisgnqh384gmt5mnh71a5xo4cb1d38ps16p8sg5c3', name: 'Twister32' }
        ];
        void component.validateRepresentative(); // blur previously scheduled an auto-close
        component.toggleDefaultRepBrowser();
        expect(component.showRepresentatives).toBe(true);
        expect(component.representativeResults$.value.length).toBe(1);
        tick(450);
        expect(component.browseDefaultReps).toBe(true);
        expect(component.showRepresentatives).toBe(true);
        component.toggleDefaultRepBrowser();
        expect(component.showRepresentatives).toBe(false);
        component.toggleDefaultRepBrowser();
        expect(component.showRepresentatives).toBe(true);
    }));

    it('updates results without collapsing the default representative browser on async refresh', fakeAsync(() => {
        const twister = 'nano_3hn3r6bnnmcy39gu6fgtisgnqh384gmt5mnh71a5xo4cb1d38ps16p8sg5c3';
        component.defaultRepresentative = null;
        component.defaultRepSearch = '';
        component.browseDefaultReps = false;
        component.showRepresentatives = false;
        component.representativeList = [];
        (component as any).representativeMonitor = { getSnapshot: () => Promise.resolve({
                representatives: [{ account: twister, name: 'Twister32', online: true }],
                byAccount: { [twister]: { name: 'Twister32', online: true } }
            }) };
        (component as any).repService = { getSortedRepresentatives: () => [], getRepresentative: () => undefined };
        component.toggleDefaultRepBrowser();
        expect(component.showRepresentatives).toBe(true);
        void component.populateRepresentativeList();
        tick(0);
        expect(component.browseDefaultReps).toBe(true);
        expect(component.showRepresentatives).toBe(true);
        expect(component.representativeResults$.value.some(rep => rep.id === twister)).toBe(true);
    }));


    it('refreshes missing node statistics when WebSocket reconnects after offline startup', fakeAsync(() => {
        (component as any).appSettings.settings.serverAPI = 'https://rainstorm.city/api';
        vi.spyOn(component, 'loadFromSettings').mockImplementation(() => {
        });
        const stats = vi.spyOn(component, 'updateNodeStats').mockResolvedValue(undefined);
        vi.spyOn(component, 'populateRepresentativeList').mockResolvedValue(undefined);
        void component.ngOnInit();
        const ws = TestBed.inject(WebsocketService);
        expect(stats).toHaveBeenCalledTimes(1);
        // A failed initial stats request left the panel empty.
        component.statsRefreshEnabled = true;
        ws.connected$.next();
        expect(stats).toHaveBeenCalledTimes(2);
        component.nodeBlockCount = '123';
        ws.connected$.next();
        expect(stats).toHaveBeenCalledTimes(2);
        component.ngOnDestroy();
        ws.connected$.next();
        expect(stats).toHaveBeenCalledTimes(2);
        tick(500);
    }));


    it('discloses translated automatic PoW fallback guidance on touch and keyboard', async () => {
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const transloco = await loadSettingsTranslations();
        const renderStarted = performance.now();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        console.info('[Vitest timing] settings initial render:', Math.round(performance.now() - renderStarted), 'ms');

        const details = fixture.nativeElement.querySelector('#pow-source-help') as HTMLDetailsElement;
        expect(details).toBeTruthy();
        const summary = details.querySelector('summary') as HTMLElement;
        const content = details.querySelector('.pow-vault-help-content') as HTMLElement;
        expect(summary.textContent).toContain(transloco.translate('configure-app.pow-source'));
        expect(summary.hasAttribute('uk-tooltip')).toBe(false);
        expect(details.open).toBe(false);
        summary.click();
        expect(details.open).toBe(true);
        expect(content.textContent).toContain(transloco.translate('configure-app.pow-source-help'));
        expect(content.textContent).toContain('Nano.to');

        const selector = fixture.nativeElement.querySelector('select[aria-label]') as HTMLSelectElement;
        expect(selector.getAttribute('aria-label')).toBe(transloco.translate('configure-app.pow-source'));
        summary.click();
        expect(details.open).toBe(false);
    });

    it('opens and closes the PoW API-key explanation on tap without a hover tooltip', async () => {
        // The whole settings view is inside *transloco. Wait for its lazy-loaded
        // language chunk so the actual browser <details> element is rendered.
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const settings = (component as any).appSettings.settings;
        settings.powSource = 'nanoTo';
        settings.serverName = 'nano-to';
        settings.serverAPI = 'https://rpc.nano.to/';
        component.selectedPoWOption = 'nanoTo';
        const transloco = await loadSettingsTranslations();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const details = fixture.nativeElement.querySelector('#pow-vault-help') as HTMLDetailsElement;
        expect(details).toBeTruthy();
        const summary = details.querySelector('summary') as HTMLElement;
        const content = details.querySelector('.pow-vault-help-content') as HTMLElement;
        expect(summary).toBeTruthy();
        expect(summary.hasAttribute('uk-tooltip')).toBe(false);
        expect(details.open).toBe(false);
        summary.click();
        expect(details.open).toBe(true);
        expect(content.textContent).toContain('Nano.to');
        const privacyLink = content.querySelector('a[href="https://rpc.nano.to/privacy"]') as HTMLAnchorElement;
        const termsLink = content.querySelector('a[href="https://rpc.nano.to/terms"]') as HTMLAnchorElement;
        expect(privacyLink).toBeTruthy();
        expect(termsLink).toBeTruthy();
        expect(privacyLink.rel).toContain('noopener');
        expect(termsLink.rel).toContain('noreferrer');
        // Browser users retain the existing external link. Signed desktop
        // users can still enter an existing key, but never see acquisition.
        expect(fixture.nativeElement.querySelector('a[href="https://rpc.nano.to/account/api-keys"]')).toBeTruthy();
        Object.defineProperty(component, 'showPowKeyAcquisitionLink', { value: false });
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('a[href="https://rpc.nano.to/account/api-keys"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('#pow-vault-help')).toBeTruthy();
        // Legal notice and links belong to the disclosure, not under the key fields.
        expect(fixture.nativeElement.querySelectorAll('a[href="https://rpc.nano.to/privacy"]').length).toBe(1);
        summary.click();
        expect(details.open).toBe(false);
    });

    it('shows Nano.to key management for Nano.to PoW and selected-server Nano.to only', async () => {
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const appSettings = (component as any).appSettings;
        // Keep the saved RPC identity coherent with its endpoint. The component
        // also prefers an unsaved selection in the RPC form over saved settings.
        const nodes = [
            { value: 'rainstorm', api: 'https://rainstorm.city/api' },
            { value: 'nano-to', api: 'https://rpc.nano.to/' },
        ] as const;
        const transloco = await loadSettingsTranslations();
        component.selectedServer = null;
        // Mount Transloco's embedded settings view before exercising ngModel.
        // The test runner must not observe an empty, not-yet-rendered template.
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('#pow-source-help')).toBeTruthy();

        for (const source of ['best', 'nanoTo', 'server', 'custom', 'clientWebGL', 'clientCPU'] as const) {
            for (const node of nodes) {
                const rpc = node.api;
                const scenario = 'PoW=' + source + ', RPC=' + rpc;
                // Exercise the same native select change as the user, in Angular's zone.
                // Query the live element again in case Transloco recreated its view.
                const selector = fixture.nativeElement.querySelector('select[aria-label="' + transloco.translate('configure-app.pow-source') + '"]') as HTMLSelectElement;
                expect(selector).toBeTruthy();
                fixture.ngZone!.run(() => {
                    // Read the live settings object after initial rendering, not a
                    // reference captured before asynchronous fixture initialization.
                    component.selectedServer = null;
                    appSettings.settings.powSource = source;
                    appSettings.settings.serverName = node.value;
                    appSettings.settings.serverAPI = rpc;
                    selector.value = source;
                    selector.dispatchEvent(new Event('change', { bubbles: true }));
                    fixture.changeDetectorRef.markForCheck();
                    fixture.detectChanges();
                });
                await fixture.whenStable();
                fixture.detectChanges();
                await fixture.whenRenderingDone();
                fixture.detectChanges();

                const expected = source === 'nanoTo' || (source === 'server' && rpc === 'https://rpc.nano.to/');
                // Keep the predicate and DOM assertions separate in the diagnostics:
                // a real policy failure must never be treated as a render delay.
                const selectedEndpoint = appSettings.serverOptions.find((node: {
                    value: string;
                    api: string | null;
                }) => node.value === component.selectedServer && !!node.api)?.api || null;
                const actual = {
                    scenario,
                    savedRpc: appSettings.settings.serverAPI,
                    savedNode: appSettings.settings.serverName,
                    formNode: component.selectedServer,
                    selectedEndpoint,
                    parsedHost: new URL(appSettings.settings.serverAPI).hostname,
                    selected: component.selectedPoWOption,
                    predicate: component.showNanoToPowApiKeys(),
                    settingsRendered: !!fixture.nativeElement.querySelector('#pow-source-help'),
                    visible: !!fixture.nativeElement.querySelector('#pow-vault-help')
                };
                expect(actual).toEqual({
                    scenario, savedRpc: rpc, savedNode: node.value, formNode: null,
                    selectedEndpoint: null, parsedHost: new URL(rpc).hostname,
                    selected: source, predicate: expected, settingsRendered: true, visible: expected
                });
            }
        }
        // Reject misleading domains, invalid URLs and unrelated PoW modes.
        component.selectedPoWOption = 'server';
        component.selectedServer = null;
        const settings = appSettings.settings;
        settings.serverAPI = 'https://rpc.nano.to.evil.example/';
        expect(component.showNanoToPowApiKeys()).toBe(false);
        settings.serverAPI = 'not-a-url';
        expect(component.showNanoToPowApiKeys()).toBe(false);

        // Changing the selected RPC node in the UI immediately updates the vault
        // visibility, without committing any wallet settings.
        (component as any).appSettings.serverOptions = [
            { value: 'nano-to', api: 'https://rpc.nano.to/' },
            { value: 'other', api: 'https://rainstorm.city/api' },
        ];
        settings.serverAPI = 'https://rainstorm.city/api';
        component.selectedServer = 'nano-to';
        expect(component.showNanoToPowApiKeys()).toBe(true);
        component.selectedServer = 'other';
        expect(component.showNanoToPowApiKeys()).toBe(false);
        expect(component.powOptions.some(option => option.value === 'nanoTo')).toBe(true);
    });

    it('shows an eligible provider in best mode, never a saved Nano.to RPC without a key', () => {
        const settings = (component as any).appSettings.settings;
        const hasKey = vi.spyOn(component.powApiKeyVault, 'hasKey').mockReturnValue(false);
        settings.powSource = 'best';
        settings.serverName = 'nano-to';
        settings.serverAPI = 'https://rpc.nano.to/';
        component.selectedPoWOption = 'best';

        component.pow.syncProviderFromSettings(true);
        expect(component.pow.activeProvider$.value).toEqual({
            source: 'best', name: 'Twister32 RsNano',
            endpoint: 'https://twister32.changeip.net/pow', status: 'unverified'
        });
        expect(component.getRemotePoWOptionName('best')).toContain('Twister32 RsNano');
        expect(component.getRemotePoWOptionName('best')).not.toContain('Nano.to');
        expect(component.showNanoToPowApiKeys()).toBe(false);

        hasKey.mockReturnValue(true);
        component.pow.syncProviderFromSettings(true);
        expect(component.pow.activeProvider$.value).toEqual({
            source: 'best', name: 'Nano.to',
            endpoint: 'https://rpc.nano.to/', status: 'unverified'
        });
        expect(component.getRemotePoWOptionName('best')).toContain('Nano.to');
        expect(component.showNanoToPowApiKeys()).toBe(true);

        hasKey.mockReturnValue(false);
        component.pow.syncProviderFromSettings(true);
        expect(component.getRemotePoWOptionName('best')).toContain('Twister32 RsNano');
        expect(component.showNanoToPowApiKeys()).toBe(false);
        expect(settings.serverName).toBe('nano-to');
        expect(settings.serverAPI).toBe('https://rpc.nano.to/');
    });

    it('shows Nano.to key management in best mode when Nano.to is preferred, independent of wallet RPC', async () => {
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const settings = (component as any).appSettings.settings;
        const hasKey = vi.spyOn(component.powApiKeyVault, 'hasKey').mockReturnValue(true);
        const transloco = await loadSettingsTranslations();

        settings.powSource = 'best';
        component.selectedPoWOption = 'best';
        for (const rpc of ['https://rainstorm.city/api', 'https://rpc.nano.to/']) {
            settings.serverAPI = rpc;
            component.pow.syncProviderFromSettings(true);
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
            expect(component.getRemotePoWOptionName('best')).toContain('Nano.to');
            expect(fixture.nativeElement.querySelector('#pow-vault-help')).toBeTruthy();
        }

        hasKey.mockReturnValue(false);
        component.pow.syncProviderFromSettings(true);
        fixture.changeDetectorRef.markForCheck();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.getRemotePoWOptionName('best')).not.toContain('Nano.to');
        expect(fixture.nativeElement.querySelector('#pow-vault-help')).toBeFalsy();
    });

    it('allows unlocking a stored Nano.to key from best mode, but hides unrelated empty vaults', () => {
        const settings = (component as any).appSettings.settings;
        settings.powSource = 'best';
        component.selectedPoWOption = 'best';
        vi.spyOn(component.powApiKeyVault, 'hasKey').mockReturnValue(false);
        const summaries = vi.spyOn(component.powApiKeyVault, 'getKeySummaries').mockReturnValue([]);

        component.pow.syncProviderFromSettings(true);
        expect(component.pow.getPreferredBestPoWProvider()?.name).not.toBe('Nano.to');
        expect(component.showNanoToPowApiKeys()).toBe(false);

        // Keys remain encrypted but visible as non-secret metadata in a locked
        // vault. Keep the UI accessible so users can re-enable Nano.to directly.
        summaries.mockReturnValue([
            { id: 'saved-key', provider: 'nano-to', label: 'Saved Nano.to key', active: true }
        ]);
        expect(component.showNanoToPowApiKeys()).toBe(true);

        // After a reset/three failed passwords erases the vault, hide the panel.
        summaries.mockReturnValue([]);
        expect(component.showNanoToPowApiKeys()).toBe(false);
    });

    it('warns about irreversible erasure after three wrong vault passwords', async () => {
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const settings = (component as any).appSettings.settings;
        settings.powSource = 'nanoTo';
        settings.serverName = 'nano-to';
        settings.serverAPI = 'https://rpc.nano.to/';
        component.selectedPoWOption = 'nanoTo';
        const vault = component.powApiKeyVault;
        vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        vi.spyOn(vault, 'isUnlocked', 'get').mockReturnValue(false);
        const transloco = await loadSettingsTranslations();
        // The view uses Eager change detection; explicitly mark changes made
        // directly in this test before checking conditional template content.
        fixture.changeDetectorRef.markForCheck();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.changeDetectorRef.markForCheck();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('#pow-vault-help')).toBeTruthy();
        const warning = fixture.nativeElement.querySelector('#pow-vault-help + .uk-form-controls [role="note"]') as HTMLElement;
        expect(warning).toBeTruthy();
        expect(warning.textContent)
            .toContain(transloco.translate('configure-app.pow-api-vault.unlock-security-warning'));
    });

    it('reports failed vault unlock attempts and updates PoW after vault erasure', async () => {
        const vault = component.powApiKeyVault;
        vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        vi.spyOn(vault, 'isUnlocked', 'get').mockReturnValue(false);
        const unlock = vi.spyOn(vault, 'unlock').mockRejectedValue(new PoWVaultUnlockError(2, false));
        const notifications = (component as any).notifications;
        const notify = vi.spyOn(notifications, 'sendError').mockReturnValue(undefined);
        const refresh = vi.spyOn(component.pow, 'syncProviderFromSettings').mockReturnValue(undefined);

        component.powVaultPassphrase = 'wrong vault password';
        await component.unlockPowApiKeys();
        expect(unlock).toHaveBeenCalledTimes(1);
        expect(component.powVaultPassphrase).toBe('');
        expect(notify).toHaveBeenCalledTimes(1);
        expect(refresh).not.toHaveBeenCalled();

        unlock.mockRejectedValue(new PoWVaultUnlockError(0, true));
        component.powVaultPassphrase = 'wrong password again';
        await component.unlockPowApiKeys();
        expect(notify).toHaveBeenCalledTimes(2);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledWith(true);
    });

    it('enables Unlock keys for a locked Nano.to vault even with an empty passphrase', async () => {
        // These tests change component state directly, outside an Angular DOM event.
        // Mark the Eager/OnPush view dirty before checking its template bindings.
        const render = async () => {
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
            // NgModel synchronizes [disabled] via a microtask; wait for the
            // ControlValueAccessor before checking the actual input element.
            await fixture.whenStable();
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
        };
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const settings = (component as any).appSettings.settings;
        settings.powSource = 'nanoTo';
        settings.serverName = 'nano-to';
        settings.serverAPI = 'https://rpc.nano.to/';
        component.selectedPoWOption = 'nanoTo';
        const vault = component.powApiKeyVault;
        const hasVault = vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        const isUnlocked = vi.spyOn(vault, 'isUnlocked', 'get').mockReturnValue(false);
        const unlock = vi.spyOn(vault, 'unlock').mockResolvedValue(undefined);
        const transloco = await loadSettingsTranslations();
        await render();
        await fixture.whenStable();
        await render();

        const button = fixture.nativeElement.querySelector('#pow-api-key-unlock') as HTMLButtonElement;
        const passphrase = fixture.nativeElement.querySelector('#pow-vault-passphrase') as HTMLInputElement;
        expect(button).toBeTruthy();
        expect(passphrase).toBeTruthy();
        expect(button.disabled).toBe(false);
        expect(passphrase.disabled).toBe(false);

        const focus = vi.spyOn(passphrase, 'focus');
        button.click();
        expect(focus).toHaveBeenCalledTimes(1);
        expect(unlock).not.toHaveBeenCalled();

        component.powVaultPassphrase = 'the saved vault passphrase';
        await render();
        button.click();
        await fixture.whenStable();
        expect(unlock).toHaveBeenCalledTimes(1);
        expect(unlock).toHaveBeenCalledWith('the saved vault passphrase');
        expect(component.powVaultPassphrase).toBe('');

        isUnlocked.mockReturnValue(true);
        await render();
        expect(button.disabled).toBe(true);
        expect(passphrase.disabled).toBe(true); // No re-entry after explicit unlock.

        isUnlocked.mockReturnValue(false);
        hasVault.mockReturnValue(false);
        await render();
        expect(button.disabled).toBe(true);
        expect(passphrase.disabled).toBe(false); // First vault creation is allowed.
    });

    it('enables key creation only for a new vault or an already unlocked vault', async () => {
        // These tests change component state directly, outside an Angular DOM event.
        // Mark the Eager/OnPush view dirty before checking its template bindings.
        const render = async () => {
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
            // NgModel synchronizes [disabled] via a microtask; wait for the
            // ControlValueAccessor before checking the actual input element.
            await fixture.whenStable();
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
        };
        vi.spyOn(component, 'ngOnInit').mockImplementation(() => {
          return undefined as never;
        });
        const settings = (component as any).appSettings.settings;
        settings.powSource = 'nanoTo';
        settings.serverName = 'nano-to';
        settings.serverAPI = 'https://rpc.nano.to/';
        component.selectedPoWOption = 'nanoTo';
        component.powApiKeyInput = 'NANO-NEW-API-KEY-123456';
        component.powVaultPassphrase = '';
        const vault = component.powApiKeyVault;
        const hasVault = vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(false);
        const isUnlocked = vi.spyOn(vault, 'isUnlocked', 'get').mockReturnValue(false);
        const transloco = await loadSettingsTranslations();
        await render();
        await fixture.whenStable();
        await render();
        const save = fixture.nativeElement.querySelector('#pow-api-key-save') as HTMLButtonElement;
        const labelInput = fixture.nativeElement.querySelector('#pow-api-key-label') as HTMLInputElement;
        const keyInput = fixture.nativeElement.querySelector('#pow-api-key') as HTMLInputElement;
        const passphraseInput = fixture.nativeElement.querySelector('#pow-vault-passphrase') as HTMLInputElement;

        expect(save).toBeTruthy();
        expect(labelInput).toBeTruthy();
        expect(keyInput).toBeTruthy();
        expect(labelInput.disabled).toBe(false);
        expect(keyInput.disabled).toBe(false);
        expect(passphraseInput.disabled).toBe(false);
        expect(save.disabled).toBe(true); // New vault requires an initial passphrase.

        component.powVaultPassphrase = 'initial vault passphrase';
        await render();
        expect(save.disabled).toBe(false);

        hasVault.mockReturnValue(true);
        isUnlocked.mockReturnValue(false);
        await render();
        expect(save.disabled).toBe(true); // Stored vault must be explicitly unlocked first.
        expect(labelInput.disabled).toBe(true);
        expect(keyInput.disabled).toBe(true);
        expect(passphraseInput.disabled).toBe(false); // Required to unlock.

        isUnlocked.mockReturnValue(true);
        component.powVaultPassphrase = '';
        await render();
        expect(labelInput.disabled).toBe(false);
        expect(keyInput.disabled).toBe(false);
        expect(passphraseInput.disabled).toBe(true); // Session already unlocked.
        expect(save.disabled).toBe(false); // No need to re-enter passphrase for a new key.

        // Locking again must immediately disable both sensitive editing fields.
        isUnlocked.mockReturnValue(false);
        await render();
        expect(labelInput.disabled).toBe(true);
        expect(keyInput.disabled).toBe(true);
        expect(passphraseInput.disabled).toBe(false);
        expect(save.disabled).toBe(true);
    });

    it('keeps selector labels as translation keys until Transloco has loaded', () => {
        // Do not eagerly call translate() in the component constructor: the
        // asynchronous dictionary may not be ready, leaving raw keys visible.
        expect(component.storageOptions[0].name).toBe('configure-app.storage-options.browser-local-storage');
        expect(component.powOptions.find(option => option.value === 'clientWebGL')?.name)
            .toBe('configure-app.pow-options.client-side-gpu-webgl');
        expect(component.pendingOptions.find(option => option.value === 'amount')?.name)
            .toBe('configure-app.pending-options.automatic-largest-amount-first');
        expect(component.inactivityOptions.find(option => option.value === 15)?.params)
            .toEqual({ minutes: 15 });
        expect(component.selectedPoWOption).toBe('best');
        expect(component.selectedPendingOption).toBe('amount');
    });
});

// Behavior coverage is separate from the constructor smoke test above.
describe('ConfigureAppComponent server settings', () => {
    let component: ConfigureAppComponent;
    let settings: any;
    let notifications: any;
    let websocket: any;
    let wallet: any;
    beforeEach(() => {
        component = Object.create(ConfigureAppComponent.prototype);
        settings = {
            settings: { serverAPI: 'https://saved.example/rpc' },
            serverOptions: [{ value: 'custom', name: 'New', isLocal: false }],
            setAppSettings: vi.fn(), loadAppSettings: vi.fn(),
            saveLocalNode: vi.fn().mockName('saveLocalNode')
        };
        settings.setAppSettings.mockImplementation((values: any) => Object.assign(settings.settings, values));
        settings.saveLocalNode.mockImplementation((_name: string, api: string, ws: string | null) => {
            settings.serverOptions = [
                { value: 'custom', name: 'New', isLocal: false },
                { value: 'local-test', name: 'My node', isLocal: true, api, ws }
            ];
            return 'local-test';
        });
        settings.loadAppSettings.mockImplementation(() => {
            const node = settings.serverOptions.find((item: any) => item.value === settings.settings.serverName);
            settings.settings.serverAPI = node?.api || null;
            settings.settings.serverWS = node?.ws || null;
        });
        notifications = { sendWarning: vi.fn(), sendSuccess: vi.fn() };
        websocket = { forceReconnect: vi.fn() };
        wallet = {
            wallet: { accounts: [{ id: 'nano_test' }] },
            isConfigured: vi.fn().mockReturnValue(true),
            reloadBalances: vi.fn().mockResolvedValue(undefined)
        };
        Object.assign(component, {
            selectedServer: 'custom', serverAPI: 'https://new.example/rpc', serverWS: 'wss://new.example/ws',
            serverOptions: settings.serverOptions, serverNodeName: 'My node',
            showServerConfigs: () => true, selectedLocalNode: () => null,
            appSettings: settings, notifications, websocket, walletService: wallet,
            pow: {
                syncProviderFromSettings: vi.fn().mockName('syncProviderFromSettings'),
                initializeAndroidPwaExternalPoW: vi.fn().mockName('initializeAndroidPwaExternalPoW').mockResolvedValue(undefined)
            },
            api: { checkNodeAvailability: vi.fn().mockResolvedValue(undefined) },
            translocoService: { translate: (key: string) => key },
            node: { setLoading: vi.fn(), node: {} }, statsRequest: 0
        });
        vi.spyOn(component, 'updateNodeStats').mockResolvedValue(undefined);
    });
    it('rejects plaintext without changing the saved server or restarting the socket', async () => {
        component.serverAPI = 'http://example.invalid';
        await component.updateServerSettings();
        expect(notifications.sendWarning).toHaveBeenCalled();
        expect(settings.setAppSettings).not.toHaveBeenCalled();
        expect(websocket.forceReconnect).not.toHaveBeenCalled();
    });
    it('pins an explicitly saved RPC but enables fallback when The best is chosen', async () => {
        await component.updateServerSettings();
        expect(settings.settings.serverPinned).toBe(true);
        expect(settings.settings.serverName).toBe('local-test');

        component.selectedServer = 'random';
        component.showServerConfigs = () => false;
        (component as any).rpcRanking = { refresh: vi.fn().mockResolvedValue(undefined) };
        await component.updateServerSettings();
        expect(settings.settings.serverPinned).toBe(false);
        expect(settings.settings.serverName).toBe('random');
    });

    it('saves manually selected public RPC without a pin so a failed node can recover', async () => {
        settings.serverOptions.push(
            { value: 'twister32-rsnano', name: 'Twister32', api: 'https://twister32.changeip.net/proxy',
              ws: 'wss://twister32.changeip.net/ws', auth: null, allowFailover: true },
            { value: 'rainstorm', name: 'Rainstorm City', api: 'https://rainstorm.city/api',
              ws: 'wss://rainstorm.city/websocket', auth: null, allowFailover: true }
        );
        component.selectedServer = 'twister32-rsnano';
        component.showServerConfigs = () => false;
        await component.updateServerSettings();
        expect(settings.settings.serverPinned).toBe(false);
        expect(settings.settings.serverName).toBe('twister32-rsnano');
        expect(settings.settings.serverAPI).toBe('https://twister32.changeip.net/proxy');
    });

    it('reconnects immediately even while the balance refresh is pending', async () => {
        let resolve!: () => void;
        wallet.reloadBalances.mockReturnValue(new Promise<void>(r => resolve = r));
        const saving = component.updateServerSettings();
        expect(websocket.forceReconnect).toHaveBeenCalledTimes(1);
        resolve();
        await saving;
        expect(websocket.forceReconnect).toHaveBeenCalledTimes(1);
    });
    it('reports a single warning for an explicitly failed server change without a wallet', async () => {
        wallet.wallet.accounts = [];
        wallet.isConfigured.mockReturnValue(false);
        component.serverWS = ''; // RPC-only selection: explicit health check applies.
        (component as any).api.checkNodeAvailability.mockRejectedValue(new Error('offline'));
        await component.updateServerSettings();
        expect((component as any).api.checkNodeAvailability).toHaveBeenCalledWith(true);
        expect(notifications.sendWarning).toHaveBeenCalledTimes(1);
    });

    it('probes after saving an RPC-only server without a configured wallet', async () => {
        wallet.wallet.accounts = [];
        wallet.isConfigured.mockReturnValue(false);
        component.serverWS = '';
        await component.updateServerSettings();
        expect(wallet.reloadBalances).not.toHaveBeenCalled();
        expect((component as any).api.checkNodeAvailability).toHaveBeenCalledTimes(1);
        expect(websocket.forceReconnect).toHaveBeenCalledTimes(1);
    });
    it('checks RPC health on a walletless manual selection even with WebSocket configured', async () => {
        wallet.wallet.accounts = [];
        wallet.isConfigured.mockReturnValue(false);
        await component.updateServerSettings();
        expect(component.updateNodeStats).toHaveBeenCalledTimes(1);
        // ApiService.checkNodeAvailability uses block_count, never a fake account.
        expect((component as any).api.checkNodeAvailability).toHaveBeenCalledWith(true);
        expect(websocket.forceReconnect).toHaveBeenCalledTimes(1);
        expect(notifications.sendWarning).not.toHaveBeenCalled();
    });

    it('does not wait for an RPC-only availability check before requesting node stats', async () => {
        wallet.wallet.accounts = [];
        wallet.isConfigured.mockReturnValue(false);
        component.serverWS = '';
        let finishProbe!: () => void;
        const probe = new Promise<void>(resolve => { finishProbe = resolve; });
        (component as any).api.checkNodeAvailability.mockReturnValue(probe);
        const saving = component.updateServerSettings();
        expect((component as any).api.checkNodeAvailability).toHaveBeenCalledTimes(1);
        expect(component.updateNodeStats).toHaveBeenCalledTimes(1);
        finishProbe();
        await saving;
    });

    it('handles a failed refresh without retaining old statistics', async () => {
        component.nodeVendor = 'old server';
        wallet.reloadBalances.mockRejectedValue(new Error('offline'));
        await component.updateServerSettings();
        expect(component.nodeVendor).toBeNull();
        expect(notifications.sendWarning).toHaveBeenCalled();
        expect(websocket.forceReconnect).toHaveBeenCalled();
    });
});

describe('ConfigureAppComponent local-node management with The best selected', () => {
    let component: ConfigureAppComponent;
    let settings: any;
    let websocket: any;
    let wallet: any;
    let previousUIkit: any;

    beforeEach(() => {
        const local = {
            name: 'Nano.to (local)', value: 'local-nano-to', isLocal: true,
            api: 'https://rpc.nano.to/', ws: 'wss://ws.nano.to/'
        };
        settings = {
            settings: {
                serverName: 'random', serverAPI: 'https://rainstorm.city/api',
                serverWS: 'wss://rainstorm.city/websocket'
            },
            serverOptions: [local, {
                    name: 'Rainstorm City', value: 'rainstorm', isLocal: false,
                    api: 'https://rainstorm.city/api', ws: 'wss://rainstorm.city/websocket'
                }],
            removeLocalNode: vi.fn().mockName('removeLocalNode').mockImplementation((id: string) => {
                settings.serverOptions = settings.serverOptions.filter((node: any) => node.value !== id);
            }),
            setAppSettings: vi.fn().mockName('setAppSettings').mockImplementation((updates: any) => Object.assign(settings.settings, updates)),
            loadServerSettings: vi.fn().mockName('loadServerSettings').mockImplementation(() => {
                settings.settings.serverAPI = 'https://twister32.changeip.net/proxy';
                settings.settings.serverWS = 'wss://twister32.changeip.net/ws';
            }),
            saveAppSettings: vi.fn().mockName('saveAppSettings')
        };
        websocket = { forceReconnect: vi.fn().mockName('forceReconnect') };
        wallet = {
            wallet: { accounts: [{ id: 'nano_test' }] },
            reloadBalances: vi.fn().mockName('reloadBalances').mockResolvedValue(undefined)
        };
        component = Object.create(ConfigureAppComponent.prototype);
        Object.assign(component, {
            serverOptions: settings.serverOptions,
            selectedServer: 'random',
            localNodeToDeleteId: '',
            appSettings: settings,
            websocket, walletService: wallet,
            translocoService: { translate: (key: string) => key },
            notifications: { sendWarning: vi.fn().mockName('sendWarning') },
            rpcRanking: { refresh: vi.fn().mockName('refresh').mockResolvedValue(undefined) },
            localNodes: () => component.serverOptions.filter(node => node.isLocal),
            localNodeToDelete: () => component.localNodes().find(node => node.value === component.localNodeToDeleteId),
            serverConfigChange: vi.fn().mockName('serverConfigChange'),
            resetNodeStats: vi.fn().mockName('resetNodeStats'),
            updateNodeStats: vi.fn().mockName('updateNodeStats').mockResolvedValue(undefined)
        });
        previousUIkit = (window as any).UIkit;
        (window as any).UIkit = {
            modal: { confirm: vi.fn().mockName('confirm').mockResolvedValue(undefined) }
        };
    });

    afterEach(() => {
        (window as any).UIkit = previousUIkit;
    });

    it('lists only actual RPC nodes and switches connection modes outside the list', () => {
        const actionModes = [
            { value: 'random', api: null, name: 'The best' },
            { value: 'custom', api: null, name: 'New' },
            { value: 'offline', api: null, name: 'Offline' }
        ];
        component.serverOptions = [...settings.serverOptions, ...actionModes] as any;
        // Angular class-field initializers are not run by this prototype harness.
        component.availableServerNodes = () => component.serverOptions.filter(server => !!server.api && server.value !== 'custom');
        component.selectedServerIsNode = () => component.availableServerNodes().some(server => server.value === component.selectedServer);
        const nodes = component.availableServerNodes();
        expect(nodes.map(node => node.value)).toEqual(['local-nano-to', 'rainstorm']);
        expect(component.selectedServerIsNode()).toBe(false);

        component.selectServerNode('rainstorm');
        expect(component.selectedServer).toBe('rainstorm');
        expect(component.selectedServerIsNode()).toBe(true);

        component.selectServerMode('random');
        expect(component.selectedServerIsNode()).toBe(false);
        component.selectServerMode('custom');
        expect(component.selectedServer).toBe('custom');
        component.selectServerMode('offline');
        expect(component.selectedServer).toBe('offline');
        expect(component.serverConfigChange).toHaveBeenCalledTimes(4);
    });

    it('exposes the local-node deletion picker even when The best is selected', () => {
        expect(component.selectedServer).toBe('random');
        expect(component.localNodes().length).toBe(1);
        expect(component.localNodeToDelete()).toBeUndefined();
        component.localNodeToDeleteId = 'local-nano-to';
        expect(component.localNodeToDelete()?.name).toBe('Nano.to (local)');
    });

    it('does not delete anything without an explicit local-node target', async () => {
        await component.deleteLocalNode();
        expect(settings.removeLocalNode).not.toHaveBeenCalled();
    });

    it('deletes an inactive local node without changing The best or reconnecting', async () => {
        component.localNodeToDeleteId = 'local-nano-to';
        await component.deleteLocalNode();
        expect(settings.removeLocalNode).toHaveBeenCalledTimes(1);
        expect(settings.removeLocalNode).toHaveBeenCalledWith('local-nano-to');
        expect(component.selectedServer).toBe('random');
        expect(settings.settings.serverName).toBe('random');
        expect(settings.loadServerSettings).not.toHaveBeenCalled();
        expect(websocket.forceReconnect).not.toHaveBeenCalled();
        expect(wallet.reloadBalances).not.toHaveBeenCalled();
        expect(component.localNodes().length).toBe(0);
        expect(component.localNodeToDeleteId).toBe('');
    });

    it('switches to RsNano safely when the local node being deleted was active', async () => {
        settings.settings.serverName = 'local-nano-to';
        settings.settings.serverAPI = 'https://rpc.nano.to/';
        settings.settings.serverWS = 'wss://ws.nano.to/';
        component.selectedServer = 'local-nano-to';
        component.localNodeToDeleteId = 'local-nano-to';
        await component.deleteLocalNode();
        expect(settings.settings.serverName).toBe('twister32-rsnano');
        expect(component.selectedServer).toBe('twister32-rsnano');
        expect(websocket.forceReconnect).toHaveBeenCalledTimes(1);
        expect(wallet.reloadBalances).toHaveBeenCalledTimes(1);
    });
});


describe('ConfigureAppComponent live PoW selection label', () => {
    it('shows the fallback provider in the selected dropdown without changing wallet RPC or PoW mode', () => {
        const component = Object.create(ConfigureAppComponent.prototype) as ConfigureAppComponent;
        const settings = {
            powSource: 'server', serverName: 'rainstorm',
            serverAPI: 'https://rainstorm.city/api'
        };
        const active = {
            source: 'server', name: 'Rainstorm City',
            endpoint: 'https://rainstorm.city/api', status: 'unverified'
        };
        const translations: Record<string, string> = {
            'configure-app.pow-options.external-selected-server': 'Externe — serveur sélectionné',
            'configure-app.pow-options.external-provider': 'Externe',
            'configure-app.pow-options.best-option-available': 'Meilleure option disponible',
            'configure-app.pow-provider-fallback': 'secours PoW'
        };
        Object.assign(component, {
            selectedPoWOption: 'server',
            selectedServer: 'rainstorm',
            appSettings: {
                settings,
                serverOptions: [
                    { value: 'rainstorm', api: 'https://rainstorm.city/api', name: 'Rainstorm City' },
                    { value: 'twister32-rsnano', api: 'https://twister32.changeip.net/proxy',
                        work: 'https://twister32.changeip.net/pow', name: 'Twister32 RsNano' }
                ],
                getSelectedServerWorkUrl: () => ''
            },
            pow: {
                activeProvider$: { value: active },
                getPreferredBestPoWProvider: () => ({
                    name: 'Twister32 RsNano', endpoint: 'https://twister32.changeip.net/pow'
                })
            },
            powApiKeyVault: { hasKey: () => false },
            translocoService: {
                translate: (key: string) => translations[key] || key
            }
        });
        const label = () => component.getRemotePoWOptionName('server');
        expect(label()).toBe('Externe — serveur sélectionné (Rainstorm City)');

        active.name = 'Twister32 RsNano';
        active.endpoint = 'https://twister32.changeip.net/pow';
        active.status = 'available';
        expect(label()).toBe('Externe (Twister32 RsNano — secours PoW)');

        // A second external work provider becomes the active source dynamically.
        active.name = 'NanOslo';
        active.endpoint = 'https://nanoslo.0x.no/proxy';
        expect(label()).toBe('Externe (NanOslo — secours PoW)');
        expect(settings.serverName).toBe('rainstorm');
        expect(settings.serverAPI).toBe('https://rainstorm.city/api');
        expect(settings.powSource).toBe('server');
        expect(component.selectedPoWOption).toBe('server');

        // Do not display another attempted provider as selected before success.
        active.status = 'checking';
        expect(label()).toBe('Externe — serveur sélectionné (Rainstorm City)');

        // A draft option change is not an applied provider change.
        component.selectedPoWOption = 'best';
        expect(label()).toBe('Externe — serveur sélectionné');
        expect(component.getRemotePoWOptionName('best')).toBe('Meilleure option disponible');

        component.selectedPoWOption = 'server';
        settings.powSource = 'best';
        active.source = 'best';
        active.status = 'unverified';
        component.selectedPoWOption = 'best';
        expect(component.getRemotePoWOptionName('best'))
            .toBe('Meilleure option disponible (Twister32 RsNano)');
        // The saved RPC's name is not a fallback PoW selection.
        active.name = 'Twister32 RsNano';
        active.endpoint = 'https://twister32.changeip.net/pow';
        active.status = 'available';
        expect(component.getRemotePoWOptionName('best'))
            .toBe('Meilleure option disponible (Twister32 RsNano)');
        expect(settings.serverName).toBe('rainstorm');
        expect(settings.serverAPI).toBe('https://rainstorm.city/api');

        // The custom URL stays editable and persisted; only the visible source
        // label reflects a successful public PoW fallback.
        settings.powSource = 'custom';
        (settings as any).customWorkServer = 'https://proxy.nanos.cc/proxy';
        active.source = 'custom';
        active.status = 'available';
        active.name = 'Twister32 RsNano';
        active.endpoint = 'https://twister32.changeip.net/pow';
        component.selectedPoWOption = 'custom';
        expect(component.getRemotePoWOptionName('custom'))
            .toBe('configure-app.pow-options.external-custom-server (Twister32 RsNano — secours PoW)');
        expect(settings.serverAPI).toBe('https://rainstorm.city/api');
        expect((settings as any).customWorkServer).toBe('https://proxy.nanos.cc/proxy');
    });
});


describe('ConfigureAppComponent advanced-data deletion removes the PoW vault', () => {
    const testWindow = window as unknown as {
        UIkit?: {
            modal: {
                confirm: Mock;
            };
        };
    };
    let previousUIkit: typeof testWindow.UIkit;
    let component: ConfigureAppComponent;
    let confirm: Mock;
    let vault: {
        clearVault: Mock;
    };
    let wallet: {
        resetWallet: Mock;
        removeWalletData: Mock;
    };
    let workPool: {
        clearCache: Mock;
        deleteCache: Mock;
    };
    let settings: {
        clearAppSettings: Mock;
    };
    let notifications: {
        sendSuccess: Mock;
    };

    beforeEach(() => {
        previousUIkit = testWindow.UIkit;
        confirm = vi.fn().mockName('confirm').mockResolvedValue(undefined);
        testWindow.UIkit = { modal: { confirm } };
        component = Object.create(ConfigureAppComponent.prototype) as ConfigureAppComponent;
        vault = { clearVault: vi.fn().mockName('clearVault') };
        wallet = {
            resetWallet: vi.fn().mockName('resetWallet'),
            removeWalletData: vi.fn().mockName('removeWalletData')
        };
        workPool = {
            clearCache: vi.fn().mockName('clearCache'),
            deleteCache: vi.fn().mockName('deleteCache')
        };
        settings = { clearAppSettings: vi.fn().mockName('clearAppSettings') };
        notifications = { sendSuccess: vi.fn().mockName('sendSuccess') };
        Object.assign(component, {
            powApiKeyVault: vault,
            walletService: wallet,
            // The deletion flow must revoke Web Push before clearing wallet data.
            // Stub the isolated notification backend for these existing deletion tests.
            receivablePush: {
                disableWalletAlerts: vi.fn().mockName('disableWalletAlerts').mockResolvedValue(true),
                disable: vi.fn().mockName('disable').mockResolvedValue(true)
            },
            workPool,
            notifications,
            appSettings: settings,
            addressBook: { clearAddressBook: vi.fn().mockName('clearAddressBook') },
            repService: { resetRepresentativeList: vi.fn().mockName('resetRepresentativeList') },
            api: { deleteCache: vi.fn().mockName('deleteCache') },
            translocoService: { translate: (key: string) => key },
            powSelectedKeyId: 'key-id',
            powApiKeyInput: 'raw-secret-not-persisted',
            powApiKeyLabel: 'My key',
            powVaultPassphrase: 'a strong passphrase',
            loadFromSettings: vi.fn().mockName('loadFromSettings'),
            updateServerSettings: vi.fn().mockName('updateServerSettings').mockResolvedValue(undefined)
        });
    });
    afterEach(() => {
        if (previousUIkit === undefined)
            delete testWindow.UIkit;
        else
            testWindow.UIkit = previousUIkit;
    });

    it('deletes the PoW vault after confirming Delete wallet data', async () => {
        await component.clearWalletData();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(vi.mocked(confirm).mock.lastCall![0]).toContain('configure-app.pow-api-vault.delete-with-wallet');
        expect(vault.clearVault).toHaveBeenCalledTimes(1);
        expect(wallet.resetWallet).toHaveBeenCalledTimes(1);
        expect(wallet.removeWalletData).toHaveBeenCalledTimes(1);
        expect(workPool.deleteCache).not.toHaveBeenCalled();
        expect(settings.clearAppSettings).not.toHaveBeenCalled();
        expect(component.powApiKeyInput).toBe('');
        expect(component.powVaultPassphrase).toBe('');
        expect(component.powApiKeyLabel).toBe('');
        expect(component.powSelectedKeyId).toBe('');
    });

    it('deletes the PoW vault after confirming Delete all data', async () => {
        await component.clearAllData();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(vi.mocked(confirm).mock.lastCall![0]).toContain('configure-app.pow-api-vault.delete-with-wallet');
        expect(vault.clearVault).toHaveBeenCalledTimes(1);
        expect(wallet.resetWallet).toHaveBeenCalledTimes(1);
        expect(wallet.removeWalletData).toHaveBeenCalledTimes(1);
        expect(workPool.deleteCache).toHaveBeenCalledTimes(1);
        expect(settings.clearAppSettings).toHaveBeenCalledTimes(1);
        expect(component.powApiKeyInput).toBe('');
        expect(component.powSelectedKeyId).toBe('');
    });

    it('preserves wallet data when revoking receivable notifications fails', async () => {
        ((component as any).receivablePush.disableWalletAlerts as Mock).mockResolvedValue(false);
        await component.clearWalletData();
        expect(vault.clearVault).not.toHaveBeenCalled();
        expect(wallet.resetWallet).not.toHaveBeenCalled();
        expect(wallet.removeWalletData).not.toHaveBeenCalled();
    });

    it('preserves all app data when revoking all push subscriptions fails', async () => {
        ((component as any).receivablePush.disable as Mock).mockResolvedValue(false);
        await component.clearAllData();
        expect(vault.clearVault).not.toHaveBeenCalled();
        expect(wallet.resetWallet).not.toHaveBeenCalled();
        expect(wallet.removeWalletData).not.toHaveBeenCalled();
        expect(settings.clearAppSettings).not.toHaveBeenCalled();
    });

    it('cancelling either destructive action leaves the wallet and PoW vault intact', async () => {
        confirm.mockRejectedValue(new Error('Cancelled'));
        await component.clearWalletData();
        await component.clearAllData();
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(vault.clearVault).not.toHaveBeenCalled();
        expect(wallet.resetWallet).not.toHaveBeenCalled();
        expect(wallet.removeWalletData).not.toHaveBeenCalled();
        expect(workPool.deleteCache).not.toHaveBeenCalled();
        expect(settings.clearAppSettings).not.toHaveBeenCalled();
        expect(component.powApiKeyInput).toBe('raw-secret-not-persisted');
    });

    it('clearing only the PoW work cache keeps encrypted API keys intact', async () => {
        await component.clearWorkCache();
        expect(workPool.clearCache).toHaveBeenCalledTimes(1);
        expect(vault.clearVault).not.toHaveBeenCalled();
    });
});


describe('ConfigureAppComponent PoW API-key activation', () => {
    it('activates a selected key without entering a passphrase while unlocked', async () => {
        const component = Object.create(ConfigureAppComponent.prototype) as ConfigureAppComponent;
        const activateKey = vi.fn().mockName('activateKey').mockResolvedValue(undefined);
        const notifications = {
            sendSuccess: vi.fn().mockName('sendSuccess'),
            sendError: vi.fn().mockName('sendError')
        };
        Object.assign(component, {
            powApiKeyVault: {
                isUnlocked: true,
                getKeySummaries: () => [{ id: 'stored-key', provider: 'nano-to', label: 'Saved', active: false }],
                activateKey
            },
            pow: { syncProviderFromSettings: vi.fn().mockName('syncProviderFromSettings') },
            notifications,
            translocoService: { translate: (key: string) => key },
            powVaultPassphrase: '',
            powSelectedKeyId: 'stored-key',
            powVaultBusy: false
        });

        await component.activatePowApiKey();
        expect(activateKey).toHaveBeenCalledTimes(1);
        expect(activateKey).toHaveBeenCalledWith('nano-to', 'stored-key');
        expect(notifications.sendSuccess).toHaveBeenCalledTimes(1);
        expect(notifications.sendSuccess).toHaveBeenCalledWith('configure-app.pow-api-vault.activated');
        expect(notifications.sendError).not.toHaveBeenCalled();
        expect(component.powVaultPassphrase).toBe('');
        expect(component.powVaultBusy).toBe(false);
    });

    it('does not activate a selected key while the vault is locked', async () => {
        const component = Object.create(ConfigureAppComponent.prototype) as ConfigureAppComponent;
        const activateKey = vi.fn().mockName('activateKey').mockResolvedValue(undefined);
        Object.assign(component, {
            powApiKeyVault: {
                isUnlocked: false,
                getKeySummaries: () => [{ id: 'stored-key', provider: 'nano-to', label: 'Saved', active: false }],
                activateKey
            },
            powSelectedKeyId: 'stored-key',
            powVaultBusy: false
        });
        await component.activatePowApiKey();
        expect(activateKey).not.toHaveBeenCalled();
    });
});

describe('ConfigureAppComponent PoW API-key save errors', () => {
    it('reports an encryption failure as a red error notification without claiming success', async () => {
        const component = Object.create(ConfigureAppComponent.prototype) as ConfigureAppComponent;
        const notifications = {
            sendSuccess: vi.fn().mockName('sendSuccess'),
            sendError: vi.fn().mockName('sendError'),
            sendWarning: vi.fn().mockName('sendWarning')
        };
        const saveKey = vi.fn().mockName('saveKey').mockRejectedValue(new Error('Failed to seal vault'));
        Object.assign(component, {
            powApiKeyVault: { saveKey },
            notifications,
            translocoService: { translate: (key: string) => key },
            powApiKeyInput: 'NANO-NEW-KEY-123456',
            powVaultPassphrase: 'existing vault phrase',
            powApiKeyLabel: 'Second key',
            powSelectedKeyId: 'original-id',
            powVaultBusy: false
        });

        await component.savePowApiKey();
        expect(saveKey).toHaveBeenCalledTimes(1);
        expect(saveKey).toHaveBeenCalledWith('nano-to', 'NANO-NEW-KEY-123456', 'existing vault phrase', 'Second key');
        expect(notifications.sendError).toHaveBeenCalledTimes(1);
        expect(notifications.sendError).toHaveBeenCalledWith('configure-app.pow-api-vault.failed');
        expect(notifications.sendWarning).not.toHaveBeenCalled();
        expect(notifications.sendSuccess).not.toHaveBeenCalled();
        expect(component.powSelectedKeyId).toBe('original-id');
        expect(component.powVaultBusy).toBe(false);
    });
});

describe('ConfigureAppComponent selected PoW key deletion', () => {
    const windowWithUIkit = window as unknown as {
        UIkit?: {
            modal: {
                confirm: Mock;
            };
        };
    };
    let previousUIkit: typeof windowWithUIkit.UIkit;
    let component: ConfigureAppComponent;
    let confirm: Mock;
    let vault: any;
    let notify: any;
    let pow: any;

    beforeEach(() => {
        previousUIkit = windowWithUIkit.UIkit;
        confirm = vi.fn().mockName('confirm').mockResolvedValue(undefined);
        windowWithUIkit.UIkit = { modal: { confirm } };
        component = Object.create(ConfigureAppComponent.prototype) as ConfigureAppComponent;
        vault = {
            isUnlocked: true,
            getKeySummaries: vi.fn().mockName('getKeySummaries').mockReturnValue([
                { id: 'active-key-id', label: 'Nano.to active', provider: 'nano-to', active: true }
            ]),
            removeKey: vi.fn().mockName('removeKey').mockResolvedValue(undefined)
        };
        notify = { sendSuccess: vi.fn().mockName('sendSuccess'), sendWarning: vi.fn().mockName('sendWarning') };
        pow = { syncProviderFromSettings: vi.fn().mockName('syncProviderFromSettings') };
        Object.assign(component, {
            powApiKeyVault: vault,
            notifications: notify,
            pow,
            translocoService: { translate: (key: string) => key },
            powApiProvider: 'nano-to',
            powSelectedKeyId: '',
            powApiKeyInput: '',
            powVaultPassphrase: '',
            powVaultBusy: false
        });
    });
    afterEach(() => {
        if (previousUIkit === undefined)
            delete windowWithUIkit.UIkit;
        else
            windowWithUIkit.UIkit = previousUIkit;
    });

    it('deletes an active stored key with empty new-key and phrase inputs after confirmation', async () => {
        expect(component.selectedPowKeyId()).toBe('active-key-id');
        await component.removePowApiKey();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm).toHaveBeenCalledWith('configure-app.pow-api-vault.delete-confirm');
        expect(vault.removeKey).toHaveBeenCalledTimes(1);
        expect(vault.removeKey).toHaveBeenCalledWith('nano-to', null, 'active-key-id');
        expect(component.powSelectedKeyId).toBe('');
        expect(pow.syncProviderFromSettings).toHaveBeenCalledTimes(1);
        expect(pow.syncProviderFromSettings).toHaveBeenCalledWith(true);
        expect(notify.sendSuccess).toHaveBeenCalled();
    });

    it('does not delete the key when confirmation is cancelled', async () => {
        confirm.mockRejectedValue(new Error('cancel'));
        component.powSelectedKeyId = 'active-key-id';
        await component.removePowApiKey();
        expect(vault.removeKey).not.toHaveBeenCalled();
        expect(component.powSelectedKeyId).toBe('active-key-id');
        expect(notify.sendWarning).not.toHaveBeenCalled();
    });

    it('does not delete while vault is locked or without a selected key', async () => {
        vault.isUnlocked = false;
        await component.removePowApiKey();
        expect(confirm).not.toHaveBeenCalled();
        vault.isUnlocked = true;
        vault.getKeySummaries.mockReturnValue([]);
        await component.removePowApiKey();
        expect(confirm).not.toHaveBeenCalled();
        expect(vault.removeKey).not.toHaveBeenCalled();
    });
});
