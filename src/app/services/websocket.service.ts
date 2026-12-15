import { recordDiagnostic } from './diagnostic-report';
import { secureEndpoint } from './endpoint-policy';
import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import {AppSettingsService} from './app-settings.service';

export interface NanoConfirmation {
  account: string;
  amount: string;
  hash: string;
  block: {
    type: string;
    subtype: string;
    account: string;
    link_as_account: string;
    representative: string;
  };
}

interface SubscriptionCommand {
  action: 'subscribe' | 'unsubscribe';
  topic: 'confirmation';
  options: { accounts: string[] };
}

@Injectable()
export class WebsocketService {

  queuedCommands: SubscriptionCommand[] = [];

  keepaliveTimeout = 60 * 1000;
  pongTimeout = 15 * 1000;
  reconnectTimeout = 5 * 1000;

  keepaliveSet = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private connectionTimer: ReturnType<typeof setTimeout> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;
  private keepaliveTimer: ReturnType<typeof setTimeout> | undefined;
  // A finite budget per explicit connection cycle, including short-lived opens.
  private readonly maxReconnectAttempts = 5;

  socket: { connected: boolean; ws: WebSocket | null } = {
    connected: false,
    ws: null,
  };

  subscribedAccounts: string[] = [];

  newTransactions$ = new BehaviorSubject<NanoConfirmation | null>(null);
  // A new connection does not replay confirmations missed while offline.
  readonly connected$ = new Subject<void>();
  // An early warning signal, NOT proof that the RPC endpoint is down.
  // Consumers should check RPC before switching a server.
  readonly connectionFailure$ = new Subject<string>();

  constructor(private appSettings: AppSettingsService) { }

  forceReconnect() {
    recordDiagnostic('websocket-reconnect-requested');
    console.info('WebSocket reconnect requested. Retry budget reset.');
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.connectionTimer);
    clearTimeout(this.keepaliveTimer);
    clearTimeout(this.pongTimer);
    this.keepaliveSet = false;
    if (this.socket.ws) {
      this.socket.ws.onclose = null;
      this.socket.ws.onopen = null;
      this.socket.ws.onmessage = null;
      this.socket.ws.onerror = null;
      this.socket.ws.close();
    }
    this.socket.ws = null;
    this.socket.connected = false;
    this.reconnectAttempts = 0;
    this.reconnectTimeout = 5000;
    this.reconnectTimer = setTimeout(() => this.connect(), 250);
  }

  connect() {
    if (this.socket.ws) return;
    if (!this.appSettings.settings.serverWS) {
      console.info('WebSocket disabled: no server configured.');
      return;
    }
    let wsUrl: string;
    try { wsUrl = secureEndpoint(this.appSettings.settings.serverWS, 'ws'); } catch (_) {
      recordDiagnostic('websocket-endpoint-blocked');
      console.warn('WebSocket blocked: use WSS (WS is allowed only on loopback).');
      return;
    }
    recordDiagnostic('websocket-connecting');
    console.info('WebSocket connecting.');
    const ws = new WebSocket(wsUrl);
    // Some compatible Nano gateways send JSON text in binary WS frames.
    // Decode the frame instead of JSON.parsing "[object Blob]"; otherwise
    // legitimate pong replies are lost and a healthy WS is disconnected.
    ws.binaryType = 'arraybuffer';
    this.socket.ws = ws;
    // DNS/TLS/WebSocket errors can precede the ordinary RPC polling cycle.
    // One signal per socket keeps onerror + onclose from issuing duplicate
    // health checks, while the existing reconnect budget remains unchanged.
    let failureReported = false;
    const reportFailure = () => {
      if (failureReported || this.socket.ws !== ws) return;
      failureReported = true;
      recordDiagnostic('websocket-connection-failed');
      this.connectionFailure$.next(wsUrl);
    };
    this.connectionTimer = setTimeout(() => {
      if (this.socket.ws === ws && !this.socket.connected) {
        reportFailure();
        this.disconnect(ws);
      }
    }, 15000);

    ws.onopen = event => {
      if (this.socket.ws !== ws) return;
      clearTimeout(this.connectionTimer);
      this.socket.connected = true;
      recordDiagnostic('websocket-connected');
      console.info('WebSocket connected. Restoring account subscriptions.');
      // The current account list is authoritative, including offline unsubscribes.
      this.queuedCommands = [];
      if (this.subscribedAccounts.length) {
        this.subscribeAccounts([...this.subscribedAccounts]);
      }
      // Notify the wallet to reconcile balances and pending blocks via RPC.
      this.connected$.next();

      if (!this.keepaliveSet) {
        this.keepalive(); // Start keepalives!
      }
    };
    ws.onerror = event => {
      console.warn('WebSocket connection error.');
      reportFailure();
    };
    ws.onclose = () => {
      reportFailure();
      this.disconnect(ws);
    };
    const processMessage = (text: string): void => {
      if (this.socket.ws !== ws) return;
      try {
        const incoming: { ack?: string; topic?: string; message?: NanoConfirmation } = JSON.parse(text);
        if (incoming.ack === 'pong') clearTimeout(this.pongTimer);
        if (incoming.topic === 'confirmation') {
          this.newTransactions$.next(incoming.message ?? null);
        }
      } catch (_) {
        // Do not leak untrusted message contents or interrupt confirmations.
        recordDiagnostic('websocket-invalid-message');
        console.warn('WebSocket message rejected: invalid JSON.');
      }
    };
    ws.onmessage = event => {
      if (this.socket.ws !== ws) return;
      if (typeof event.data === 'string') processMessage(event.data);
      else if (event.data instanceof ArrayBuffer) {
        processMessage(new TextDecoder().decode(event.data));
      } else if (event.data instanceof Blob) {
        void event.data.text().then(processMessage)
          .catch(() => { console.warn('WebSocket binary message could not be decoded.'); });
      }
    };
  }

  attemptReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) return;
    this.reconnectAttempts++;
    this.connect();
    if (this.reconnectTimeout < 30 * 1000) {
      this.reconnectTimeout += 5 * 1000; // Slowly increase the timeout up to 30 seconds
    }
  }

  private disconnect(ws: WebSocket) {
    if (this.socket.ws !== ws) return;
    recordDiagnostic('websocket-disconnected');
    clearTimeout(this.connectionTimer);
    clearTimeout(this.keepaliveTimer);
    clearTimeout(this.pongTimer);
    this.keepaliveSet = false;
    this.socket.connected = false;
    this.socket.ws = null;
    ws.onclose = null;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    // Do not wait for the TCP close handshake on a disconnected network.
    ws.close();
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectTimer = setTimeout(() => this.attemptReconnect(), this.reconnectTimeout);
    } else {
      recordDiagnostic('websocket-retry-limit');
      console.warn('WebSocket retry limit reached. Save server settings to reconnect.');
    }
  }

  keepalive() {
    const ws = this.socket.ws;
    if (!ws || !this.socket.connected) return;
    this.keepaliveSet = true;
    this.pongTimer = setTimeout(() => {
      recordDiagnostic('websocket-pong-timeout');
      console.warn('WebSocket pong timeout. Reconnecting.');
      this.disconnect(ws);
    }, this.pongTimeout);
    try {
      ws.send(JSON.stringify({ action: 'ping' }));
    } catch (_) {
      this.disconnect(ws);
      return;
    }
    this.keepaliveTimer = setTimeout(() => this.keepalive(), this.keepaliveTimeout);
  }

  subscribeAccounts(accountIDs: string[]) {
    const event: SubscriptionCommand = {
      action: 'subscribe',
      topic: 'confirmation',
      options: {
        accounts: accountIDs
      }
    };

    accountIDs.forEach(account => {
      if (this.subscribedAccounts.indexOf(account) === -1) {
        this.subscribedAccounts.push(account); // Keep a unique list of subscriptions for reconnecting
      }
    });
    if (!this.socket.connected) {
      this.queuedCommands.push(event);
      if (this.queuedCommands.length >= 3) {
        this.queuedCommands.shift(); // Prune queued commands
      }
      return;
    }
    this.socket.ws?.send(JSON.stringify(event));
  }

  unsubscribeAccounts(accountIDs: string[]) {
    const event: SubscriptionCommand = {
      action: 'unsubscribe',
      topic: 'confirmation',
      options: {
        accounts: accountIDs
      }
    };

    accountIDs.forEach(account => {
      const existingIndex = this.subscribedAccounts.indexOf(account);
      if (existingIndex !== -1) {
        this.subscribedAccounts.splice(existingIndex, 1); // Remove from our internal subscription list
      }
    });
    // If we aren't connected, we don't need to do anything.  On reconnect, it won't subscribe.
    if (this.socket.connected) {
      this.socket.ws?.send(JSON.stringify(event));
    }
  }

}
