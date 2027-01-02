import { expect, vi } from "vitest";
import { RpcTransportService } from './rpc-transport.service';
import { buildDiagnosticReport, clearDiagnostics } from './diagnostic-report';
import { HttpHeaders } from '@angular/common/http';
import { ApiService } from './api.service';
import { AppSettingsService } from './app-settings.service';

describe('RPC network boundary', () => {
    it('distinguishes observed RPC/PoW HTTP failures, network rejection and restored responses', async () => {
        clearDiagnostics();
        const spy = vi.spyOn(window, 'fetch');
        const transport = new RpcTransportService();
        try {
            spy.mockResolvedValueOnce(new Response('gateway', { status: 504 }));
            await expect(transport.post('https://example.org/rpc', { action: 'version' }, {}).toPromise()).rejects.toBeDefined();
            spy.mockRejectedValueOnce(new TypeError('CORS or network'));
            await expect(transport.post('https://example.org/pow', { action: 'work_generate' }, {}).toPromise()).rejects.toBeDefined();
            spy.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'secret' }), { status: 500 }));
            await expect(transport.post('https://example.org/pow', { action: 'work_generate' }, {}).toPromise()).rejects.toBeDefined();
            spy.mockResolvedValueOnce(new Response(JSON.stringify({ version: '1' })));
            await transport.post('https://example.org/rpc', { action: 'version' }, {}).toPromise();
            const events = buildDiagnosticReport({ desktop: false, nault: null, angular: null, electron: null, commit: null, userAgent: '' }).events;
            expect(events.map(({ code, httpStatus }) => ({ code, httpStatus }))).toEqual([
                { code: 'rpc-http-failed', httpStatus: 504 },
                { code: 'pow-network-failed', httpStatus: undefined },
                { code: 'pow-http-failed', httpStatus: 500 },
                { code: 'rpc-response-restored', httpStatus: undefined }
            ]);
        } finally {
            spy.mockRestore();
            clearDiagnostics();
        }
    });

    it('forbids redirects and ambient credentials and aborts on unsubscribe', () => {
        const fetchSpy = vi.spyOn(window, 'fetch').mockReturnValue(new Promise(() => { }));
        const subscription = new RpcTransportService().post('https://example.org/rpc', { action: 'version' }, {
            headers: new HttpHeaders().set('Authorization', 'test-only')
        }).subscribe();
        const options = vi.mocked(fetchSpy).mock.lastCall![1];
        // The spy must capture explicit Fetch options; keep security assertions strict.
        if (!options)
            throw new Error('RPC fetch must receive RequestInit options');
        expect(options.redirect).toBe('error');
        expect(options.credentials).toBe('omit');
        expect(options.referrerPolicy).toBe('no-referrer');
        expect((options.headers as Headers).get('Authorization')).toBe('test-only');
        subscription.unsubscribe();
        const signal = options.signal;
        if (!(signal instanceof AbortSignal))
            throw new Error('RPC fetch must use an AbortSignal');
        expect(signal.aborted).toBe(true);
    });


    it('normalizes DNS fetch rejections as retryable status 0 without an HTTP response', async () => {
        vi.spyOn(window, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
        await expect(new RpcTransportService()
            .post('https://node.spynano.org/proxy', { action: 'accounts_balances' }, {})
            .toPromise()).rejects.toEqual(expect.objectContaining({ status: 0 }));
    });

    it('normalizes non-TypeError connection failures as status 0', async () => {
        const dnsError = new Error('net::ERR_NAME_NOT_RESOLVED');
        vi.spyOn(window, 'fetch').mockRejectedValue(dnsError);
        try {
            await new RpcTransportService().post('https://node.spynano.org/proxy', {}, {}).toPromise();
            expect.fail('DNS failure must reject');
        }
        catch (error) {
            expect(error).toEqual(expect.objectContaining({ status: 0, cause: dnsError }));
        }
    });

    for (const ranked of [false, true]) {
        for (const healthProbe of [false, true]) {
            it('restricts Twister32 recovery to the ordered three-node group (ranked=' + ranked + ', health=' + healthProbe + ')', async () => {
                const settings = new AppSettingsService({} as any);
                const stored = localStorage.getItem(settings.storeKey);
                const primary = 'https://twister32.changeip.net/proxy';
                const backup = 'https://rpc.nano.to/';
                const third = 'https://www.bitrequest.app:57918/';
                settings.settings.serverName = 'twister32-rsnano';
                settings.loadServerSettings();
                if (ranked) settings.setRankedEndpoints(['https://rainstorm.city/api', third, backup, primary]);
                const targets: string[] = [];
                const spy = vi.spyOn(window, 'fetch').mockImplementation(input => {
                    const target = String(input);
                    targets.push(target);
                    if (target === primary) return Promise.reject(new TypeError('Failed to fetch'));
                    if (target === backup) return Promise.resolve(new Response(JSON.stringify(
                        healthProbe ? { count: '225964139' } : { balances: {} })));
                    return Promise.reject(new Error('Unexpected RPC endpoint'));
                });
                const node = {
                    node: { status: true }, setOnline: vi.fn(), setOffline: vi.fn(), setLoading: vi.fn()
                };
                const api = new ApiService(new RpcTransportService(), node as any, settings);
                try {
                    if (healthProbe) await api.checkNodeAvailability(true);
                    else await api.accountsBalances([]);
                    expect(targets).toEqual([primary, backup]);
                    expect(settings.settings.serverName).toBe('nano-to');
                    expect(settings.settings.serverWS).toBe('wss://ws.nano.to/');
                    // A later failure of Nano.to and Twister32 may reach Bitrequest,
                    // but must never contact another public or custom node.
                    targets.length = 0;
                    spy.mockImplementation(input => {
                        const target = String(input);
                        targets.push(target);
                        if (target === third) return Promise.resolve(new Response(JSON.stringify(
                            healthProbe ? { count: '225964139' } : { balances: {} })));
                        return Promise.reject(new TypeError('Failed to fetch'));
                    });
                    if (healthProbe) await api.checkNodeAvailability(true);
                    else await api.accountsBalances([]);
                    expect(targets).toEqual([backup, primary, third]);
                    expect(settings.settings.serverName).toBe('bitrequest');
                    expect(settings.settings.serverWS).toBe('wss://bitrequest.app:57928/');

                    // Even if all three are unavailable, the closed group never expands.
                    targets.length = 0;
                    spy.mockImplementation(input => {
                        targets.push(String(input));
                        return Promise.reject(new TypeError('Failed to fetch'));
                    });
                    await expect(healthProbe ? api.checkNodeAvailability(true) :
                        api.accountsBalances([])).rejects.toBeDefined();
                    expect(targets).toEqual([third, primary, backup]);
                    expect(settings.settings.serverName).toBe('bitrequest');
                    // A completed health ranking can veto an unavailable backup:
                    // never send wallet requests to that endpoint.
                    if (ranked) {
                        settings.setRankedEndpoints(['https://rainstorm.city/api', backup, third]);
                        targets.length = 0;
                        await expect(healthProbe ? api.checkNodeAvailability(true) :
                            api.accountsBalances([])).rejects.toBeDefined();
                        expect(targets).toEqual([third, backup]);
                    }
                } finally {
                    spy.mockRestore();
                    if (stored === null) localStorage.removeItem(settings.storeKey);
                    else localStorage.setItem(settings.storeKey, stored);
                }
            });
        }
    }

    it('switches test-only SpyNano settings using available public RPC metadata', async () => {
        const settings = new AppSettingsService({} as any);
        // Keep the DNS outage fixture in tests only; no broken test server
        // should appear in the production Server Configuration dropdown.
        settings.serverOptions.push({
            name: 'SpyNano test fixture',
            value: 'spynano',
            api: 'https://node.spynano.org/proxy',
            ws: 'wss://node.spynano.org/websocket',
            auth: null,
            shouldRandom: false,
            allowFailover: true,
            failoverTarget: false
        });
        const originalStored = localStorage.getItem(settings.storeKey);
        const apiTargets: string[] = [];
        const rpcActions: string[] = [];
        vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
            const target = String(input);
            apiTargets.push(target);
            rpcActions.push(JSON.parse(String(init?.body)).action);
            if (target === 'https://node.spynano.org/proxy') {
                return Promise.reject(new TypeError('net::ERR_NAME_NOT_RESOLVED'));
            }
            if (target === 'https://rainstorm.city/api') {
                return Promise.resolve(new Response(JSON.stringify({ count: '225964139' }), { status: 200 }));
            }
            return Promise.resolve(new Response(JSON.stringify({ error: 'Bad Gateway' }), { status: 502 }));
        });
        settings.settings.serverName = 'spynano';
        settings.loadServerSettings();
        const node = {
            node: { status: true },
            setOnline: vi.fn().mockName('setOnline'),
            setOffline: vi.fn().mockName('setOffline'),
            setLoading: vi.fn().mockName('setLoading')
        };
        try {
            await new ApiService(new RpcTransportService(), node as any, settings)
                .checkNodeAvailability(true);
            expect(apiTargets[0]).toBe('https://node.spynano.org/proxy');
            expect(apiTargets).toContain('https://rainstorm.city/api');
            expect(rpcActions).toEqual(apiTargets.map(() => 'block_count'));
            expect(apiTargets.length).toBeLessThanOrEqual(5);
            expect(settings.settings.serverName).toBe('rainstorm');
            expect(settings.settings.serverWS).toBe('wss://rainstorm.city/websocket');
            expect(node.setOffline).not.toHaveBeenCalled();
        }
        finally {
            if (originalStored === null)
                localStorage.removeItem(settings.storeKey);
            else
                localStorage.setItem(settings.storeKey, originalStored);
        }
    });

    it('fails over after a DNS error on the first POST without waiting for another WS error', async () => {
        const firstError = new Error('net::ERR_NAME_NOT_RESOLVED');
        const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(input => {
            if (String(input) === 'https://node.spynano.org/proxy') {
                return Promise.reject(firstError);
            }
            if (String(input) === 'https://rainstorm.city/api') {
                return Promise.resolve(new Response(JSON.stringify({ count: '225964139' }), { status: 200 }));
            }
            return Promise.reject(new Error('Unexpected RPC node'));
        });
        const node = {
            node: { status: true },
            setOnline: vi.fn().mockName('setOnline'),
            setOffline: vi.fn().mockName('setOffline'),
            setLoading: vi.fn().mockName('setLoading'),
        };
        const settings = {
            settings: { serverName: 'spynano', serverAPI: 'https://node.spynano.org/proxy', serverAuth: null },
            serverOptions: [
                { value: 'spynano', api: 'https://node.spynano.org/proxy', ws: 'wss://node.spynano.org/websocket', allowFailover: true, failoverTarget: false },
                { value: 'rainstorm', api: 'https://rainstorm.city/api', ws: 'wss://rainstorm.city/websocket', allowFailover: true },
            ],
            activateFailover: vi.fn().mockName('activateFailover').mockReturnValue(true),
        };
        // Mirror the real AppSettingsService: a successful failover updates the
        // selected RPC before ApiService announces the connection as healthy.
        settings.activateFailover.mockImplementation((_previous: string, _url: string, next: string) => {
            settings.settings.serverAPI = next;
            return true;
        });
        await new ApiService(new RpcTransportService(), node as any, settings as any).checkNodeAvailability();
        expect(vi.mocked(fetchSpy).mock.calls.map(args => String(args[0]))).toEqual([
            'https://node.spynano.org/proxy', 'https://rainstorm.city/api'
        ]);
        expect(settings.activateFailover).toHaveBeenCalledTimes(1);
        expect(settings.activateFailover).toHaveBeenCalledWith('spynano', 'https://node.spynano.org/proxy', 'https://rainstorm.city/api');
        expect(node.setOnline).toHaveBeenCalled();
    });


    it('treats gateway JSON error bodies as HTTP failures, not Nano RPC action errors', async () => {
        let gatewayStatus = 502;
        let gatewayMessage = 'Bad Gateway';
        vi.spyOn(window, 'fetch').mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ error: gatewayMessage }), {
            status: gatewayStatus, headers: { 'Content-Type': 'application/json' }
        })));
        for (const [status, message] of [
            [502, 'Bad Gateway'],
            [502, 'Gateway error'],
            [503, 'Service Unavailable'],
            [504, 'Gateway Timeout'],
            [500, 'upstream connect error'],
            [500, 'Error: Connection error: FetchError: request to http://127.0.0.1:7076/ failed, reason: connect ECONNREFUSED 127.0.0.1:7076'],
            [500, 'Error: Connection error: FetchError: request to https://example.invalid/ failed, reason: getaddrinfo ENOTFOUND example.invalid'],
            [500, 'read ECONNRESET'],
            [500, 'connect ETIMEDOUT'],
            [500, 'connect EHOSTUNREACH'],
            [500, 'connect ENETUNREACH'],
            [500, 'getaddrinfo EAI_AGAIN'],
            [500, 'write EPIPE']
        ] as Array<[
            number,
            string
        ]>) {
            gatewayStatus = status;
            gatewayMessage = message;
            await expect(new RpcTransportService()
                .post('https://node.somenano.com/proxy', { action: 'accounts_balances' }, {})
                .toPromise()).rejects.toEqual(expect.objectContaining({ status, isRpcError: false }));
        }
    });

    for (const action of ['accounts_balances', 'block_count']) {
        it(`fails over from Rainstorm City on an upstream ECONNREFUSED during ${action}`, async () => {
            const selected = 'https://rainstorm.city/api';
            const backup = 'https://nanoslo.0x.no/proxy';
            const error = 'Error: Connection error: FetchError: request to http://127.0.0.1:7076/ failed, reason: connect ECONNREFUSED 127.0.0.1:7076';
            const balanceReply = { balances: { nano_test: { balance: '42', pending: '0' } } };
            const reply = action === 'accounts_balances' ? balanceReply : { count: '225964139' };
            const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(input => {
                if (String(input) === selected) {
                    return Promise.resolve(new Response(JSON.stringify({ error }), { status: 500 }));
                }
                if (String(input) === backup) {
                    return Promise.resolve(new Response(JSON.stringify(reply), { status: 200 }));
                }
                return Promise.reject(new Error('Unexpected endpoint'));
            });
            const node = {
                node: { status: true },
                internetRecoveryPending: false,
                internetInterruptionGeneration: 0,
                setOnline: vi.fn().mockName('setOnline'),
                setOffline: vi.fn().mockName('setOffline'),
                setLoading: vi.fn().mockName('setLoading')
            };
            const settings = {
                settings: { serverName: 'rainstorm', serverAPI: selected, serverAuth: null },
                serverOptions: [
                    { value: 'rainstorm', api: selected, ws: 'wss://rainstorm.city/websocket', allowFailover: true },
                    { value: 'nanoslo', api: backup, ws: 'wss://nanoslo.0x.no/websocket', allowFailover: true }
                ],
                activateFailover: vi.fn().mockName('activateFailover').mockImplementation((_name: string, _previous: string, next: string) => {
                    settings.settings.serverAPI = next;
                    return true;
                })
            };
            const api = new ApiService(new RpcTransportService(), node as any, settings as any);
            if (action === 'accounts_balances') {
                expect(await api.accountsBalances(['nano_test'])).toEqual(balanceReply);
            }
            else {
                await api.checkNodeAvailability();
            }
            expect(vi.mocked(fetchSpy).mock.calls.map(args => String(args[0]))).toEqual([selected, backup]);
            expect(vi.mocked(fetchSpy).mock.calls.map(args => JSON.parse(String(args[1]?.body)).action))
                .toEqual([action, action]);
            expect(settings.activateFailover).toHaveBeenCalledTimes(1);
            expect(settings.activateFailover).toHaveBeenCalledWith('rainstorm', selected, backup);
            expect(node.setOnline).toHaveBeenCalled();
            expect(node.setOffline).not.toHaveBeenCalled();
        });
    }

    it('keeps generic proxy API errors and non-5xx network text outside gateway classification', async () => {
        let status = 500;
        let message = 'Error: Connection error: APIError';
        vi.spyOn(window, 'fetch').mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ error: message }), { status })));
        for (const [code, reason] of [
            [500, 'Error: Connection error: APIError'],
            [500, 'Block not found: ECONNREFUSED'],
            [403, 'connect ECONNREFUSED 127.0.0.1:7076']
        ] as Array<[
            number,
            string
        ]>) {
            status = code;
            message = reason;
            await expect(new RpcTransportService()
                .post('https://example.org/proxy', { action: 'accounts_balances' }, {})
                .toPromise()).rejects.toEqual(expect.objectContaining({ status, isRpcError: true }));
        }
    });

    it('fails over from SomeNano on the FIRST HTTP 502 JSON Bad Gateway response', async () => {
        const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(input => {
            if (String(input) === 'https://node.somenano.com/proxy') {
                return Promise.resolve(new Response(JSON.stringify({ error: 'Bad Gateway' }), { status: 502 }));
            }
            if (String(input) === 'https://nanoslo.0x.no/proxy') {
                return Promise.resolve(new Response(JSON.stringify({ count: '225964139' }), { status: 200 }));
            }
            return Promise.reject(new Error('Unexpected endpoint'));
        });
        const node = {
            node: { status: true },
            setOnline: vi.fn().mockName('setOnline'),
            setOffline: vi.fn().mockName('setOffline'),
            setLoading: vi.fn().mockName('setLoading')
        };
        const settings = {
            settings: { serverName: 'somenano', serverAPI: 'https://node.somenano.com/proxy', serverAuth: null },
            serverOptions: [
                { value: 'somenano', api: 'https://node.somenano.com/proxy', ws: 'wss://node.somenano.com/websocket', allowFailover: true },
                { value: 'nanoslo', api: 'https://nanoslo.0x.no/proxy', ws: 'wss://nanoslo.0x.no/websocket', allowFailover: true }
            ],
            activateFailover: vi.fn().mockName('activateFailover').mockReturnValue(true)
        };
        // Mirror the real AppSettingsService: a successful failover updates the
        // selected RPC before ApiService announces the connection as healthy.
        settings.activateFailover.mockImplementation((_previous: string, _url: string, next: string) => {
            settings.settings.serverAPI = next;
            return true;
        });
        await new ApiService(new RpcTransportService(), node as any, settings as any).checkNodeAvailability();
        expect(vi.mocked(fetchSpy).mock.calls.map(args => String(args[0]))).toEqual([
            'https://node.somenano.com/proxy', 'https://nanoslo.0x.no/proxy'
        ]);
        expect(settings.activateFailover).toHaveBeenCalledTimes(1);
        expect(settings.activateFailover).toHaveBeenCalledWith('somenano', 'https://node.somenano.com/proxy', 'https://nanoslo.0x.no/proxy');
        expect(node.setOnline).toHaveBeenCalled();
        expect(node.setOffline).not.toHaveBeenCalled();
    });

    it('keeps a legacy Nano action refusal on SomeNano even with HTTP 502', async () => {
        const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((_url, options) => {
            const action = JSON.parse(String(options?.body)).action;
            if (action === 'accounts_receivable') {
                return Promise.resolve(new Response(JSON.stringify({
                    error: 'Action accounts_receivable not allowed'
                }), { status: 502 }));
            }
            if (action === 'accounts_pending') {
                return Promise.resolve(new Response(JSON.stringify({ blocks: {} }), { status: 200 }));
            }
            return Promise.reject(new Error('Unexpected RPC action'));
        });
        const node = {
            node: { status: true },
            setOnline: vi.fn().mockName('setOnline'),
            setOffline: vi.fn().mockName('setOffline'),
            setLoading: vi.fn().mockName('setLoading')
        };
        const settings = {
            settings: { serverName: 'somenano', serverAPI: 'https://node.somenano.com/proxy', serverAuth: null },
            serverOptions: [
                { value: 'somenano', api: 'https://node.somenano.com/proxy', allowFailover: true },
                { value: 'nanoslo', api: 'https://nanoslo.0x.no/proxy', allowFailover: true }
            ],
            activateFailover: vi.fn().mockName('activateFailover')
        };
        const api = new ApiService(new RpcTransportService(), node as any, settings as any);
        expect(await api.accountsPending(['nano_test'])).toEqual({ blocks: {} });
        expect(vi.mocked(fetchSpy).mock.calls.map(args => String(args[0]))).toEqual([
            'https://node.somenano.com/proxy', 'https://node.somenano.com/proxy'
        ]);
        expect(settings.activateFailover).not.toHaveBeenCalled();
        expect(node.setOffline).not.toHaveBeenCalled();
    });

    it('does not treat an unrelated Nano JSON error as a gateway outage', async () => {
        vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Block not found' }), { status: 502 }));
        await expect(new RpcTransportService().post('https://node.somenano.com/proxy', {}, {})
            .toPromise()).rejects.toEqual(expect.objectContaining({ status: 502, isRpcError: true }));
    });

    it('preserves HTTP 500/502/503/504 even if the proxy responds with HTML', async () => {
        let status = 500;
        vi.spyOn(window, 'fetch').mockImplementation(() => Promise.resolve(new Response('<html>gateway error</html>', { status, headers: { 'Content-Type': 'text/html' } })));
        for (status of [500, 502, 503, 504]) {
            try {
                await new RpcTransportService().post('https://example.org/proxy', {}, {}).toPromise();
                expect.fail('HTTP gateway error should reject');
            }
            catch (error) {
                expect(error).toEqual(expect.objectContaining({ status }));
                expect((error as {
                    isValidationFailure?: boolean;
                }).isValidationFailure).not.toBe(true);
            }
        }
    });

    it('fails over on the first HTTP 504 HTML response, not the next WebSocket retry', async () => {
        const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input) => {
            if (String(input) === 'https://node.spynano.org/proxy') {
                return Promise.resolve(new Response('<html>Gateway Timeout</html>', { status: 504 }));
            }
            if (String(input) === 'https://rainstorm.city/api') {
                return Promise.resolve(new Response(JSON.stringify({ count: '225964139' }), { status: 200 }));
            }
            return Promise.reject(new Error('Unexpected endpoint'));
        });
        const node = {
            node: { status: true },
            setOnline: vi.fn().mockName('setOnline'),
            setOffline: vi.fn().mockName('setOffline'),
            setLoading: vi.fn().mockName('setLoading')
        };
        const settings = {
            settings: { serverName: 'spynano', serverAPI: 'https://node.spynano.org/proxy', serverAuth: null },
            serverOptions: [
                { value: 'spynano', api: 'https://node.spynano.org/proxy', ws: 'wss://node.spynano.org/websocket', allowFailover: true, failoverTarget: false },
                { value: 'rainstorm', api: 'https://rainstorm.city/api', ws: 'wss://rainstorm.city/websocket', allowFailover: true }
            ],
            activateFailover: vi.fn().mockName('activateFailover').mockReturnValue(true)
        };
        // Mirror the real AppSettingsService: a successful failover updates the
        // selected RPC before ApiService announces the connection as healthy.
        settings.activateFailover.mockImplementation((_previous: string, _url: string, next: string) => {
            settings.settings.serverAPI = next;
            return true;
        });
        await new ApiService(new RpcTransportService(), node as any, settings as any).checkNodeAvailability();
        expect(vi.mocked(fetchSpy).mock.calls.map(args => String(args[0]))).toEqual([
            'https://node.spynano.org/proxy', 'https://rainstorm.city/api'
        ]);
        expect(settings.activateFailover).toHaveBeenCalledTimes(1);
        expect(settings.activateFailover).toHaveBeenCalledWith('spynano', 'https://node.spynano.org/proxy', 'https://rainstorm.city/api');
        expect(node.setOnline).toHaveBeenCalled();
    });

    it('does not rotate after HTTP 200 with invalid JSON', async () => {
        const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response('<html>invalid RPC response</html>', { status: 200 }));
        const node = {
            node: { status: true },
            setOnline: vi.fn().mockName('setOnline'),
            setOffline: vi.fn().mockName('setOffline'),
            setLoading: vi.fn().mockName('setLoading')
        };
        const settings = {
            settings: { serverName: 'spynano', serverAPI: 'https://node.spynano.org/proxy', serverAuth: null },
            serverOptions: [
                { value: 'spynano', api: 'https://node.spynano.org/proxy', allowFailover: true },
                { value: 'rainstorm', api: 'https://rainstorm.city/api', allowFailover: true }
            ],
            activateFailover: vi.fn().mockName('activateFailover')
        };
        await expect(new ApiService(new RpcTransportService(), node as any, settings as any)
            .checkNodeAvailability()).rejects.toThrow();
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(settings.activateFailover).not.toHaveBeenCalled();
    });

    it('marks JSON RPC action denials as application errors even with HTTP 500', async () => {
        vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Action accounts_receivable not allowed' }), { status: 500 }));
        await expect(new RpcTransportService()
            .post('https://example.org/proxy', {}, {}).toPromise()).rejects.toEqual(expect.objectContaining({ status: 500, isRpcError: true }));
    });

    it('preserves proxy refusal bodies for the legacy compatibility fallback', async () => {
        vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Action receivable not allowed' }), { status: 500 }));
        try {
            await new RpcTransportService().post('https://example.org', {}, {}).toPromise();
            expect.fail('must reject');
        }
        catch (error) {
            expect(error).toEqual(expect.objectContaining({
                status: 500,
                error: expect.objectContaining({ error: 'Action receivable not allowed' })
            }));
        }
    });
});
