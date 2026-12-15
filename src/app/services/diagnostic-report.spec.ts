import { expect, vi } from 'vitest';
import { buildDiagnosticReport, classifyEnvironment, DiagnosticBuffer,
  DIAGNOSTIC_CODES, formatDiagnosticText, installDiagnosticListeners,
  clearDiagnostics, MAX_DIAGNOSTIC_EVENTS, DiagnosticCode, buildDiagnosticIssueUrl,
  MAX_DIAGNOSTIC_ISSUE_URL_LENGTH } from './diagnostic-report';

const metadata = {
  desktop: false, nault: '1.20.0', angular: '22.3.3', electron: null,
  commit: 'a'.repeat(40), userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/159.0'
};

describe('Privacy-preserving diagnostic report', () => {
  it('stores only exact codes and never coerces arbitrary inputs', () => {
    const buffer = new DiagnosticBuffer();
    const sensitive = 'nano_secret https://secret.invalid/?token=secret 0123456789abcdef';
    const toString = vi.fn(() => 'rpc-network-failed');
    for (const value of [sensitive, new Error(sensitive), { toString }, ['rpc-network-failed'],
      'rpc-network-failed ' + sensitive, undefined, null, 0]) {
      buffer.record(value as DiagnosticCode);
    }
    buffer.record('rpc-network-failed');
    expect(buffer.snapshot()).toEqual(['rpc-network-failed']);
    expect(toString).not.toHaveBeenCalled();
    const report = buildDiagnosticReport(metadata, buffer);
    expect(JSON.stringify(report)).not.toContain('secret');
    expect(formatDiagnosticText(report)).not.toContain('secret');
  });

  it('keeps bounded, independent snapshots and clears all retained events', () => {
    const buffer = new DiagnosticBuffer();
    buffer.record('application-start');
    for (let i = 0; i < MAX_DIAGNOSTIC_EVENTS; i++) buffer.record('ledger-ble-reconnect-failed');
    const report = buildDiagnosticReport(metadata, buffer);
    expect(report.events).toHaveLength(MAX_DIAGNOSTIC_EVENTS);
    expect(report.events).not.toContain('application-start');
    expect(new TextEncoder().encode(JSON.stringify(report, null, 2)).length).toBeLessThan(512 * 1024);
    expect(new TextEncoder().encode(formatDiagnosticText(report)).length).toBeLessThan(512 * 1024);
    report.events.pop();
    expect(buffer.snapshot()).toHaveLength(MAX_DIAGNOSTIC_EVENTS);
    buffer.clear();
    expect(buffer.snapshot()).toEqual([]);
  });

  it('does not expose raw environment, invalid versions or arbitrary metadata', () => {
    const report = buildDiagnosticReport({
      desktop: true, nault: '1.20.0-secret', angular: '22.3.3', electron: '45.7.0',
      commit: 'secret', userAgent: 'Windows Chrome/159.0 private-device-serial',
      ...{ seed: 'secret', endpoint: 'https://secret.invalid' }
    }, new DiagnosticBuffer());
    expect(report).toEqual({ schema: 1, application: 'desktop', nault: null,
      angular: '22.3.3', electron: '45.7.0', commit: null, os: 'Windows',
      browser: 'Electron', events: [] });
    expect(formatDiagnosticText(report)).not.toContain('secret');
    expect(classifyEnvironment('CrOS Chrome/159.0')).toEqual({ os: 'ChromeOS', browser: 'Chromium' });
  });

  it('ignores all payloads of global error and rejection events', () => {
    clearDiagnostics();
    const target = new EventTarget();
    installDiagnosticListeners(target as unknown as Window);
    const error = new Event('error');
    const rejection = new Event('unhandledrejection');
    const getter = vi.fn(() => { throw new Error('must never read secret'); });
    Object.defineProperty(error, 'error', { get: getter });
    Object.defineProperty(rejection, 'reason', { get: getter });
    target.dispatchEvent(error);
    target.dispatchEvent(rejection);
    expect(getter).not.toHaveBeenCalled();
    expect(buildDiagnosticReport(metadata).events).toEqual(['javascript-error', 'unhandled-rejection']);
    clearDiagnostics();
  });

  it('prefills the exact safe report on the fixed GitHub URL without truncation', () => {
    const buffer = new DiagnosticBuffer();
    buffer.record('rpc-network-failed');
    const report = buildDiagnosticReport(metadata, buffer);
    const value = buildDiagnosticIssueUrl(report);
    expect(value).not.toBeNull();
    const url = new URL(value!);
    expect(url.origin + url.pathname).toBe('https://github.com/twister65/Nault/issues/new');
    expect(url.searchParams.get('template')).toBe('bug_report.md');
    expect(url.searchParams.get('title')).toBe('Nault error report');
    expect(url.searchParams.get('body')).toContain(formatDiagnosticText(report));
    expect(url.searchParams.get('body')).toContain('## Describe the bug');
    expect(url.searchParams.get('body')).toContain('Do not include wallet data, secrets or screenshots');
    expect(value!.length).toBeLessThanOrEqual(MAX_DIAGNOSTIC_ISSUE_URL_LENGTH);
    for (let i = 0; i < MAX_DIAGNOSTIC_EVENTS; i++) buffer.record('ledger-ble-reconnect-failed');
    const longReport = buildDiagnosticReport(metadata, buffer);
    expect(buildDiagnosticIssueUrl(longReport)).toBeNull();
    expect(longReport.events.length).toBe(MAX_DIAGNOSTIC_EVENTS);
  });

  it('keeps all registered event codes fixed and unique', () => {
    expect(new Set(DIAGNOSTIC_CODES).size).toBe(DIAGNOSTIC_CODES.length);
    expect(DIAGNOSTIC_CODES.every(code => /^[a-z-]+$/.test(code))).toBe(true);
  });
});
