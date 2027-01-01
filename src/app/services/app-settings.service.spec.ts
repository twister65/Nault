import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed, inject } from '@angular/core/testing';

import { environment } from '../../environments/environment';
import { AppSettingsService, allowsRpcFallback, orderRpcFallbackEndpoints } from './app-settings.service';
import { DEFAULT_REPRESENTATIVE } from './default-representative';

describe('AppSettingsService', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [AppSettingsService]
        });
    });

    it('should be created', inject([AppSettingsService], (service: AppSettingsService) => {
        expect(service).toBeTruthy();
    }));

    it('defaults to no identicons on first launch and after reset, preserving saved choices', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        const nodes = localStorage.getItem('nanovault-rpc-local-nodes');
        try {
            expect(service.settings.identiconsStyle).toBe('none');
            service.clearAppSettings();
            service.loadAppSettings('fr-FR');
            expect(service.settings.identiconsStyle).toBe('none');
            for (const style of ['nanoidenticons', 'natricon', 'none']) {
                service.setAppSetting('identiconsStyle', style);
                service.loadAppSettings('fr-FR');
                expect(service.settings.identiconsStyle).toBe(style);
            }
            service.setAppSetting('identiconsStyle', 'nanoidenticons');
            service.clearAppSettings();
            expect(service.settings.identiconsStyle).toBe('none');
        } finally {
            if (previous === null) localStorage.removeItem(service.storeKey);
            else localStorage.setItem(service.storeKey, previous);
            if (nodes === null) localStorage.removeItem('nanovault-rpc-local-nodes');
            else localStorage.setItem('nanovault-rpc-local-nodes', nodes);
        }
    }));

    it('retires the saved manual theme without changing unrelated preferences', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        try {
            for (const lightModeEnabled of [true, false]) {
                localStorage.setItem(service.storeKey, JSON.stringify({ ...service.settings, lightModeEnabled, displayCurrency: 'EUR' }));
                service.loadAppSettings('fr-FR');
                expect(service.settings).not.toHaveProperty('lightModeEnabled');
                expect(service.settings.displayCurrency).toBe('EUR');
                const saved = JSON.parse(localStorage.getItem(service.storeKey)!);
                expect(saved).not.toHaveProperty('lightModeEnabled');
                expect(saved.displayCurrency).toBe('EUR');
            }
        } finally {
            if (previous === null) localStorage.removeItem(service.storeKey);
            else localStorage.setItem(service.storeKey, previous);
        }
    }));

    it('uses Twister32 for fresh settings, resets and a one-time legacy migration', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        const markerKey = 'nanovault-default-representative-twister32-v1';
        const marker = localStorage.getItem(markerKey);
        const nodes = localStorage.getItem('nanovault-rpc-local-nodes');
        try {
            service.clearAppSettings();
            expect(service.settings.defaultRepresentative).toBe(DEFAULT_REPRESENTATIVE.id);
            localStorage.removeItem(markerKey);
            localStorage.setItem(service.storeKey, JSON.stringify({ ...service.settings, defaultRepresentative: null }));
            service.loadAppSettings('fr-FR');
            expect(service.settings.defaultRepresentative).toBe(DEFAULT_REPRESENTATIVE.id);
            service.setAppSetting('defaultRepresentative', null);
            service.loadAppSettings('fr-FR');
            expect(service.settings.defaultRepresentative).toBeNull();
            service.setAppSetting('defaultRepresentative', 'nano_custom');
            service.loadAppSettings('fr-FR');
            expect(service.settings.defaultRepresentative).toBe('nano_custom');
            service.clearAppSettings();
            expect(service.settings.defaultRepresentative).toBe(DEFAULT_REPRESENTATIVE.id);
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
            if (marker === null)
                localStorage.removeItem(markerKey);
            else
                localStorage.setItem(markerKey, marker);
            if (nodes === null)
                localStorage.removeItem('nanovault-rpc-local-nodes');
            else
                localStorage.setItem('nanovault-rpc-local-nodes', nodes);
        }
    }));

    it('defaults to best PoW on a fresh launch and after reset without changing saved choices', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        const localNodes = localStorage.getItem('nanovault-rpc-local-nodes');
        try {
            service.clearAppSettings();
            expect(service.settings.powSource).toBe('best');
            service.loadAppSettings('fr-FR');
            expect(service.settings.powSource).toBe('best');
            service.setAppSettings({ powSource: 'server' });
            service.loadAppSettings('fr-FR');
            expect(service.settings.powSource).toBe('server');
            service.clearAppSettings();
            expect(service.settings.powSource).toBe('best');
        }
        finally {
            if (previous === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, previous);
            if (localNodes === null)
                localStorage.removeItem('nanovault-rpc-local-nodes');
            else
                localStorage.setItem('nanovault-rpc-local-nodes', localNodes);
        }
    }));

    it('normalizes restored and imported local PoW settings in the remote-only profile', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        const original = environment.localPow;
        environment.localPow = false;
        try {
            localStorage.setItem(service.storeKey, JSON.stringify({ ...service.settings, powSource: 'clientCPU' }));
            service.loadAppSettings('fr-FR');
            expect(service.settings.powSource).toBe('best');
            expect(JSON.parse(localStorage.getItem(service.storeKey)!).powSource).toBe('best');
            service.setAppSettings({ powSource: 'clientWebGL' });
            expect(service.settings.powSource).toBe('best');
            for (const source of ['nanoTo', 'server', 'custom'] as const) {
                service.setAppSetting('powSource', source);
                expect(service.settings.powSource).toBe(source);
            }
        } finally {
            environment.localPow = original;
            if (saved === null) localStorage.removeItem(service.storeKey);
            else localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('defaults to the OS French language only when there is no saved choice', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.removeItem(service.storeKey);
            service.settings.language = '';
            service.loadAppSettings('fr-FR');
            expect(service.settings.language).toBe('fr');
            service.settings.language = 'es';
            service.loadAppSettings('fr-FR');
            expect(service.settings.language).toBe('es');
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('restores the OS-language default after clearing application settings', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            service.clearAppSettings();
            expect(service.settings.language).toBe('');
            service.loadAppSettings('fr_FR');
            expect(service.settings.language).toBe('fr');
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('uses German and regional language codes from the OS locale', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.removeItem(service.storeKey);
            for (const [locale, expected] of [['de-DE', 'de'], ['de_AT', 'de'], ['es-MX', 'es'], ['fr-CA', 'fr']]) {
                service.settings.language = '';
                service.loadAppSettings(locale);
                expect(service.settings.language).toBe(expected);
            }
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('selects the Traditional Chinese dictionary for Traditional Chinese system locales', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.removeItem(service.storeKey);
            for (const locale of ['zh-HK', 'zh_HK', 'zh-Hant-HK', 'zh-Hant', 'zh-TW', 'zh-MO', 'zh']) {
                service.settings.language = '';
                service.loadAppSettings(locale);
                expect(service.settings.language).toBe('zh-Hant');
            }

        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('resolves the new locales and OS regional variants', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.removeItem(service.storeKey);
            const expectedLocales = [
                ['nb-NO', 'nb'], ['no-NO', 'nb'],
                ['da-DK', 'da'], ['nl-NL', 'nl'], ['fi-FI', 'fi'],
                ['pt-BR', 'pt-BR'], ['pt-PT', 'pt-BR'], ['pt', 'pt-BR'],
                ['it-IT', 'it'], ['ja-JP', 'ja'], ['ko-KR', 'ko'],
                ['zh-CN', 'zh-Hans'], ['zh_Hans_CN', 'zh-Hans'],
                ['zh-Hans', 'zh-Hans'], ['zh-SG', 'zh-Hans'], ['zh-MY', 'zh-Hans']
            ];
            for (const [locale, expected] of expectedLocales) {
                service.settings.language = '';
                service.loadAppSettings(locale);
                expect(service.settings.language).toBe(expected);
            }
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('migrates saved Chinese preferences to script-based IDs without losing other preferences', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            for (const [legacy, canonical] of [['zh-hk', 'zh-Hant'], ['zh-CN', 'zh-Hans'], ['zh-Hant', 'zh-Hant'], ['zh-Hans', 'zh-Hans']]) {
                localStorage.setItem(service.storeKey, JSON.stringify({ ...service.settings, language: legacy, displayCurrency: 'EUR' }));
                service.loadAppSettings('en-US');
                expect(service.settings.language).toBe(canonical);
                expect(service.settings.displayCurrency).toBe('EUR');
                expect(JSON.parse(localStorage.getItem(service.storeKey) || '{}').language).toBe(canonical);
            }
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('defaults to English for an unsupported OS locale instead of choosing the browser language', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.removeItem(service.storeKey);
            service.settings.language = '';
            service.loadAppSettings('ru-RU');
            expect(service.settings.language).toBe('en');
            service.settings.language = '';
            service.loadAppSettings('ar-SA');
            expect(service.settings.language).toBe('en');
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('preserves a supported saved language over the OS locale', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.setItem(service.storeKey, JSON.stringify({ ...service.settings, language: 'es' }));
            service.loadAppSettings('de-DE');
            expect(service.settings.language).toBe('es');
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('normalizes an unsupported saved language to English without losing other settings', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.setItem(service.storeKey, JSON.stringify({
                ...service.settings, language: 'ru-RU', displayCurrency: 'EUR'
            }));
            service.loadAppSettings('de-DE');
            expect(service.settings.language).toBe('en');
            expect(service.settings.displayCurrency).toBe('EUR');
            const restored = JSON.parse(localStorage.getItem(service.storeKey) || '{}');
            expect(restored.language).toBe('en');
            expect(restored.displayCurrency).toBe('EUR');
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it("normalizes a saved German regional variant without ignoring the user preference", inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem(service.storeKey);
        try {
            localStorage.setItem(service.storeKey, JSON.stringify({ ...service.settings, language: 'de-CH' }));
            service.loadAppSettings('fr-FR');
            expect(service.settings.language).toBe('de');
            expect(JSON.parse(localStorage.getItem(service.storeKey) || '{}').language).toBe('de');
        }
        finally {
            if (saved === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, saved);
        }
    }));

    it('lists Twister32 RsNano as the first-launch default', inject([AppSettingsService], (service: AppSettingsService) => {
        const server = service.serverOptions.find(option => option.value === 'twister32-rsnano');
        expect(server).toBeTruthy();
        if (!server)
            throw new Error('Twister32 RsNano must be listed in serverOptions');
        expect(server.api).toBe('https://twister32.changeip.net/proxy');
        expect(server.ws).toBe('wss://twister32.changeip.net/ws');
        expect(server.work).toBe('https://twister32.changeip.net/pow');
        expect(server.shouldRandom).toBe(false);
    }));

    it('retains the dedicated /pow endpoint when The best selects RsNano by RPC URL', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverName = 'random';
        service.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        expect(service.getSelectedServerWorkUrl()).toBe('https://twister32.changeip.net/pow');
    }));

    it('uses the dedicated PoW URL only for the explicitly selected Twister32 server', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverName = 'twister32-rsnano';
        expect(service.getSelectedServerWorkUrl()).toBe('https://twister32.changeip.net/pow');

        ['rainstorm', 'nanoslo', 'random', 'custom', 'offline'].forEach(serverName => {
            service.settings.serverName = serverName;
            expect(service.getSelectedServerWorkUrl()).toBe('');
        });
    }));

    it('keeps the former random flags without using random selection', inject([AppSettingsService], (service: AppSettingsService) => {
        const active = service.serverOptions.filter(server => server.shouldRandom).map(server => server.value);
        expect(active).toEqual(['rainstorm', 'nanoslo']);
        expect(service.serverOptions.some(server => server.value === 'berrypay')).toBe(false);
        expect(active).not.toContain('twister32-rsnano');
        expect(service.serverOptions.some(server => server.value === 'twister32-rsnano')).toBe(true);
    }));

    it('includes Nano.to from the official registry with its canonical WebSocket URL', inject([AppSettingsService], (service: AppSettingsService) => {
        // A missing trailing slash used to fail the exact URL validation and
        // silently omit this valid official node from the server dropdown.
        const nanoTo = service.serverOptions.find(option => option.value === 'nano-to');
        expect(nanoTo).toBeDefined();
        expect(nanoTo?.name).toBe('Nano.to');
        expect(nanoTo?.api).toBe('https://rpc.nano.to/');
        expect(nanoTo?.ws).toBe('wss://ws.nano.to/');
        expect(nanoTo?.allowFailover).toBe(true);
    }));

    it('registers Bitrequest as an unauthenticated RPC/WSS backup, not a PoW provider', inject([AppSettingsService], (service: AppSettingsService) => {
        const bitrequest = service.serverOptions.find(node => node.value === 'bitrequest')!;
        expect(bitrequest).toMatchObject({
            api: 'https://www.bitrequest.app:57918/', ws: 'wss://bitrequest.app:57928/',
            auth: null, shouldRandom: false, allowFailover: true
        });
        expect(bitrequest.work).toBeUndefined();
        expect(allowsRpcFallback('twister32-rsnano', bitrequest)).toBe(true);
        expect(allowsRpcFallback('nano-to', bitrequest)).toBe(true);
        expect(allowsRpcFallback('rainstorm', bitrequest)).toBe(false);
        expect(allowsRpcFallback('random', bitrequest)).toBe(true);
        expect(allowsRpcFallback('twister32-rsnano', { ...bitrequest, ws: 'wss://other.invalid/' })).toBe(false);
        expect(allowsRpcFallback('twister32-rsnano', { ...bitrequest, isLocal: true })).toBe(false);
        expect(orderRpcFallbackEndpoints('twister32-rsnano', [bitrequest.api!, 'https://rpc.nano.to/']))
            .toEqual(['https://rpc.nano.to/', bitrequest.api]);
        expect(orderRpcFallbackEndpoints('twister32-rsnano', [bitrequest.api!])).toEqual([bitrequest.api]);
    }));

    it('retains SomeNano while removing the temporary SpyNano test server from production', inject([AppSettingsService], (service: AppSettingsService) => {
        const someNano = service.serverOptions.find(option => option.value === 'somenano');
        expect(someNano?.name).toBe('SomeNano');
        expect(someNano?.api).toBe('https://node.somenano.com/proxy');
        expect(someNano?.shouldRandom).toBe(false);
        expect(someNano?.allowFailover).toBe(true);
        expect(service.serverOptions.some(option => option.value === 'spynano')).toBe(false);
        expect(service.serverOptions.some(option => option.api === 'https://node.spynano.org/proxy')).toBe(false);
    }));

    it('persists a failover, WebSocket endpoint and notification event only once', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverName = 'twister32-rsnano';
        service.loadServerSettings();
        const previous = service.settings.serverAPI!;
        const onFailover = vi.fn().mockName('onFailover');
        service.serverFailover$.subscribe(onFailover);
        expect(service.activateFailover('twister32-rsnano', previous, 'https://rainstorm.city/api')).toBe(false);
        expect(service.activateFailover('twister32-rsnano', previous, 'https://nanoslo.0x.no/proxy')).toBe(false);
        expect(service.activateFailover('twister32-rsnano', previous, 'https://node.somenano.com/proxy')).toBe(false);
        expect(service.activateFailover('twister32-rsnano', previous, 'https://rpc.nano.to/')).toBe(true);
        expect(service.settings.serverName).toBe('nano-to');
        expect(service.settings.serverAPI).toBe('https://rpc.nano.to/');
        expect(service.settings.serverWS).toBe('wss://ws.nano.to/');
        expect(service.settings.serverAuth).toBeNull();
        expect(JSON.parse(localStorage.getItem(service.storeKey)!).serverName).toBe('nano-to');
        expect(onFailover).toHaveBeenCalledWith({ previousName: 'Twister32 RsNano', nextName: 'Nano.to' });
        expect(service.activateFailover('twister32-rsnano', previous, 'https://nanoslo.0x.no/proxy')).toBe(false);
        expect(onFailover).toHaveBeenCalledTimes(1);
        // A later failure of Nano.to may use Bitrequest, but never other community nodes.
        expect(service.activateFailover('nano-to', 'https://rpc.nano.to/', 'https://rainstorm.city/api')).toBe(false);
        expect(service.activateFailover('nano-to', 'https://rpc.nano.to/', 'https://www.bitrequest.app:57918/')).toBe(true);
        expect(service.settings.serverName).toBe('bitrequest');
        expect(service.settings.serverWS).toBe('wss://bitrequest.app:57928/');
        expect(service.activateFailover('bitrequest', service.settings.serverAPI!, 'https://rainstorm.city/api')).toBe(false);
        expect(service.activateFailover('bitrequest', service.settings.serverAPI!, previous)).toBe(true);
        expect(service.settings.serverAPI).toBe(previous);
    }));

    it('restores failover for old Preview public-node pins and switches on verified failure', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverName = 'twister32-rsnano';
        service.settings.serverPinned = true; // Persisted by the initial PR #147 Preview
        service.loadServerSettings();
        expect(service.settings.serverPinned).toBe(false);
        expect(service.settings.serverAPI).toBe('https://twister32.changeip.net/proxy');
        expect(service.activateFailover('twister32-rsnano', 'https://twister32.changeip.net/proxy', 'https://rpc.nano.to/')).toBe(true);
        expect(service.settings.serverName).toBe('nano-to');
        expect(service.settings.serverAPI).toBe('https://rpc.nano.to/');
        expect(service.settings.serverWS).toBe('wss://ws.nano.to/');
        expect(JSON.parse(localStorage.getItem(service.storeKey)!).serverPinned).toBe(false);
    }));

    it('keeps authenticated private nodes pinned despite the public failover change', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        const nodes = localStorage.getItem('nanovault-rpc-local-nodes');
        try {
            const id = service.saveLocalNode('Private RPC', 'https://private.example/rpc',
                'wss://private.example/ws', 'secret');
            service.settings.serverName = id;
            service.settings.serverPinned = true;
            service.loadServerSettings();
            expect(service.settings.serverPinned).toBe(true);
            expect(service.activateFailover(id, 'https://private.example/rpc',
                'https://rainstorm.city/api')).toBe(false);
        } finally {
            if (previous === null) localStorage.removeItem(service.storeKey);
            else localStorage.setItem(service.storeKey, previous);
            if (nodes === null) localStorage.removeItem('nanovault-rpc-local-nodes');
            else localStorage.setItem('nanovault-rpc-local-nodes', nodes);
        }
    }));

    it('retains the selected fallback and best mode while ranked scans are unavailable', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverPinned = false;
        service.settings.serverName = 'random';
        service.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        expect(service.activateFailover('random', 'https://twister32.changeip.net/proxy', 'https://rainstorm.city/api')).toBe(true);
        expect(service.settings.serverName).toBe('random');
        expect(service.settings.serverAPI).toBe('https://rainstorm.city/api');
        service.loadServerSettings();
        expect(service.settings.serverName).toBe('random');
        expect(service.settings.serverAPI).toBe('https://rainstorm.city/api');
    }));

    it('never switches a custom RPC or explicit offline selection', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverName = 'custom';
        service.settings.serverAPI = 'https://private.invalid/rpc';
        service.settings.serverAuth = 'secret';
        expect(service.activateFailover('custom', 'https://private.invalid/rpc', 'https://rainstorm.city/api')).toBe(false);
        service.settings.serverName = 'offline';
        expect(service.activateFailover('offline', 'https://private.invalid/rpc', 'https://rainstorm.city/api')).toBe(false);
        expect(service.settings.serverAPI).toBe('https://private.invalid/rpc');
    }));

    it('removes Berry Pay and falls back safely for previously saved selections', inject([AppSettingsService], (service: AppSettingsService) => {
        for (const removedServer of ['berrypay']) {
            expect(service.serverOptions.some(server => server.value === removedServer)).toBe(false);

            service.settings.serverName = removedServer;
            service.loadServerSettings();

            expect(service.settings.serverName).toBe('twister32-rsnano');
            expect(service.settings.serverAPI).toBe('https://twister32.changeip.net/proxy');
        }

        expect(service.knownApiEndpoints).toContain('node.somenano.com/proxy');
        expect(service.knownApiEndpoints).not.toContain('xno-rpc.berrypay.org/proxy');
    }));
    it('never waits for ranking or changes RsNano on a fresh first start', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        try {
            localStorage.removeItem(service.storeKey);
            service.loadAppSettings('en');
            expect(service.settings.serverName).toBe('twister32-rsnano');
            expect(service.settings.serverAPI).toBe('https://twister32.changeip.net/proxy');
        }
        finally {
            if (previous === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, previous);
        }
    }));

    it('uses the fastest validated candidate only when The best is selected', inject([AppSettingsService], (service: AppSettingsService) => {
        service.setRankedEndpoints(['https://nanoslo.0x.no/proxy', 'https://rainstorm.city/api']);
        service.settings.serverName = 'random'; // persisted legacy identifier
        service.loadServerSettings();
        expect(service.settings.serverAPI).toBe('https://nanoslo.0x.no/proxy');
        expect(service.getRankedFallbackEndpoints('https://nanoslo.0x.no/proxy'))
            .toEqual(['https://rainstorm.city/api']);
    }));

    it('keeps an explicitly saved The best RPC selection even with Best PoW', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        try {
            service.setAppSettings({ serverName: 'random', powSource: 'best' });
            service.loadAppSettings('en');
            expect(service.settings.serverName).toBe('random');
            expect(service.settings.powSource).toBe('best');
        }
        finally {
            if (previous === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, previous);
        }
    }));

    it('applies a saved best-mode choice once when background checks complete', inject([AppSettingsService], (service: AppSettingsService) => {
        service.settings.serverName = 'random';
        service.loadServerSettings(); // ranking still pending: temporary RsNano
        expect(service.settings.serverAPI).toBe('https://twister32.changeip.net/proxy');
        const selection = vi.fn().mockName('bestSelected');
        service.serverBestSelected$.subscribe(selection);
        service.setRankedEndpoints(['https://nanoslo.0x.no/proxy', 'https://rainstorm.city/api']);
        expect(service.settings.serverName).toBe('random');
        expect(service.settings.serverAPI).toBe('https://nanoslo.0x.no/proxy');
        expect(selection).toHaveBeenCalledTimes(1);
        service.setRankedEndpoints(['https://rainstorm.city/api']);
        expect(service.settings.serverAPI).toBe('https://nanoslo.0x.no/proxy');
        expect(selection).toHaveBeenCalledTimes(1);
    }));

    it('persists a public-compatible local WSS node and allows ranking and failover', inject([AppSettingsService], (service: AppSettingsService) => {
        const id = service.saveLocalNode('My node', 'https://mine.example/rpc', 'wss://mine.example/ws', null);
        try {
            service.setAppSettings({ serverName: id });
            service.loadAppSettings();
            expect(service.settings.serverName).toBe(id);
            expect(service.settings.serverAPI).toBe('https://mine.example/rpc');
            expect(service.serverOptions.find(node => node.value === id)?.isLocal).toBe(true);
            expect(service.serverOptions.find(node => node.value === id)?.allowFailover).toBe(true);
            service.setRankedEndpoints(['https://mine.example/rpc', 'https://rainstorm.city/api']);
            expect(service.getRankedFallbackEndpoints('https://twister32.changeip.net/proxy'))
                .toContain('https://mine.example/rpc');
            service.removeLocalNode(id);
            expect(service.serverOptions.some(node => node.value === id)).toBe(false);
            expect(service.getRankedFallbackEndpoints('https://twister32.changeip.net/proxy'))
                .not.toContain('https://mine.example/rpc');
        }
        finally {
            service.removeLocalNode(id);
        }
    }));

    it('does not store RPC authorization tokens in app settings or local-node preferences', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        const nodes = localStorage.getItem('nanovault-rpc-local-nodes');
        const credential = 'Bearer session-only-secret';
        let id = '';
        try {
            id = service.saveLocalNode('Private test RPC', 'https://private.example/rpc',
                'wss://private.example/ws', credential);
            service.setAppSettings({ serverName: id, serverAuth: credential });
            expect(service.settings.serverAuth).toBe(credential);
            expect(service.serverOptions.find(node => node.value === id)?.auth).toBe(credential);
            expect(localStorage.getItem(service.storeKey)).not.toContain(credential);
            expect(localStorage.getItem('nanovault-rpc-local-nodes')).not.toContain(credential);
            expect(JSON.parse(localStorage.getItem(service.storeKey) || '{}').serverAuth).toBeUndefined();

            service.loadAppSettings();
            expect(service.settings.serverAuth).toBe(credential);
            expect(service.serverOptions.find(node => node.value === id)?.allowFailover).toBe(false);

            // Simulate a fresh app session without the previous in-memory token.
            (service as any).localAuth.clear();
            service.settings.serverAuth = null;
            service.loadAppSettings();
            const savedNode = service.serverOptions.find(node => node.value === id);
            expect(savedNode?.auth).toBeNull();
            expect(savedNode?.authRequired).toBe(true);
            expect(savedNode?.allowFailover).toBe(false);
            expect(service.settings.serverAuth).toBeNull();
        } finally {
            if (id) (service as any).localAuth.delete(id);
            if (previous === null) localStorage.removeItem(service.storeKey);
            else localStorage.setItem(service.storeKey, previous);
            if (nodes === null) localStorage.removeItem('nanovault-rpc-local-nodes');
            else localStorage.setItem('nanovault-rpc-local-nodes', nodes);
        }
    }));

    it('never forwards a private RPC token when an existing local node endpoint changes', inject([AppSettingsService], (service: AppSettingsService) => {
        const saved = localStorage.getItem('nanovault-rpc-local-nodes');
        let id = '';
        try {
            id = service.saveLocalNode('Private RPC', 'https://trusted.example/rpc',
                'wss://trusted.example/ws', 'Bearer exact-host-secret');
            const edited = service.saveLocalNode('Updated endpoint', 'https://other.example/rpc',
                'wss://other.example/ws', null, id);
            expect(edited).toBe(id);
            const node = service.serverOptions.find(candidate => candidate.value === id);
            expect(node?.auth).toBeNull();
            expect(node?.authRequired).toBe(true);
            expect(node?.allowFailover).toBe(false);
            expect(localStorage.getItem('nanovault-rpc-local-nodes')).not.toContain('exact-host-secret');

            service.saveLocalNode('Updated endpoint', 'https://other.example/rpc',
                'wss://other.example/ws', 'Bearer new-host-secret', id);
            expect(service.serverOptions.find(candidate => candidate.value === id)?.auth)
                .toBe('Bearer new-host-secret');
        } finally {
            if (id) service.removeLocalNode(id);
            if (saved === null) localStorage.removeItem('nanovault-rpc-local-nodes');
            else localStorage.setItem('nanovault-rpc-local-nodes', saved);
        }
    }));

    it('scrubs old cleartext credentials while retaining an authenticated local node as private', inject([AppSettingsService], (service: AppSettingsService) => {
        const previous = localStorage.getItem(service.storeKey);
        const nodes = localStorage.getItem('nanovault-rpc-local-nodes');
        const id = 'local-legacy-private';
        const legacyAuth = 'Bearer old-stored-secret';
        try {
            localStorage.setItem(service.storeKey, JSON.stringify({
                ...service.settings, serverName: id,
                serverAPI: 'https://legacy.example/rpc', serverAuth: legacyAuth
            }));
            localStorage.setItem('nanovault-rpc-local-nodes', JSON.stringify([{
                name: 'Legacy private RPC', value: id, api: 'https://legacy.example/rpc',
                ws: 'wss://legacy.example/ws', auth: legacyAuth, isLocal: true,
                shouldRandom: false, allowFailover: false
            }]));
            service.loadAppSettings();
            expect(service.settings.serverName).toBe(id);
            expect(service.settings.serverAPI).toBe('https://legacy.example/rpc');
            expect(service.settings.serverAuth).toBeNull();
            expect(localStorage.getItem(service.storeKey)).not.toContain(legacyAuth);
            expect(localStorage.getItem('nanovault-rpc-local-nodes')).not.toContain(legacyAuth);
            expect(JSON.parse(localStorage.getItem(service.storeKey) || '{}').serverAuth).toBeUndefined();
            const restored = service.serverOptions.find(node => node.value === id);
            expect(restored?.authRequired).toBe(true);
            expect(restored?.allowFailover).toBe(false);
            expect(service.activateFailover(id, 'https://legacy.example/rpc', 'https://rainstorm.city/api')).toBe(false);
        } finally {
            if (previous === null) localStorage.removeItem(service.storeKey);
            else localStorage.setItem(service.storeKey, previous);
            if (nodes === null) localStorage.removeItem('nanovault-rpc-local-nodes');
            else localStorage.setItem('nanovault-rpc-local-nodes', nodes);
        }
    }));

    it('keeps private or RPC-only local nodes out of automatic ranking', inject([AppSettingsService], (service: AppSettingsService) => {
        const privateId = service.saveLocalNode('Authenticated', 'https://private.example/rpc', 'wss://private.example/ws', 'Bearer private');
        const rpcOnlyId = service.saveLocalNode('RPC only', 'https://rpc-only.example/rpc', null, null);
        try {
            service.loadAppSettings();
            expect(service.serverOptions.find(node => node.value === privateId)?.allowFailover).toBe(false);
            expect(service.serverOptions.find(node => node.value === rpcOnlyId)?.allowFailover).toBe(false);
            service.setRankedEndpoints(['https://private.example/rpc', 'https://rpc-only.example/rpc']);
            expect(service.getRankedFallbackEndpoints('')).toEqual([]);
        }
        finally {
            service.removeLocalNode(privateId);
            service.removeLocalNode(rpcOnlyId);
        }
    }));
});
