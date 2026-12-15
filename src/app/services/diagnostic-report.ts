// Deliberately never accept arbitrary console messages, errors, objects, URLs,
// stack traces, wallet data or browser identifiers. Keep only fixed event codes.
export const DIAGNOSTIC_CODES = [
  'application-start', 'bootstrap-failed', 'angular-error', 'javascript-error',
  'unhandled-rejection', 'rpc-network-failed', 'rpc-http-failed',
  'rpc-invalid-response', 'network-offline', 'network-restored',
  'ledger-transport-failed', 'ledger-timeout', 'ledger-app-config-failed',
  'ledger-ble-reconnect-start', 'ledger-ble-gatt-ready', 'ledger-ble-reconnect-ok',
  'ledger-ble-reconnect-failed', 'ledger-ble-close-failed', 'ledger-status-failed',
  'pow-failed', 'pow-webgl-unavailable', 'push-config-unavailable',
  'push-registration-failed', 'push-removal-failed', 'push-sync-failed',
  'sw-install-failed', 'sw-activation-failed', 'sw-update-ready'
] as const;
export type DiagnosticCode = typeof DIAGNOSTIC_CODES[number];
const allowed = new Set<string>(DIAGNOSTIC_CODES);
export const MAX_DIAGNOSTIC_EVENTS = 2000;

export class DiagnosticBuffer {
  private readonly codes: DiagnosticCode[] = [];

  record(code: DiagnosticCode): void {
    // Runtime validation also protects against accidental untyped calls.
    if (typeof code !== 'string' || !allowed.has(code)) return;
    if (this.codes.length >= MAX_DIAGNOSTIC_EVENTS) this.codes.shift();
    this.codes.push(code);
  }

  snapshot(): DiagnosticCode[] { return this.codes.slice(); }
  clear(): void { this.codes.length = 0; }
}

const buffer = new DiagnosticBuffer();
export function recordDiagnostic(code: DiagnosticCode): void { buffer.record(code); }
export function clearDiagnostics(): void { buffer.clear(); }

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
    schema: 1,
    application: metadata.desktop ? 'desktop' : 'pwa',
    nault: safeVersion(metadata.nault),
    angular: safeVersion(metadata.angular),
    electron: metadata.desktop ? safeVersion(metadata.electron) : null,
    commit: typeof metadata.commit === 'string' && /^[a-f0-9]{40}$/i.test(metadata.commit)
      ? metadata.commit.toLowerCase() : null,
    os,
    browser: metadata.desktop ? 'Electron' : browser,
    events: source.snapshot()
  };
}
// Even 2,000 copies of the longest fixed code plus bounded metadata are far
// below 512 KiB. No timestamps, addresses, identifiers or free-text fields.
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
    'Browser: ' + report.browser,
    '',
    'Events (oldest first):',
    ...report.events.map((code, index) => (index + 1) + '. ' + code)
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
