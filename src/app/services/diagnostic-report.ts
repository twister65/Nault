// Deliberately never accept arbitrary console messages, errors, objects, URLs,
// stack traces, wallet data or browser identifiers. Keep only fixed event codes.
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
export const MAX_DIAGNOSTIC_EVENTS = 2000;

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

const monotonicNow = (): number => typeof performance !== 'undefined' ? performance.now() : Date.now();

export class DiagnosticBuffer {
  private readonly events: DiagnosticEvent[] = [];
  private readonly started: number;
  private lastElapsed = 0;
  private elapsedOffset = 0;
  private restored = false;

  constructor(private readonly clock: () => number = monotonicNow) {
    this.started = clock();
  }

  record(code: DiagnosticCode, httpStatus?: number): void {
    // Runtime validation also protects against accidental untyped calls.
    if (typeof code !== 'string' || !allowed.has(code)) return;
    const elapsed = Math.floor((this.clock() - this.started) / 1000);
    if (Number.isFinite(elapsed)) {
      this.lastElapsed = Math.max(this.lastElapsed, Math.min(1_000_000_000, this.elapsedOffset + Math.max(0, elapsed)));
    }
    const event: DiagnosticEvent = { code, elapsedSeconds: this.lastElapsed };
    // Only observed HTTP failures accept a bounded numeric HTTP status.
    if ((code === 'rpc-http-failed' || code === 'pow-http-failed') &&
        typeof httpStatus === 'number' && Number.isInteger(httpStatus) &&
        httpStatus >= 300 && httpStatus <= 599) {
      event.httpStatus = httpStatus;
    }
    if (this.events.length >= MAX_DIAGNOSTIC_EVENTS) this.events.shift();
    this.events.push(event);
  }

  restoreReload(value: unknown): boolean {
    if (this.restored) return false;
    const prior = validateReloadEvents(value);
    if (!prior) return false;
    this.restored = true;
    this.elapsedOffset = prior[prior.length - 1].elapsedSeconds;
    this.lastElapsed = Math.min(1_000_000_000, this.elapsedOffset + this.lastElapsed);
    const current = this.events.map(event => ({
      ...event, elapsedSeconds: Math.min(1_000_000_000, this.elapsedOffset + event.elapsedSeconds)
    }));
    this.events.length = 0;
    this.events.push(...[...prior, ...current].slice(-MAX_DIAGNOSTIC_EVENTS));
    return true;
  }

  snapshot(): DiagnosticEvent[] { return this.events.map(event => ({ ...event })); }
  clear(): void { this.events.length = 0; }
}

const buffer = new DiagnosticBuffer();
export function recordDiagnostic(code: DiagnosticCode, httpStatus?: number): void {
  buffer.record(code, httpStatus);
}
export function clearDiagnostics(): void { buffer.clear(); }

export function snapshotForBluetoothReset(): DiagnosticEvent[] {
  recordDiagnostic('ledger-ble-session-reset-requested');
  return buffer.snapshot();
}

// Desktop only: take and consume a short-lived native RAM handoff before
// bootstrap. No storage, network access or restoration on ordinary reloads.
export async function restoreDiagnosticsAfterReload(target: Window): Promise<void> {
  try {
    const prior = await target.naultDesktop?.takeDiagnosticReload?.();
    if (buffer.restoreReload(prior)) recordDiagnostic('ledger-ble-session-reset-restored');
  } catch (_) { /* Diagnostics must not prevent application startup. */ }
}

// Never inspect ErrorEvent.error/message/filename or rejection.reason.
export function installDiagnosticListeners(target: Window): void {
  target.addEventListener('error', () => recordDiagnostic('javascript-error'));
  target.addEventListener('unhandledrejection', () => recordDiagnostic('unhandled-rejection'));
}

export function classifyEnvironment(userAgent: string): { os: string; browser: string } {
  // Only return a small fixed vocabulary, not the original UA or device model.
  const os = /CrOS/i.test(userAgent) ? 'ChromeOS' :
    /Android/i.test(userAgent) ? 'Android' :
    /iPhone|iPad|iPod/i.test(userAgent) ? 'iOS' :
    /Windows/i.test(userAgent) ? 'Windows' :
    /Macintosh|Mac OS X/i.test(userAgent) ? 'macOS' :
    /Linux/i.test(userAgent) ? 'Linux' : 'unknown';
  const browser = /Electron\//i.test(userAgent) ? 'Electron' :
    /Edg(?:A|iOS)?\//i.test(userAgent) ? 'Edge' :
    /Firefox\/|FxiOS\//i.test(userAgent) ? 'Firefox' :
    /Chrome\/|CriOS\//i.test(userAgent) ? 'Chromium' :
    /Safari\//i.test(userAgent) ? 'Safari' : 'unknown';
  return { os, browser };
}

// User-agent reduction may hide the true patch version. Never invent it or
// request high-entropy client hints; extract only the exposed numeric token.
export function readBrowserVersion(userAgent: string, browser: string): string | null {
  const pattern = browser === 'Electron' ? /\bElectron\/(\d{1,5}(?:\.\d{1,5}){0,3})(?![\d.])/i :
    browser === 'Edge' ? /\bEdg(?:A|iOS)?\/(\d{1,5}(?:\.\d{1,5}){0,3})(?![\d.])/i :
    browser === 'Firefox' ? /\b(?:Firefox|FxiOS)\/(\d{1,5}(?:\.\d{1,5}){0,3})(?![\d.])/i :
    browser === 'Chromium' ? /\b(?:Chrome|CriOS)\/(\d{1,5}(?:\.\d{1,5}){0,3})(?![\d.])/i :
    browser === 'Safari' ? /\bVersion\/(\d{1,5}(?:\.\d{1,5}){0,3})(?![\d.])/i : null;
  return pattern?.exec(userAgent)?.[1] ?? null;
}

function safeVersion(value: unknown): string | null {
  // Only a bounded numeric version and recognized prerelease qualifiers.
  return typeof value === 'string' && value.length <= 48 &&
    /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-(?:alpha|beta|rc|next|dev|nightly|canary)(?:[.-]\d{1,10}){0,3})?$/.test(value)
    ? value : null;
}

export interface DiagnosticMetadata {
  desktop: boolean;
  nault: unknown;
  angular: unknown;
  electron: unknown;
  commit: unknown;
  userAgent: string;
}

export function buildDiagnosticReport(metadata: DiagnosticMetadata, source = buffer) {
  const { os, browser } = classifyEnvironment(metadata.userAgent);
  return {
    schema: 2,
    application: metadata.desktop ? 'desktop' : 'pwa',
    nault: safeVersion(metadata.nault),
    angular: safeVersion(metadata.angular),
    electron: metadata.desktop ? safeVersion(metadata.electron) : null,
    commit: typeof metadata.commit === 'string' && /^[a-f0-9]{40}$/i.test(metadata.commit)
      ? metadata.commit.toLowerCase() : null,
    os,
    browser: metadata.desktop ? 'Electron' : browser,
    browserVersion: metadata.desktop ? safeVersion(metadata.electron) : readBrowserVersion(metadata.userAgent, browser),
    events: source.snapshot()
  };
}
// Even 2,000 structured events plus bounded metadata are below 512 KiB.
// Relative seconds only; no wall-clock timestamps, addresses or free text.
export type DiagnosticReport = ReturnType<typeof buildDiagnosticReport>;
export function formatDiagnosticText(report: DiagnosticReport): string {
  return [
    'Nault diagnostic report (schema ' + report.schema + ')',
    'Application: ' + report.application,
    'Nault: ' + (report.nault ?? 'unknown'),
    'Angular: ' + (report.angular ?? 'unknown'),
    'Electron: ' + (report.electron ?? 'unknown'),
    'Commit: ' + (report.commit ?? 'unknown'),
    'OS: ' + report.os,
    'Browser: ' + report.browser + (report.browserVersion ? ' ' + report.browserVersion : ''),
    '',
    'Events (oldest first):',
    ...report.events.map((event, index) => (index + 1) + '. [+' + event.elapsedSeconds + 's] ' + event.code +
      (event.httpStatus === undefined ? '' : ' (HTTP ' + event.httpStatus + ')'))
  ].join('\n');
}

export const GITHUB_DIAGNOSTIC_ISSUE_URL = 'https://github.com/twister65/Nault/issues/new?template=bug_report.md';
// Conservative application limit, not a guarantee of GitHub's server limit.
// Never silently truncate a report. Long reports use manual copy/export.
export const MAX_DIAGNOSTIC_ISSUE_URL_LENGTH = 6000;

export function buildDiagnosticIssueUrl(report: DiagnosticReport): string | null {
  const url = new URL(GITHUB_DIAGNOSTIC_ISSUE_URL);
  url.searchParams.set('title', 'Nault error report');
  url.searchParams.set('body', [
    '## Describe the bug',
    '',
    '## To reproduce',
    '',
    '## Expected behavior',
    '',
    '## Additional context',
    '',
    '## Diagnostic report',
    '```text',
    formatDiagnosticText(report),
    '```',
    '',
    'Do not include wallet data, secrets or screenshots in this public issue.'
  ].join('\n'));
  const result = url.toString();
  return result.length <= MAX_DIAGNOSTIC_ISSUE_URL_LENGTH ? result : null;
}
