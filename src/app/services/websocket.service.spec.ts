import { expect, vi } from "vitest";
import { fakeAsync, tick } from '@angular/core/testing';
import { WebsocketService } from './websocket.service';

describe('WebSocket bounded connections', () => {
    let sockets: any[];
    let settings: any;
    let service: WebsocketService;
    beforeEach(() => {
        sockets = [];
        vi.spyOn(window, 'WebSocket').mockImplementation(function () {
            const socket: any = { send: vi.fn(), close: () => { if (socket.onclose)
                    socket.onclose({}); } };
            sockets.push(socket);
            return socket;
        });
        settings = { settings: { serverWS: 'wss://example.org' } };
        service = new WebsocketService(settings);
    });
    it('emits the first WebSocket handshake error immediately and once per socket', fakeAsync(() => {
        const failures: string[] = [];
        service.connectionFailure$.subscribe(url => failures.push(url));
        service.connect();
        sockets[0].onerror({});
        sockets[0].onclose({});
        expect(failures).toEqual(['wss://example.org/']);
        tick(5000);
        expect(sockets.length).toBe(2);
        settings.settings.serverWS = null;
        service.forceReconnect();
        tick(250);
    }));

    it('reports an early close and a handshake timeout without duplicate signals', fakeAsync(() => {
        const failures: string[] = [];
        service.connectionFailure$.subscribe(url => failures.push(url));
        service.connect();
        sockets[0].onclose({});
        expect(failures).toEqual(['wss://example.org/']);
        tick(5000);
        tick(15000); // Second socket never opens.
        expect(failures).toEqual(['wss://example.org/', 'wss://example.org/']);
        settings.settings.serverWS = null;
        service.forceReconnect();
        tick(250);
    }));

    it('does not emit a failure for a deliberate manual reconnect', fakeAsync(() => {
        const failure = vi.fn().mockName('failure');
        service.connectionFailure$.subscribe(failure);
        service.connect();
        service.forceReconnect();
        expect(failure).not.toHaveBeenCalled();
        settings.settings.serverWS = null;
        tick(250);
    }));

    it('decodes binary Nano.to pong and confirmation frames without losing WS keepalive', fakeAsync(() => {
        service.connect();
        const socket = sockets[0];
        expect(socket.binaryType).toBe('arraybuffer');
        socket.onopen({});
        const pong = new TextEncoder().encode(JSON.stringify({ ack: 'pong' }));
        socket.onmessage({ data: pong.buffer });
        const confirmation = {
            account: 'nano_test', amount: '1', hash: 'test-hash',
            block: { type: 'state', subtype: 'receive', account: 'nano_test',
                link_as_account: 'nano_source', representative: 'nano_rep' }
        };
        const bytes = new TextEncoder().encode(JSON.stringify({ topic: 'confirmation', message: confirmation }));
        socket.onmessage({ data: bytes.buffer });
        expect(service.newTransactions$.value).toEqual(confirmation);
        tick(15000);
        expect(service.socket.connected).toBe(true);
        settings.settings.serverWS = null;
        service.forceReconnect();
        tick(250);
    }));

    it('blocks insecure saved endpoints', () => {
        settings.settings.serverWS = 'ws://192.0.2.10:7078';
        service.connect();
        expect(sockets.length).toBe(0);
    });
    it('stops after five reconnects, including connection timeouts', fakeAsync(() => {
        service.connect();
        tick(300000);
        expect(sockets.length).toBe(6);
        expect(service.socket.connected).toBe(false);
        tick(300000);
        expect(sockets.length).toBe(6);
    }));
    it('does not create duplicate pending connections and cancels old retries when settings change', fakeAsync(() => {
        service.connect();
        service.connect();
        expect(sockets.length).toBe(1);
        sockets[0].onclose({});
        service.forceReconnect();
        tick(250);
        expect(sockets.length).toBe(2);
        tick(5000);
        expect(sockets.length).toBe(2);
        settings.settings.serverWS = null;
        service.forceReconnect();
        tick(250);
    }));
    it('detects a silent socket without waiting for its close event and restores subscriptions', fakeAsync(() => {
        const onConnected = vi.fn().mockName('onConnected');
        service.connected$.subscribe(onConnected);
        service.subscribeAccounts(['nano_test']);
        service.connect();
        const old = sockets[0];
        old.close = vi.fn().mockName('close'); // A cable cut may never deliver onclose.
        old.onopen({});
        tick(15000);
        expect(service.socket.connected).toBe(false);
        expect(old.close).toHaveBeenCalled();
        tick(5000);
        const fresh = sockets[1];
        fresh.onopen({});
        expect(onConnected).toHaveBeenCalledTimes(2); // Initial open and recovery.
        expect(fresh.send).toHaveBeenCalledWith(JSON.stringify({
            action: 'subscribe', topic: 'confirmation', options: { accounts: ['nano_test'] }
        }));
        fresh.onmessage({ data: JSON.stringify({ ack: 'pong' }) });
        const confirmation = {
            account: 'nano_test',
            amount: '1',
            hash: 'new',
            block: {
                type: 'state', subtype: 'receive', account: 'nano_test',
                link_as_account: 'nano_source', representative: 'nano_rep'
            }
        };
        fresh.onmessage({ data: JSON.stringify({ topic: 'confirmation', message: confirmation }) });
        expect(service.newTransactions$.value).toEqual(confirmation);
        tick(15000);
        expect(service.socket.connected).toBe(true);
        settings.settings.serverWS = null;
        service.forceReconnect();
        tick(250);
    }));
    it('bounds silent open connections to five retries', fakeAsync(() => {
        service.connect();
        for (let i = 0; i < 6; i++) {
            sockets[i].onopen({});
            tick(15000);
            if (i < 5)
                tick((i + 1) * 5000);
        }
        tick(300000);
        expect(sockets.length).toBe(6);
    }));

});
