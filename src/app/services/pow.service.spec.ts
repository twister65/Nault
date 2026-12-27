import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed, inject } from '@angular/core/testing';

import { environment } from '../../environments/environment';
import { PowService, workState } from './pow.service';
import { AppSettingsService } from './app-settings.service';
import { RpcNodeRankingService } from './rpc-node-ranking.service';
import { PoWApiKeyVaultService } from './pow-api-key-vault.service';

describe('PowService', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [PowService]
        });
    });

    it('should be created', inject([PowService], (service: PowService) => {
        expect(service).toBeTruthy();
    }));
    it('routes selected Twister32 proof of work to /pow rather than /proxy', inject([PowService, AppSettingsService], async (service: PowService, settings: AppSettingsService) => {
        settings.settings.powSource = 'server';
        settings.settings.serverName = 'twister32-rsnano';
        settings.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        const getHashServer = vi.spyOn(service, 'getHashServer').mockResolvedValue('0000000000000001');
        const hash = 'A'.repeat(64);

        const result = await service.getPow(hash, 1);
        expect(result.state).toBe(workState.success);
        expect(getHashServer).toHaveBeenCalledWith(hash, 1, 'https://twister32.changeip.net/pow', 30000);
    }));

    it('leaves public, random, and custom work routing unchanged', inject([PowService, AppSettingsService], async (service: PowService, settings: AppSettingsService) => {
        const getHashServer = vi.spyOn(service, 'getHashServer').mockResolvedValue('0000000000000001');
        settings.settings.powSource = 'server';
        for (const name of ['berrypay', 'random']) {
            settings.settings.serverName = name;
            const hash = (name === 'berrypay' ? 'B' : 'C').repeat(64);
            await service.getPow(hash, 1);
            expect(getHashServer).toHaveBeenCalledWith(hash, 1, '');
        }

        settings.settings.powSource = 'custom';
        settings.settings.serverName = 'twister32-rsnano';
        settings.settings.customWorkServer = 'https://twister32.changeip.net/pow';
        const hash = 'D'.repeat(64);
        await service.getPow(hash, 1);
        // A public custom URL now has bounded independent PoW fallback.
        expect(getHashServer).toHaveBeenCalledWith(hash, 1, 'https://twister32.changeip.net/pow', 30000);
    }));

    it('uses Twister32 rather than unreliable wallet RPC nodes for PoW', inject([PowService, AppSettingsService], async (service: PowService, app: AppSettingsService) => {
        app.settings.powSource = 'server';
        app.settings.serverName = 'random';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.serverAuth = null;
        const activate = vi.spyOn(app, 'activateFailover');
        vi.spyOn(app, 'getRankedFallbackEndpoints').mockReturnValue(['https://twister32.changeip.net/proxy']);
        const generate = vi.spyOn(service, 'getHashServer').mockImplementation(async (_hash, _multiplier, endpoint) => endpoint === 'https://twister32.changeip.net/pow' ? '0123456789ABCDEF' : null);

        const result = await service.getPow('F'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(args => args[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(vi.mocked(generate).mock.calls.map(args => args[3])).toEqual([30000]);
        expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
        expect(app.settings.serverName).toBe('random');
        expect(activate).not.toHaveBeenCalled();
    }));

    it('never forwards a private local RPC or its credentials to fallback work servers', inject([PowService, AppSettingsService], async (service: PowService, app: AppSettingsService) => {
        app.serverOptions.push({
            name: 'Private', value: 'local-private', api: 'https://private.example/rpc',
            ws: 'wss://private.example/ws', auth: 'secret', isLocal: true,
            shouldRandom: false, allowFailover: false
        });
        app.settings.serverName = 'local-private';
        app.settings.serverAPI = 'https://private.example/rpc';
        app.settings.serverAuth = 'secret';
        app.settings.powSource = 'server';
        const generate = vi.spyOn(service, 'getHashServer').mockResolvedValue(null);
        await expect(service.getPow('E'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        expect(generate).toHaveBeenCalledTimes(1);
        expect(generate).toHaveBeenCalledWith('E'.repeat(64), 1, '');
    }));

    it('does not automatically rotate an explicit custom PoW server', inject([PowService, AppSettingsService], async (service: PowService, app: AppSettingsService) => {
        app.settings.serverName = 'random';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.powSource = 'custom';
        app.settings.customWorkServer = 'https://private-work.example/pow';
        const generate = vi.spyOn(service, 'getHashServer').mockResolvedValue(null);
        await expect(service.getPow('D'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        expect(vi.mocked(generate).mock.calls.length).toBe(1);
        expect(vi.mocked(generate).mock.calls[0][2]).toBe('https://private-work.example/pow');
    }));

    it('fails over a public custom work endpoint to RsNano /pow without changing wallet RPC or saved PoW settings', inject([PowService, AppSettingsService, RpcNodeRankingService], async (service: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        app.settings.serverName = 'rainstorm';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.serverAuth = null;
        app.settings.powSource = 'custom';
        app.settings.customWorkServer = 'https://proxy.nanos.cc/proxy';
        ranking.ready = false;
        const generate = vi.spyOn(service, 'getHashServer').mockImplementation(async (_hash, _multiplier, endpoint) => endpoint === 'https://twister32.changeip.net/pow' ? '0123456789ABCDEF' : null);
        const activate = vi.spyOn(app, 'activateFailover').mockReturnValue(undefined as never);
        const result = await service.getPow('1'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(args => args[2])).toEqual([
            'https://proxy.nanos.cc/proxy', 'https://twister32.changeip.net/pow'
        ]);
        expect(vi.mocked(generate).mock.calls.map(args => args[3])).toEqual([30000, 30000]);
        expect(service.activeProvider$.value.name).toBe('Twister32 RsNano');
        expect(service.activeProvider$.value.status).toBe('available');
        expect(app.settings.serverName).toBe('rainstorm');
        expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
        expect(app.settings.powSource).toBe('custom');
        expect(app.settings.customWorkServer).toBe('https://proxy.nanos.cc/proxy');
        expect(activate).not.toHaveBeenCalled();
    }));

    it('does not fail over a custom work URL when RPC credentials are configured', inject([PowService, AppSettingsService], async (service: PowService, app: AppSettingsService) => {
        app.settings.serverName = 'local-private';
        app.settings.serverAPI = 'https://private.example/rpc';
        app.settings.serverAuth = 'secret';
        app.settings.powSource = 'custom';
        app.settings.customWorkServer = 'https://proxy.nanos.cc/proxy';
        const generate = vi.spyOn(service, 'getHashServer').mockResolvedValue(null);
        await expect(service.getPow('2'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        expect(generate).toHaveBeenCalledTimes(1);
        expect(generate).toHaveBeenCalledWith('2'.repeat(64), 1, 'https://proxy.nanos.cc/proxy');
    }));

    it('does not continue public custom PoW retries after a settings change', inject([PowService, AppSettingsService, RpcNodeRankingService], async (service: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        app.settings.serverName = 'rainstorm';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.serverAuth = null;
        app.settings.powSource = 'custom';
        app.settings.customWorkServer = 'https://proxy.nanos.cc/proxy';
        ranking.ready = false;
        const generate = vi.spyOn(service, 'getHashServer').mockImplementation(async () => {
            app.settings.customWorkServer = 'https://changed.example/pow';
            return null;
        });
        await expect(service.getPow('3'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        expect(vi.mocked(generate).mock.calls.length).toBe(1);
        expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
    }));

    it('bounds custom PoW retries to Twister32 when both servers fail', inject([PowService, AppSettingsService, RpcNodeRankingService], async (service: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        app.settings.serverName = 'rainstorm';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.serverAuth = null;
        app.settings.powSource = 'custom';
        app.settings.customWorkServer = 'https://proxy.nanos.cc/proxy';
        ranking.ready = false;
        vi.spyOn(service, 'hasWebGLSupport').mockReturnValue(false);
        const generate = vi.spyOn(service, 'getHashServer').mockResolvedValue(null);
        await expect(service.getPow('4'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        expect(vi.mocked(generate).mock.calls.map(args => args[2])).toEqual([
            'https://proxy.nanos.cc/proxy', 'https://twister32.changeip.net/pow'
        ]);
        expect(vi.mocked(generate).mock.calls.length).toBe(2);
        expect(vi.mocked(generate).mock.calls.map(args => args[3])).toEqual([30000, 30000]);
        expect(app.settings.serverName).toBe('rainstorm');
        expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
    }));

    it('uses bearer authentication exclusively on the Nano.to work endpoint', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        app.settings.serverAPI = 'https://rainstorm.city/api';
        const headersSpy = vi.spyOn(vault, 'getAuthorizedHeaders').mockReturnValue({
            Authorization: 'Bearer TEST-KEY-ONLY'
        });
        const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue({
            ok: true, json: async () => ({ work: '0123456789ABCDEF' })
        } as Response);
        vi.spyOn<any, any>((pow as any).util.nano, 'validateWork').mockReturnValue(true);
        const result = await pow.getHashServer('A'.repeat(64), 1, 'https://rpc.nano.to/', 15000);
        expect(result).toBe('0123456789ABCDEF');
        expect(headersSpy).toHaveBeenCalledWith('https://rpc.nano.to/');
        expect(vi.mocked(fetchSpy).mock.calls.length).toBe(1);
        const [url, options] = vi.mocked(fetchSpy).mock.lastCall!;
        expect(url).toBe('https://rpc.nano.to/');
        const opts = options as RequestInit;
        expect(opts.credentials).toBe('omit');
        expect(opts.redirect).toBe('error');
        expect((opts.headers as Record<string, string>).Authorization).toBe('Bearer TEST-KEY-ONLY');
        expect(JSON.parse(opts.body as string).action).toBe('work_generate');
        expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
    }));

    it('refuses credential-bearing provider URLs and never sends them to the network', inject([PowService], async (pow: PowService) => {
        const network = vi.spyOn<any, any>((pow as any).api, 'workGenerate').mockReturnValue(undefined);
        const fetchSpy = vi.spyOn(window, 'fetch').mockReturnValue(undefined as never);
        const work = await pow.getHashServer('C'.repeat(64), 1, 'https://rpc.nano.to/?api_key=DO-NOT-LOG', 15000);
        expect(work).toBeNull();
        expect(network).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
    }));


    it('waits for the paid startup decision before selecting PoW fallback', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        vault.beginStartupUnlockDecision();
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0000000000000001');
        const request = pow.getPow('D'.repeat(64), 1);
        await Promise.resolve();
        expect(generate).not.toHaveBeenCalled();
        expect(app.settings.powSource).toBe('server');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
        vault.resolveStartupUnlockDecision();
        expect((await request).state).toBe(workState.success);
        expect(generate).toHaveBeenCalled();
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
    }));

    it('does not block free Twister32 PoW while vault unlock is pending', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        app.settings.powSource = 'server';
        app.settings.serverName = 'twister32-rsnano';
        app.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        vault.beginStartupUnlockDecision();
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0000000000000001');
        expect((await pow.getPow('E'.repeat(64), 1)).state).toBe(workState.success);
        expect(generate).toHaveBeenCalled();
        vault.resolveStartupUnlockDecision();
    }));
    it('never sends anonymous work_generate to a locked paid provider', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        app.settings.serverAPI = 'https://rpc.nano.to/';
        const request = vi.spyOn<any, any>((pow as any).api, 'workGenerate').mockReturnValue(undefined);
        const fetchSpy = vi.spyOn(window, 'fetch').mockReturnValue(undefined as never);
        const result = await pow.getHashServer('E'.repeat(64), 1, 'https://rpc.nano.to/', 15000);
        expect(result).toBeNull();
        expect(request).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
    }));

    it('after Later uses free RsNano work without contacting locked Nano.to or changing wallet RPC', inject([PowService, AppSettingsService, RpcNodeRankingService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, ranking: RpcNodeRankingService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        // Simulate a previously encrypted vault, not an empty first launch.
        vi.spyOn(vault, 'hasVault', 'get').mockReturnValue(true);
        vault.beginStartupUnlockDecision();
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        ranking.ready = false;
        vi.spyOn(app, 'getRankedFallbackEndpoints').mockReturnValue([]);
        const switchRpc = vi.spyOn(app, 'activateFailover').mockReturnValue(undefined as never);
        const generate = vi.spyOn(pow, 'getHashServer').mockImplementation(async (_hash, _multiplier, endpoint) => endpoint === 'https://twister32.changeip.net/pow' ? '0123456789ABCDEF' : null);

        const request = pow.getPow('8'.repeat(64), 1);
        await Promise.resolve();
        expect(generate).not.toHaveBeenCalled(); // Startup unlock decision pending.
        vault.resolveStartupUnlockDecision(); // User selects "Later".
        const result = await request;
        expect(result.state).toBe(workState.success);
        expect(generate).toHaveBeenCalledTimes(1);
        expect(generate).toHaveBeenCalledWith('8'.repeat(64), 1, 'https://twister32.changeip.net/pow', 30000);
        expect(pow.activeProvider$.value.name).toBe('Twister32 RsNano');
        expect(pow.activeProvider$.value.status).toBe('available');
        expect(app.settings.serverName).toBe('nano-to');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
        expect(switchRpc).not.toHaveBeenCalled();
    }));

    it('ignores the ranked NanoOslo RPC and only uses Twister32 after Later', inject([PowService, AppSettingsService, RpcNodeRankingService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, ranking: RpcNodeRankingService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        ranking.ready = true;
        vi.spyOn(ranking, 'getExternalPoWTargets').mockReturnValue([
            { api: 'https://nanoslo.0x.no/proxy', workUrl: 'https://nanoslo.0x.no/proxy' }
        ]);
        // A node excluded from RPC sync ranking must still be eligible for work.
        vi.spyOn(app, 'getRankedFallbackEndpoints').mockReturnValue([]);
        const generate = vi.spyOn(pow, 'getHashServer').mockImplementation(async (_hash, _multiplier, endpoint) => endpoint === 'https://twister32.changeip.net/pow' ? '0123456789ABCDEF' : null);

        const result = await pow.getPow('9'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(args => args[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(vi.mocked(generate).mock.calls.map(args => args[3])).toEqual([30000]);
        expect(pow.activeProvider$.value.name).toBe('Twister32 RsNano');
        expect(pow.activeProvider$.value.status).toBe('available');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
    }));

    it('never tries unproven RPC nodes when Nano.to is locked and Twister32 fails', inject([PowService, AppSettingsService, RpcNodeRankingService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, ranking: RpcNodeRankingService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        ranking.ready = false;
        const switchRpc = vi.spyOn(app, 'activateFailover').mockReturnValue(undefined as never);
        vi.spyOn(pow, 'hasWebGLSupport').mockReturnValue(false);
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue(null);

        await expect(pow.getPow('A'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        const endpoints = vi.mocked(generate).mock.calls.map(args => args[2]);
        expect(endpoints).toEqual(['https://twister32.changeip.net/pow']);
        expect(endpoints).not.toContain('https://rpc.nano.to/');
        expect(vi.mocked(generate).mock.calls.map(args => args[3])).toEqual([30000]);
        expect(app.settings.serverName).toBe('nano-to');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
        expect(switchRpc).not.toHaveBeenCalled();
    }));

    it('switches to local WebGL only after Twister32 fails on Desktop/ChromeOS', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        vi.spyOn<any, any>(pow, 'isAndroidInstalledPwa').mockReturnValue(false);
        vi.spyOn(pow, 'hasWebGLSupport').mockReturnValue(true);
        const webGL = vi.spyOn(pow, 'getHashWebGL').mockResolvedValue('0123456789ABCDEF');
        vi.spyOn<any, any>((pow as any).util.nano, 'validateWork').mockReturnValue(true);
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue(null);
        const switchRpc = vi.spyOn(app, 'activateFailover').mockReturnValue(undefined as never);

        const result = await pow.getPow('7'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(call => call[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(webGL).toHaveBeenCalledTimes(1);
        expect(webGL).toHaveBeenCalledWith('7'.repeat(64), 1);
        expect(pow.activeProvider$.value).toEqual({
            source: 'server', name: 'WebGL', endpoint: '', status: 'available'
        });
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
        expect(app.settings.powSource).toBe('server');
        expect(switchRpc).not.toHaveBeenCalled();
    }));

    it('uses only remote PoW in Windows and signed macOS profiles, including old local selections', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        const original = environment.localPow;
        environment.localPow = false;
        try {
            vault.lock();
            app.settings.serverName = 'twister32-rsnano';
            app.settings.serverAPI = 'https://twister32.changeip.net/proxy';
            app.settings.serverAuth = null;
            const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
            const gpu = vi.spyOn(pow, 'getHashWebGL');
            const cpu = vi.spyOn(pow, 'getHashCPUWorker');
            for (const [source, hash] of [['clientCPU', 'A'], ['clientWebGL', 'B']] as const) {
                app.settings.powSource = source;
                await expect(pow.getPow(hash.repeat(64), 1)).resolves.toMatchObject({ state: workState.success });
                expect(app.settings.powSource).toBe('best');
            }
            expect(generate).toHaveBeenCalledWith('A'.repeat(64), 1, 'https://twister32.changeip.net/pow', 30000);
            app.settings.powSource = 'server';
            await expect(pow.getPow('1'.repeat(64), 1)).resolves.toMatchObject({ state: workState.success });
            expect(app.settings.powSource).toBe('server');
            app.settings.powSource = 'custom';
            app.settings.customWorkServer = 'https://private-work.example/pow';
            await expect(pow.getPow('2'.repeat(64), 1)).resolves.toMatchObject({ state: workState.success });
            expect(generate.mock.lastCall?.[2]).toBe('https://private-work.example/pow');
            expect(app.settings.powSource).toBe('custom');
            generate.mockResolvedValue(null);
            for (const [source, hash] of [['best', 'C'], ['server', 'D'], ['nanoTo', 'E'], ['custom', '3']] as const) {
                app.settings.powSource = source;
                await expect(pow.getPow(hash.repeat(64), 1)).rejects.toMatchObject({ state: workState.error });
            }
            expect(cpu).not.toHaveBeenCalled();
            expect(gpu).not.toHaveBeenCalled();
            expect(pow.hasWorkerSupport()).toBe(false);
            expect(pow.hasWebGLSupport()).toBe(false);
            await expect(pow.getHashCPUSync('F'.repeat(64))).rejects.toBe(workState.error);
            await expect(pow.getHashCPUWorker('F'.repeat(64), 1)).rejects.toBe(workState.error);
            await expect(pow.getHashWebGL('F'.repeat(64), 1)).rejects.toBe(workState.error);
        } finally {
            environment.localPow = original;
        }
    }));

    it('does not contact explicitly local work endpoints in the remote-only profile', inject([PowService], async (pow: PowService) => {
        const original = environment.localPow;
        environment.localPow = false;
        try {
            const api = vi.spyOn((pow as any).api, 'workGenerate');
            for (const endpoint of ['http://localhost:7076', 'http://127.0.0.1:7076', 'http://[::1]:7076']) {
                await expect(pow.getHashServer('A'.repeat(64), 1, endpoint)).resolves.toBeNull();
            }
            expect(api).not.toHaveBeenCalled();
        } finally {
            environment.localPow = original;
        }
    }));

    it('never uses WebGL or unreliable RPC PoW alternatives on Android PWA', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        vi.spyOn<any, any>(pow, 'isAndroidInstalledPwa').mockReturnValue(true);
        vi.spyOn(pow, 'hasWebGLSupport').mockReturnValue(true);
        const webGL = vi.spyOn(pow, 'getHashWebGL').mockReturnValue(undefined as never);
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue(null);

        await expect(pow.getPow('6'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        expect(vi.mocked(generate).mock.calls.map(call => call[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(webGL).not.toHaveBeenCalled();
        expect(app.settings.serverName).toBe('nano-to');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
    }));

    it('prefers explicitly unlocked Nano.to over Twister32 on Android PWA', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.clearVault(); // A previous Karma spec must not leave a locked test vault.
        await vault.saveKey('nano-to', 'NANO-TEST-PAID-KEY-123456', 'valid session phrase');
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        vi.spyOn<any, any>(pow, 'isAndroidInstalledPwa').mockReturnValue(true);
        const generate = vi.spyOn(pow, 'getHashServer').mockImplementation(async (_hash, _multi, url) => url === 'https://rpc.nano.to/' ? '0123456789ABCDEF' : null);
        const result = await pow.getPow('5'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(call => call[2]))
            .toEqual(['https://rpc.nano.to/']);
        expect(pow.activeProvider$.value.name).toBe('Nano.to');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
        vault.clearVault();
    }));

    it('never selects a locked paid provider for PoW fallback or marks it unavailable', inject([PowService, AppSettingsService, RpcNodeRankingService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, ranking: RpcNodeRankingService, vault: PoWApiKeyVaultService) => {
        vault.lock();
        app.settings.powSource = 'server';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        vi.spyOn(pow, 'hasWebGLSupport').mockReturnValue(false);
        const marked = vi.spyOn(ranking, 'recordPoWResult').mockReturnValue(undefined);
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue(null);
        await expect(pow.getPow('F'.repeat(64), 1)).rejects.toEqual(expect.objectContaining({ state: workState.error }));
        // If no anonymous PoW works, the disabled provider is not evidence of
        // a failed Nano.to RPC endpoint. Other public PoW attempts may fail.
        expect(vi.mocked(marked).mock.calls.every(args => args[0] !== 'https://rpc.nano.to/')).toBe(true);
        expect(generate).toHaveBeenCalled();
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
    }));

    it('does not attach Nano.to API keys to an unrelated external PoW endpoint', inject([PowService, PoWApiKeyVaultService], async (pow: PowService, vault: PoWApiKeyVaultService) => {
        vault.clearVault();
        await vault.saveKey('nano-to', 'NANO-ONLY-TEST-KEY-123456', 'valid vault phrase');
        expect(vault.getAuthorizedHeaders('https://rainstorm.city/api')).toBeNull();
        const fetchSpy = vi.spyOn(window, 'fetch').mockReturnValue(undefined as never);
        const ordinary = vi.spyOn<any, any>((pow as any).api, 'workGenerate').mockResolvedValue({ work: '0123456789ABCDEF' });
        vi.spyOn<any, any>((pow as any).util.nano, 'validateWork').mockReturnValue(true);
        const result = await pow.getHashServer('B'.repeat(64), 1, 'https://rainstorm.city/api', 15000);
        expect(result).toBe('0123456789ABCDEF');
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(ordinary).toHaveBeenCalled();
        vault.clearVault();
    }));
    it('uses only Twister32 for automatic external PoW on installed Android PWA', inject([PowService, AppSettingsService, RpcNodeRankingService], async (service: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        vi.spyOn(service as any, 'isAndroidInstalledPwa').mockReturnValue(true);
        vi.spyOn(ranking, 'refresh').mockResolvedValue(undefined);
        // The asynchronous provider discovery has completed before this work.
        ranking.ready = true;
        vi.spyOn(ranking, 'getExternalPoWTargets').mockReturnValue([
            { api: 'https://nanoslo.0x.no/proxy', workUrl: 'https://nanoslo.0x.no/proxy' },
            { api: 'https://twister32.changeip.net/proxy', workUrl: 'https://twister32.changeip.net/pow' }
        ]);
        app.settings.powSource = 'server';
        app.settings.serverName = 'random';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.serverAuth = null;
        const generate = vi.spyOn(service, 'getHashServer').mockImplementation(async (_hash, _multiplier, workUrl) => workUrl === 'https://twister32.changeip.net/pow' ? '0123456789ABCDEF' : null);
        const selectedBefore = { ...app.settings };
        const result = await service.getPow('B'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(args => args[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(vi.mocked(generate).mock.calls.map(args => args[3])).toEqual([30000]);
        expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
        expect(app.settings.serverName).toBe(selectedBefore.serverName);
    }));

    it('uses the configured RsNano /pow immediately while Android provider discovery is pending', inject([PowService, AppSettingsService, RpcNodeRankingService], async (service: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        vi.spyOn(service as any, 'isAndroidInstalledPwa').mockReturnValue(true);
        // Simulate the first work request after a wallet was imported into an
        // otherwise empty PWA session: the ranking has not completed yet.
        vi.spyOn(ranking, 'refresh').mockReturnValue(new Promise<void>(() => { }));
        ranking.ready = false;
        app.settings.powSource = 'server';
        app.settings.serverName = 'twister32-rsnano';
        app.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        app.settings.serverAuth = null;
        const generate = vi.spyOn(service, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
        const work = await service.getPow('9'.repeat(64), 1);
        expect(work.state).toBe(workState.success);
        expect(generate).toHaveBeenCalledWith('9'.repeat(64), 1, 'https://twister32.changeip.net/pow', 30000);
        expect(app.settings.serverAPI).toBe('https://twister32.changeip.net/proxy');
    }));

    it('does not preselect external PoW in non-Android or non-installed browsers', inject([PowService, RpcNodeRankingService], async (service: PowService, ranking: RpcNodeRankingService) => {
        vi.spyOn(service as any, 'isAndroidInstalledPwa').mockReturnValue(false);
        const refresh = vi.spyOn(ranking, 'refresh').mockResolvedValue(undefined);
        await service.initializeAndroidPwaExternalPoW();
        expect(refresh).not.toHaveBeenCalled();
    }));

    it('preserves an explicit custom work server even on Android PWA', inject([PowService, AppSettingsService, RpcNodeRankingService], async (service: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        vi.spyOn(service as any, 'isAndroidInstalledPwa').mockReturnValue(true);
        const refresh = vi.spyOn(ranking, 'refresh').mockResolvedValue(undefined);
        const generate = vi.spyOn(service, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
        app.settings.powSource = 'custom';
        app.settings.customWorkServer = 'https://private-work.example/pow';
        const work = await service.getPow('C'.repeat(64), 1);
        expect(work.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.lastCall![2]).toBe('https://private-work.example/pow');
        expect(refresh).not.toHaveBeenCalled();
    }));

});


describe('PoW provider display and first-launch defaults', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [PowService]
        });
    });

    it('shows Twister32 RsNano /pow without starting an automatic scan', inject([PowService, AppSettingsService, RpcNodeRankingService], (pow: PowService, app: AppSettingsService, ranking: RpcNodeRankingService) => {
        app.settings.serverName = 'twister32-rsnano';
        app.settings.serverAPI = 'https://twister32.changeip.net/proxy';
        app.settings.powSource = 'server';
        const scan = vi.spyOn(ranking, 'refresh').mockReturnValue(undefined as never);
        pow.syncProviderFromSettings(true);
        expect(pow.activeProvider$.value).toEqual({
            source: 'server', name: 'Twister32 RsNano',
            endpoint: 'https://twister32.changeip.net/pow', status: 'unverified'
        });
        expect(scan).not.toHaveBeenCalled();
    }));

    it('updates the displayed source after work fallback without changing the wallet RPC', inject([PowService, AppSettingsService], async (pow: PowService, app: AppSettingsService) => {
        app.settings.powSource = 'best';
        app.settings.serverName = 'random';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        app.settings.serverAuth = null;
        vi.spyOn(app, 'getRankedFallbackEndpoints').mockReturnValue(['https://twister32.changeip.net/proxy']);
        vi.spyOn(pow, 'getHashServer').mockImplementation(async (_hash, _multiplier, url) => url === 'https://twister32.changeip.net/pow' ? '0123456789ABCDEF' : null);
        const observed: string[] = [];
        const sub = pow.activeProvider$.subscribe(provider => observed.push(provider.name + ':' + provider.status));
        try {
            expect((await pow.getPow('1'.repeat(64), 1)).state).toBe(workState.success);
            expect(observed).not.toContain('Rainstorm City:unavailable');
            expect(observed).toContain('Twister32 RsNano:available');
            expect(pow.activeProvider$.value.name).toBe('Twister32 RsNano');
            expect(pow.activeProvider$.value.status).toBe('available');
            expect(app.settings.serverName).toBe('random');
            expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
        }
        finally {
            sub.unsubscribe();
        }
    }));

    it('best mode rejects Nano.to without an unlocked active key even when wallet RPC is Nano.to', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.clearVault();
        app.settings.powSource = 'best';
        app.settings.serverName = 'nano-to';
        app.settings.serverAPI = 'https://rpc.nano.to/';
        app.settings.serverAuth = null;
        pow.syncProviderFromSettings(true);
        expect(pow.activeProvider$.value).toEqual({
            source: 'best', name: 'Twister32 RsNano',
            endpoint: 'https://twister32.changeip.net/pow', status: 'unverified'
        });
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
        const result = await pow.getPow('2'.repeat(64), 1);
        expect(result.state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(args => args[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(pow.activeProvider$.value.name).toBe('Twister32 RsNano');
        expect(pow.activeProvider$.value.status).toBe('available');
        expect(app.settings.serverName).toBe('nano-to');
        expect(app.settings.serverAPI).toBe('https://rpc.nano.to/');
    }));

    it('routes explicitly selected Nano.to PoW independently of public or private wallet RPC', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.clearVault();
        try {
            await vault.saveKey('nano-to', 'NANO-INDEPENDENT-KEY-12345', 'strong vault passphrase');
            app.settings.powSource = 'nanoTo';
            const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
            for (const [serverName, serverAPI, serverAuth] of [
                ['rainstorm', 'https://rainstorm.city/api', null],
                ['local-private', 'https://private.example/rpc', 'private-auth']
            ] as const) {
                app.settings.serverName = serverName;
                app.settings.serverAPI = serverAPI;
                app.settings.serverAuth = serverAuth;
                expect((await pow.getPow('A'.repeat(64), 1)).state).toBe(workState.success);
                expect(app.settings.serverAPI).toBe(serverAPI);
            }
            expect(vi.mocked(generate).mock.calls.map(args => args[2]))
                .toEqual(['https://rpc.nano.to/', 'https://rpc.nano.to/']);
        }
        finally {
            vault.clearVault();
        }
    }));

    it('uses independent free best PoW even when the selected RPC is private', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.clearVault();
        app.settings.powSource = 'best';
        app.settings.serverName = 'local-private';
        app.settings.serverAPI = 'https://private.example/rpc';
        app.settings.serverAuth = 'private-auth';
        const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
        expect((await pow.getPow('B'.repeat(64), 1)).state).toBe(workState.success);
        expect(vi.mocked(generate).mock.calls.map(args => args[2]))
            .toEqual(['https://twister32.changeip.net/pow']);
        expect(app.settings.serverAPI).toBe('https://private.example/rpc');
    }));

    it('best PoW waits for the startup unlock decision without anonymous paid requests', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.clearVault();
        try {
            await vault.saveKey('nano-to', 'NANO-STARTUP-KEY-12345', 'strong vault passphrase');
            vault.lock();
            vault.beginStartupUnlockDecision();
            app.settings.powSource = 'best';
            app.settings.serverAPI = 'https://rainstorm.city/api';
            const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
            const request = pow.getPow('C'.repeat(64), 1);
            await Promise.resolve();
            expect(generate).not.toHaveBeenCalled();
            vault.resolveStartupUnlockDecision();
            expect((await request).state).toBe(workState.success);
            expect(vi.mocked(generate).mock.calls.map(args => args[2]))
                .toEqual(['https://twister32.changeip.net/pow']);
        }
        finally {
            vault.clearVault();
        }
    }));

    it('best mode uses Nano.to only while its active key is unlocked, then reverts to Twister32', inject([PowService, AppSettingsService, PoWApiKeyVaultService], async (pow: PowService, app: AppSettingsService, vault: PoWApiKeyVaultService) => {
        vault.clearVault();
        try {
            await vault.saveKey('nano-to', 'NANO-BEST-API-KEY-123456789', 'strong vault passphrase');
            app.settings.powSource = 'best';
            app.settings.serverName = 'rainstorm';
            app.settings.serverAPI = 'https://rainstorm.city/api';
            app.settings.serverAuth = null;
            pow.syncProviderFromSettings(true);
            expect(pow.activeProvider$.value.name).toBe('Nano.to');
            expect(pow.activeProvider$.value.status).toBe('unverified');

            const generate = vi.spyOn(pow, 'getHashServer').mockResolvedValue('0123456789ABCDEF');
            expect((await pow.getPow('3'.repeat(64), 1)).state).toBe(workState.success);
            expect(vi.mocked(generate).mock.calls.map(args => args[2]))
                .toEqual(['https://rpc.nano.to/']);

            vault.lock();
            pow.syncProviderFromSettings(true);
            expect(pow.activeProvider$.value.name).toBe('Twister32 RsNano');
            expect(pow.activeProvider$.value.status).toBe('unverified');

            expect((await pow.getPow('4'.repeat(64), 1)).state).toBe(workState.success);
            expect(vi.mocked(generate).mock.calls.map(args => args[2]))
                .toEqual(['https://rpc.nano.to/', 'https://twister32.changeip.net/pow']);
            expect(app.settings.serverAPI).toBe('https://rainstorm.city/api');
        }
        finally {
            vault.clearVault();
        }
    }));

    it('retains successful PoW fallback status when reopening settings', inject([PowService, AppSettingsService], (pow: PowService, app: AppSettingsService) => {
        app.settings.powSource = 'best';
        app.settings.serverAPI = 'https://rainstorm.city/api';
        pow.syncProviderFromSettings(true);
        const state = pow.activeProvider$.value;
        expect(state.name).toBe('Twister32 RsNano');
        expect(state.endpoint).toBe('https://twister32.changeip.net/pow');
        expect(state.status).toBe('unverified');
        pow.syncProviderFromSettings();
        expect(pow.activeProvider$.value).toEqual(state);
    }));
});
