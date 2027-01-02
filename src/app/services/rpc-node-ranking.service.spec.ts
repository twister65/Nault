import { expect, vi } from "vitest";
import { NEVER, of, throwError } from 'rxjs';
import { buildDiagnosticReport, clearDiagnostics } from './diagnostic-report';
import { RpcNodeRankingService } from './rpc-node-ranking.service';
import { RpcServerOption } from './app-settings.service';

describe('RpcNodeRankingService', () => {
    function setup(counts: Record<string, string | {
        count: string;
        cemented?: string;
    } | null>, noWork: string[] = []) {
        const servers: RpcServerOption[] = Object.keys(counts).map(value => ({
            name: value, value, api: 'https://' + value + '.example/rpc',
            ws: value === 'rpc-only' ? null : 'wss://' + value + '.example/ws',
            auth: null, allowFailover: true, shouldRandom: false
        }));
        const settings = {
            serverOptions: [...servers,
                { name: 'Private', value: 'local-secret', api: 'https://private.example/rpc',
                    ws: null, auth: 'secret', allowFailover: false, shouldRandom: false, isLocal: true }],
            setRankedEndpoints: vi.fn().mockName('setRankedEndpoints'),
            getRankedFallbackEndpoints: vi.fn().mockName('getRankedFallbackEndpoints')
        };
        const transport = {
            post: vi.fn().mockName('post').mockImplementation((endpoint: string, payload: any) => {
                const name = endpoint.match(/^https:\/\/([^.]*)/)?.[1];
                if (payload.action === 'work_generate') {
                    return noWork.includes(name || '') ? throwError({ status: 403 })
                        : of({ work: '0000000000000000' });
                }
                const count = name ? counts[name] : null;
                return count === null ? throwError({ status: 503 })
                    : of(typeof count === 'string' ? { count } : count);
            })
        };
        const ranking = new RpcNodeRankingService(transport as any, settings as any);
        return { ranking, settings, transport };
    }

    it('compares peers and excludes lagging or unavailable nodes from ranked candidates', async () => {
        const { ranking, settings, transport } = setup({
            alpha: '200000000', beta: '200000001', gamma: '200000000',
            stale: '199900000', offline: null
        });
        await ranking.refresh();
        expect(ranking.ready).toBe(true);
        expect(ranking.measurements.find(node => node.value === 'stale')?.health).toBe('lagging');
        expect(ranking.measurements.find(node => node.value === 'offline')?.health).toBe('unavailable');
        const rank = vi.mocked(settings.setRankedEndpoints).mock.lastCall![0] as string[];
        expect(rank.length).toBe(3);
        expect(rank).not.toContain('https://stale.example/rpc');
        expect(rank).not.toContain('https://offline.example/rpc');
        expect(vi.mocked(transport.post).mock.calls.some(args => args[0] === 'https://private.example/rpc')).toBe(false);
        expect(vi.mocked(transport.post).mock.calls.every(args => ['block_count', 'work_generate'].includes(args[1].action))).toBe(true);
        expect(vi.mocked(transport.post).mock.calls.filter(args => args[1].action === 'work_generate')
            .every(args => args[1].hash === 'A'.repeat(64) &&
            args[1].difficulty === '0000000000000000' && !args[2]?.headers)).toBe(true);
    });

    it('keeps SomeNano synchronized when its unconfirmed count differs but cemented matches peers', async () => {
        const { ranking, settings } = setup({
            somenano: { count: '226014800', cemented: '226014479' },
            rainstorm: { count: '226014474', cemented: '226014474' },
            nanoslo: { count: '226014477', cemented: '226014476' },
        });
        await ranking.refresh();
        expect(ranking.measurements.find(node => node.value === 'somenano')?.health).toBe('synchronized');
        expect(ranking.measurements.find(node => node.value === 'rainstorm')?.health).toBe('synchronized');
        expect(ranking.measurements.find(node => node.value === 'nanoslo')?.health).toBe('synchronized');
        const candidates = vi.mocked(settings.setRankedEndpoints).mock.lastCall![0] as string[];
        expect(candidates).toContain('https://somenano.example/rpc');
    });

    it('does not compare a count-only gateway against cemented counts from other peers', async () => {
        const { ranking } = setup({
            a: { count: '226015000', cemented: '226014480' },
            b: { count: '226014481', cemented: '226014481' },
            countonly: { count: '226014000' }
        });
        await ranking.refresh();
        expect(ranking.measurements.find(node => node.value === 'countonly')?.health).toBe('unverified');
    });

    it('marks a strongly higher outlier unverified rather than falsely lagging', async () => {
        const { ranking, settings } = setup({
            a: { count: '220000000', cemented: '220000000' },
            b: { count: '220000001', cemented: '220000001' },
            outlier: { count: '221000000', cemented: '221000000' }
        });
        await ranking.refresh();
        expect(ranking.measurements.find(node => node.value === 'outlier')?.health).toBe('unverified');
        const candidates = vi.mocked(settings.setRankedEndpoints).mock.lastCall![0] as string[];
        expect(candidates[candidates.length - 1]).toBe('https://outlier.example/rpc');
    });

    it('does not claim synchronization without sufficient peers', async () => {
        const { ranking, settings } = setup({ only: '12345', unavailable: null });
        await ranking.refresh();
        expect(ranking.measurements.find(node => node.value === 'only')?.health).toBe('unverified');
        expect(settings.setRankedEndpoints).toHaveBeenCalledTimes(1);
        expect(settings.setRankedEndpoints).toHaveBeenCalledWith(['https://only.example/rpc']);
    });

    it('shows a locally saved WSS node in The best results without probing a duplicate URL twice', async () => {
        const { ranking, settings, transport } = setup({
            rainstorm: '226014480', 'nano-to': '226014480'
        });
        settings.serverOptions.push({
            name: 'Nano.to (local)', value: 'local-nano-to', isLocal: true,
            api: 'https://nano-to.example/rpc', ws: 'wss://nano-to.example/ws',
            auth: null, allowFailover: true, shouldRandom: false
        });
        await ranking.refresh();
        expect(vi.mocked(transport.post).mock.calls.length).toBe(4);
        expect(ranking.measurements.find(node => node.value === 'local-nano-to')).toEqual(expect.objectContaining({
            name: 'Nano.to (local)', isLocal: true, health: 'synchronized'
        }));
        expect(ranking.measurements.length).toBe(3);
        const candidates = vi.mocked(settings.setRankedEndpoints).mock.lastCall![0] as string[];
        expect(candidates.length).toBe(2);
        expect(candidates).toContain('https://nano-to.example/rpc');
    });

    it('includes a distinct locally saved WSS endpoint in rankings', async () => {
        const { ranking, settings, transport } = setup({ rainstorm: '100', nanoslo: '100', localnode: '100' });
        settings.serverOptions = settings.serverOptions.filter(node => node.value !== 'localnode');
        settings.serverOptions.push({
            name: 'My Nano node', value: 'localnode', isLocal: true,
            api: 'https://localnode.example/rpc', ws: 'wss://localnode.example/ws',
            auth: null, allowFailover: true, shouldRandom: false
        });
        await ranking.refresh();
        expect(vi.mocked(transport.post).mock.calls.length).toBe(6);
        expect(ranking.measurements.find(node => node.value === 'localnode')?.health).toBe('synchronized');
        expect(vi.mocked(settings.setRankedEndpoints).mock.lastCall![0]).toContain('https://localnode.example/rpc');
    });

    it('ranks a working PoW endpoint before a faster RPC that refuses work_generate', async () => {
        const { ranking, settings } = setup({
            rainstorm: { count: '200000000', cemented: '200000000' },
            nanoslo: { count: '200000000', cemented: '200000000' }
        }, ['rainstorm']);
        await ranking.refresh();
        expect(ranking.measurements.find(node => node.value === 'rainstorm')?.health).toBe('synchronized');
        expect(ranking.measurements.find(node => node.value === 'rainstorm')?.powHealth).toBe('unavailable');
        expect(ranking.measurements.find(node => node.value === 'nanoslo')?.powHealth).toBe('available');
        const ordered = vi.mocked(settings.setRankedEndpoints).mock.lastCall![0] as string[];
        expect(ordered).toEqual(['https://nanoslo.example/rpc', 'https://rainstorm.example/rpc']);
    });

    it('records only the actual PoW probe timeout, without exposing request data', async () => {
        vi.useFakeTimers();
        clearDiagnostics();
        const { ranking, transport } = setup({ alpha: '200', beta: '200' });
        try {
            const original = transport.post.getMockImplementation()!;
            transport.post.mockImplementation((endpoint: string, payload: any) => {
                if (endpoint === 'https://alpha.example/rpc' && payload.action === 'work_generate') return NEVER;
                return original(endpoint, payload);
            });
            const pending = ranking.refresh();
            await vi.advanceTimersByTimeAsync(5000);
            await pending;
            expect(ranking.measurements.find(node => node.value === 'alpha')?.powHealth).toBe('unverified');
            const report = buildDiagnosticReport({ desktop: false, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
            expect(report.events.map(event => event.code)).toEqual(['pow-probe-timeout']);
            expect(report.events[0].httpStatus).toBeUndefined();
            expect(JSON.stringify(report)).not.toContain('alpha.example');
        } finally {
            clearDiagnostics();
            vi.useRealTimers();
        }
    });

    it('caches tiny synthetic work_generate checks across successive network scans', async () => {
        const { ranking, transport } = setup({ alpha: '200', beta: '201' });
        await ranking.refresh();
        await ranking.refresh();
        expect(vi.mocked(transport.post).mock.calls.filter(args => args[1].action === 'work_generate').length).toBe(2);
        expect(vi.mocked(transport.post).mock.calls.filter(args => args[1].action === 'block_count').length).toBe(4);
    });

    it('never sends anonymous synthetic PoW probes to the paid Nano.to endpoint', async () => {
        const { ranking, settings, transport } = setup({ alpha: '200', beta: '200' });
        settings.serverOptions.push({
            name: 'Nano.to', value: 'nano-to', api: 'https://rpc.nano.to/',
            ws: 'wss://ws.nano.to/', auth: null, shouldRandom: false, allowFailover: true
        });
        await ranking.refresh();
        const requests = vi.mocked(transport.post).mock.calls;
        expect(requests.some(args => args[0] === 'https://rpc.nano.to/' &&
            args[1]?.action === 'work_generate')).toBe(false);
        expect(ranking.measurements.find(node => node.value === 'nano-to')?.powHealth)
            .toBe('unverified');
    });

    it('checks Bitrequest RPC health without adding it to automatic PoW discovery', async () => {
        const { ranking, settings, transport } = setup({ alpha: '200', beta: '200' });
        settings.serverOptions.push({
            name: 'Bitrequest', value: 'bitrequest', api: 'https://www.bitrequest.app:57918/',
            ws: 'wss://bitrequest.app:57928/', auth: null, shouldRandom: false, allowFailover: true
        });
        await ranking.refresh();
        const requests = vi.mocked(transport.post).mock.calls.filter(args => args[0] === 'https://www.bitrequest.app:57918/');
        expect(requests.map(args => args[1].action)).toEqual(['block_count']);
        expect(ranking.measurements.find(node => node.value === 'bitrequest')?.powHealth).toBe('unverified');
        expect(ranking.getExternalPoWTargets().map(node => node.api)).not.toContain('https://www.bitrequest.app:57918/');
    });

    it('checks the dedicated /pow URL without sending wallet data or authorization', async () => {
        const { ranking, settings, transport } = setup({ alpha: '200', beta: '200' });
        settings.serverOptions[0].work = 'https://alpha.example/pow';
        await ranking.refresh();
        expect(vi.mocked(transport.post).mock.calls.some(args => args[0] === 'https://alpha.example/pow' &&
            args[1].action === 'work_generate' && args[2]?.headers === undefined)).toBe(true);
    });

    it('never probes or ranks a public node that has no WebSocket', async () => {
        const { ranking, settings, transport } = setup({
            alpha: '200000000', beta: '200000000', 'rpc-only': '200000000'
        });
        await ranking.refresh();
        expect(vi.mocked(transport.post).mock.calls.some(args => args[0] === 'https://rpc-only.example/rpc')).toBe(false);
        expect(vi.mocked(settings.setRankedEndpoints).mock.lastCall![0]).not.toContain('https://rpc-only.example/rpc');
        expect(ranking.measurements.some(node => node.value === 'rpc-only')).toBe(false);
    });

    it('tests external PoW even when the same node refuses block_count', async () => {
        const { ranking, settings, transport } = setup({ nanoslo: null, rainstorm: '200' });
        await ranking.refresh();
        const nanoslo = ranking.measurements.find(node => node.value === 'nanoslo');
        expect(nanoslo?.health).toBe('unavailable');
        expect(nanoslo?.powHealth).toBe('available');
        expect(vi.mocked(transport.post).mock.calls.some(args => args[0] ===
            'https://nanoslo.example/rpc' && args[1].action === 'work_generate')).toBe(true);
        expect(vi.mocked(settings.setRankedEndpoints).mock.lastCall![0]).not.toContain('https://nanoslo.example/rpc');
        expect(ranking.getExternalPoWTargets().map(node => node.api)).toContain('https://nanoslo.example/rpc');
    });

    it('selects only public external PoW providers, never private or locally saved nodes', async () => {
        const { ranking, settings } = setup({ rainstorm: '200', nanoslo: '200', rejected: '200' }, ['rejected']);
        settings.serverOptions.push({
            name: 'Local PoW', value: 'local-pow', api: 'https://local.example/rpc',
            ws: 'wss://local.example/ws', auth: null, isLocal: true,
            allowFailover: true, shouldRandom: false
        });
        await ranking.refresh();
        const providers = ranking.getExternalPoWTargets().map(node => node.api);
        expect(providers).toContain('https://rainstorm.example/rpc');
        expect(providers).toContain('https://nanoslo.example/rpc');
        expect(providers).not.toContain('https://rejected.example/rpc');
        expect(providers).not.toContain('https://local.example/rpc');
        expect(providers).not.toContain('https://private.example/rpc');
    });

    it('returns no candidates when every public node is unreachable', async () => {
        const { ranking, settings } = setup({ alpha: null, beta: null });
        await ranking.refresh();
        expect(ranking.ready).toBe(true);
        expect(settings.setRankedEndpoints).toHaveBeenCalledTimes(1);
        expect(settings.setRankedEndpoints).toHaveBeenCalledWith([]);
    });
});
