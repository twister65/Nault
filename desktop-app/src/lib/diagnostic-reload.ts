// In-memory only. Keep the same fixed vocabulary as the renderer; the
// integration suite verifies parity. Never accept or log raw renderer data.
export const DIAGNOSTIC_CODES = [
  'application-start', 'bootstrap-failed', 'angular-error', 'javascript-error',
  'unhandled-rejection', 'rpc-network-failed', 'rpc-http-failed',
  'rpc-invalid-response', 'rpc-response-restored', 'network-offline', 'network-restored',
  'websocket-connecting', 'websocket-connected', 'websocket-disconnected',
  'websocket-connection-failed', 'websocket-pong-timeout', 'websocket-invalid-message',
  'websocket-retry-limit', 'websocket-endpoint-blocked', 'websocket-reconnect-requested',
  'ledger-transport-failed', 'ledger-timeout', 'ledger-app-config-failed',
  'ledger-reconnect-requested', 'ledger-reconnect-succeeded', 'ledger-reconnect-failed',
  'ledger-app-not-open', 'ledger-device-not-found',
  'ledger-signing-succeeded', 'ledger-signing-interrupted',
  'ledger-ble-reconnect-start', 'ledger-ble-gatt-ready', 'ledger-ble-reconnect-ok',
  'ledger-ble-reconnect-failed', 'ledger-ble-close-failed', 'ledger-status-failed',
  'ledger-ble-mtu-no-notify', 'ledger-ble-mtu-unexpected-notify', 'ledger-ble-notify-stop-failed',
  'ledger-ble-mtu-timeout', 'ledger-ble-mtu-retry', 'ledger-ble-mtu-disconnected',
  'ledger-ble-session-reset-requested', 'ledger-ble-session-reset-restored',
  'pow-failed', 'pow-succeeded', 'pow-http-failed', 'pow-network-failed',
  'pow-invalid-response', 'pow-timeout', 'pow-probe-timeout', 'pow-response-restored', 'pow-webgl-unavailable', 'push-config-unavailable',
  'push-registration-failed', 'push-removal-failed', 'push-sync-failed',
  'sw-install-failed', 'sw-activation-failed', 'sw-update-ready'
] as const;
export type DiagnosticCode = typeof DIAGNOSTIC_CODES[number];
const allowed = new Set<string>(DIAGNOSTIC_CODES);
const MAX_DIAGNOSTIC_EVENTS = 2000;
export interface DiagnosticEvent {
  code: DiagnosticCode;
  elapsedSeconds: number;
  httpStatus?: number;
}

// Validate both sides of the isolated IPC boundary, reconstructing only
// allowlisted primitives. The final marker binds the handoff to a BLE reset.
function validateReloadEvents(value: unknown): DiagnosticEvent[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_DIAGNOSTIC_EVENTS) return null;
  const events: DiagnosticEvent[] = [];
  let previous = 0;
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const { code, elapsedSeconds, httpStatus } = item;
    if (typeof code !== 'string' || !allowed.has(code) ||
        typeof elapsedSeconds !== 'number' || !Number.isInteger(elapsedSeconds) ||
        elapsedSeconds < previous || elapsedSeconds > 1_000_000_000) return null;
    const event: DiagnosticEvent = { code: code as DiagnosticCode, elapsedSeconds };
    if (httpStatus !== undefined) {
      if ((code !== 'rpc-http-failed' && code !== 'pow-http-failed') ||
          typeof httpStatus !== 'number' || !Number.isInteger(httpStatus) ||
          httpStatus < 300 || httpStatus > 599) return null;
      event.httpStatus = httpStatus;
    }
    // Never copy additional input properties.
    events.push(event);
    previous = elapsedSeconds;
  }
  return events[events.length - 1].code === 'ledger-ble-session-reset-requested' ? events : null;
}

export class DiagnosticReloadHandoff {
  private pending: DiagnosticEvent[] | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly ttlMs = 60_000) {}

  save(value: unknown): boolean {
    this.clear();
    const events = validateReloadEvents(value);
    if (!events) return false;
    this.pending = events;
    this.timer = setTimeout(() => this.clear(), this.ttlMs);
    return true;
  }

  take(): DiagnosticEvent[] | null {
    const events = this.pending;
    this.clear();
    return events;
  }

  clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
  }
}
