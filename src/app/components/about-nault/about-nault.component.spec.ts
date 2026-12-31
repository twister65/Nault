import { expect, vi } from "vitest";
import { AboutNaultComponent, readBuildCommit, readBuildVersion, readPwaDomain, readFrameworkVersion, readReleaseUrl, readFrameworkUrl, fetchLatestRelease, versionStatus } from './about-nault.component';

import { ActivatedRoute } from '@angular/router';
import { VERSION } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { BehaviorSubject } from 'rxjs';
import { clearDiagnostics, recordDiagnostic } from '../../services/diagnostic-report';

describe('Nault build commit', () => {
    let language: BehaviorSubject<string>;
    beforeEach(() => {
        language = new BehaviorSubject('en');
        TestBed.configureTestingModule({
            providers: [{ provide: ActivatedRoute, useValue: { snapshot: { data: {} } } }, { provide: TranslocoService, useValue: {
                langChanges$: language.asObservable(), getActiveLang: () => language.value
            } }]
        });
    });
    const createAbout = () => TestBed.runInInjectionContext(() => new AboutNaultComponent());

    it('opens the dedicated local legal view without version requests', () => {
        TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { legalOnly: true } } } });
        const request = vi.spyOn(globalThis, 'fetch');
        const component = createAbout();
        try {
            expect(component.legalOnly).toBe(true);
            component.ngOnInit();
            expect(component.legalNotice().sections).toHaveLength(7);
            expect(request).not.toHaveBeenCalled();
        } finally {
            component.ngOnDestroy();
            request.mockRestore();
        }
    });

    it('selects one complete legal notice and reacts to a language change', () => {
        const component = createAbout();
        expect(component.legalNotice().lang).toBe('en');
        for (const locale of component.legalNotices.languages) {
            language.next(locale.lang);
            expect(component.legalNotice().lang).toBe(locale.lang);
            expect(component.legalNotice().sections.length).toBe(7);
        }
        language.next('unsupported');
        expect(component.legalNotice().lang).toBe('en');
        component.ngOnDestroy();
    });
    it('displays the actual runtime version for the selected platform', () => {
        expect(readFrameworkVersion(false, '45.7.0')).toBe(VERSION.full);
        expect(readFrameworkVersion(true, '45.7.0')).toBe('45.7.0');
        expect(readFrameworkVersion(true, undefined)).toBeNull();
        expect(readFrameworkVersion(true, '<script>')).toBeNull();
    });

    it('links the displayed versions to their exact GitHub releases', () => {
        expect(readReleaseUrl('1.20.0')).toBe('https://github.com/twister65/Nault/releases/tag/v1.20.0');
        expect(readReleaseUrl('1.20.0-rc.1')).toBe('https://github.com/twister65/Nault/releases/tag/v1.20.0-rc.1');
        expect(readFrameworkUrl(false, '22.3.3')).toBe('https://github.com/angular/angular/releases/tag/v22.3.3');
        expect(readFrameworkUrl(false, '22.4.0-next.1')).toBe('https://github.com/angular/angular/releases/tag/v22.4.0-next.1');
        expect(readFrameworkUrl(true, '45.7.0')).toBe('https://github.com/electron/electron/releases/tag/v45.7.0');
    });

    it('distinguishes matching, different and unverified versions', () => {
        expect(versionStatus('1.20.0', '1.20.0')).toBe('latest');
        expect(versionStatus('1.19.11', '1.20.0')).toBe('not-latest');
        expect(versionStatus('1.21.0-rc.1', '1.20.0')).toBe('not-latest');
        expect(versionStatus('1.20.0', null)).toBe('unverified');
        expect(versionStatus(null, '1.20.0')).toBe('unverified');
    });

    it('checks only fixed official release endpoints without credentials or referrer', async () => {
        const signal = new AbortController().signal;
        const request = vi.fn<typeof fetch>().mockImplementation(async () =>
            new Response(JSON.stringify({ tag_name: 'v22.3.3', draft: false, prerelease: false })));
        expect(await fetchLatestRelease('angular/angular', signal, request)).toBe('22.3.3');
        expect(request).toHaveBeenCalledWith('https://api.github.com/repos/angular/angular/releases/latest',
            expect.objectContaining({ method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer',
                redirect: 'error', signal }));
        expect(await fetchLatestRelease('twister65/Nault', signal, request)).toBe('22.3.3');
        expect(request).toHaveBeenLastCalledWith('https://api.github.com/repos/twister65/Nault/releases/latest',
            expect.objectContaining({ credentials: 'omit' }));
        request.mockResolvedValueOnce(new Response(JSON.stringify({ tag_name: 'v45.7.0', draft: false, prerelease: false })));
        expect(await fetchLatestRelease('electron/electron', signal, request)).toBe('45.7.0');
        expect(request).toHaveBeenLastCalledWith('https://api.github.com/repos/electron/electron/releases/latest',
            expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal }));
    });

    it('does not report a release when offline, rate limited, aborted or given invalid metadata', async () => {
        const controller = new AbortController();
        const request = vi.fn<typeof fetch>();
        for (const data of [
            { tag_name: 'v22.4.0-next.1', draft: false, prerelease: true },
            { tag_name: 'v22.3.3', draft: true, prerelease: false },
            { tag_name: 'v22.3.3' },
            { tag_name: 'https://example.com', draft: false, prerelease: false },
            null
        ]) {
            request.mockResolvedValueOnce(new Response(JSON.stringify(data)));
            expect(await fetchLatestRelease('angular/angular', controller.signal, request)).toBeNull();
        }
        request.mockResolvedValueOnce(new Response('rate limited', { status: 403 }));
        expect(await fetchLatestRelease('angular/angular', controller.signal, request)).toBeNull();
        request.mockResolvedValueOnce(new Response('invalid JSON'));
        expect(await fetchLatestRelease('angular/angular', controller.signal, request)).toBeNull();
        request.mockRejectedValueOnce(new TypeError('offline'));
        expect(await fetchLatestRelease('angular/angular', controller.signal, request)).toBeNull();
        controller.abort();
        request.mockResolvedValueOnce(new Response(JSON.stringify({ tag_name: 'v22.3.3', draft: false, prerelease: false })));
        expect(await fetchLatestRelease('angular/angular', controller.signal, request)).toBeNull();
    });

    it('does not link missing, malformed or URL-like version metadata', () => {
        for (const invalid of [null, undefined, 1200, '', '<script>', 'javascript:alert(1)', '1.20.0/../../other', '1.20.0?redirect=https://example.com']) {
            expect(readReleaseUrl(invalid)).toBeNull();
            expect(readFrameworkUrl(false, invalid)).toBeNull();
            expect(readFrameworkUrl(true, invalid)).toBeNull();
        }
    });

    it('accepts a full commit SHA and normalizes its case', () => {
        const fullSha = 'ABCDEF1234567890ABCDEF1234567890ABCDEF12';
        expect(readBuildCommit({ commit: fullSha })).toBe(fullSha.toLowerCase());
    });

    it('accepts only valid embedded release versions', () => {
        expect(readBuildVersion({ version: '1.18.6' })).toBe('1.18.6');
        expect(readBuildVersion({ version: '1.18.6-rc.1' })).toBe('1.18.6-rc.1');
        expect(readBuildVersion({ version: 'javascript:alert(1)' })).toBeNull();
        expect(readBuildVersion({ version: '<script>' })).toBeNull();
        expect(readBuildVersion({ version: 1186 })).toBeNull();
        expect(readBuildVersion(null)).toBeNull();
    });

    it('never creates a GitHub URL from missing or malformed metadata', () => {
        expect(readBuildCommit({ commit: 'f655b11' })).toBeNull();
        expect(readBuildCommit({ commit: 'javascript:alert(1)' })).toBeNull();
        expect(readBuildCommit(null)).toBeNull();
        expect(readBuildCommit({})).toBeNull();
    });

    it('displays the actual PWA domain (including preview deployments), not a hard-coded URL', () => {
        expect(readPwaDomain(false, { protocol: 'https:', hostname: 'twister32.changeip.org' })).toBe('twister32.changeip.org');
        expect(readPwaDomain(false, { protocol: 'https:', hostname: 'nault-android-test.vercel.app' })).toBe('nault-android-test.vercel.app');
        expect(readPwaDomain(false, { protocol: 'http:', hostname: 'localhost' })).toBe('localhost');
    });

    it('never treats a Desktop or non-web location as a PWA domain', () => {
        expect(readPwaDomain(true, { protocol: 'https:', hostname: 'twister32.changeip.org' })).toBeNull();
        expect(readPwaDomain(false, { protocol: 'file:', hostname: '' })).toBeNull();
        expect(readPwaDomain(false, { protocol: 'chrome-extension:', hostname: 'extension' })).toBeNull();
        expect(readPwaDomain(false, null)).toBeNull();
    });

    it('previews a detached local diagnostic snapshot and erases it on demand', () => {
        clearDiagnostics();
        const component = createAbout();
        try {
            component.releaseVersion = '1.20.0';
            recordDiagnostic('rpc-network-failed');
            component.openDiagnosticReport();
            expect(component.report()?.events.map(event => event.code)).toEqual(['rpc-network-failed']);
            expect(component.reportText()).toContain('rpc-network-failed');
            recordDiagnostic('ledger-timeout');
            expect(component.report()?.events.map(event => event.code)).toEqual(['rpc-network-failed']);
            component.closeDiagnosticReport();
            expect(component.report()).toBeNull();
            expect(component.reportText()).toBe('');
            component.openDiagnosticReport();
            expect(component.report()?.events.map(event => event.code)).toEqual(['rpc-network-failed', 'ledger-timeout']);
            component.eraseDiagnostics();
            expect(component.report()?.events.map(event => event.code)).toEqual([]);
            expect(component.reportText()).not.toContain('rpc-network-failed');
            expect(component.reportText()).not.toContain('ledger-timeout');
            expect(component.diagnosticsErased()).toBe(true);
            expect(component.githubIssueUrl()).not.toBeNull();
            component.closeDiagnosticReport();
            expect(component.diagnosticsErased()).toBe(false);
        } finally {
            component.ngOnDestroy();
            clearDiagnostics();
        }
    });

    it('opens only the reviewed report on an explicit GitHub action', () => {
        clearDiagnostics();
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const component = createAbout();
        try {
            component.openDiagnosticIssue();
            expect(open).not.toHaveBeenCalled();
            recordDiagnostic('rpc-network-failed');
            component.openDiagnosticReport();
            recordDiagnostic('ledger-timeout');
            expect(open).not.toHaveBeenCalled();
            component.openDiagnosticIssue();
            expect(open).toHaveBeenCalledWith(component.githubIssueUrl(), '_blank', 'noopener,noreferrer');
            const body = new URL(component.githubIssueUrl()!).searchParams.get('body');
            expect(body).toContain(component.reportText());
            expect(body).not.toContain('ledger-timeout');
            for (let i = 0; i < 2000; i++) recordDiagnostic('ledger-timeout');
            component.openDiagnosticReport();
            expect(component.githubIssueUrl()).toBeNull();
            component.openDiagnosticIssue();
            expect(open).toHaveBeenLastCalledWith('https://github.com/twister65/Nault/issues/new?template=bug_report.md', '_blank', 'noopener,noreferrer');
        } finally {
            component.ngOnDestroy();
            open.mockRestore();
            clearDiagnostics();
        }
    });

    it('checks Electron on Desktop and exposes all three status states', async () => {
        const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
            new Response(JSON.stringify({ tag_name: 'v45.7.0', draft: false, prerelease: false })));
        const component = createAbout();
        Object.defineProperty(component, 'isDesktop', { value: true });
        component.frameworkVersion = '45.7.0';
        try {
            expect(versionStatus(component.frameworkVersion, component.latestFramework())).toBe('unverified');
            await (component as any).checkLatestVersions();
            expect(request).toHaveBeenCalledTimes(1);
            expect(request).toHaveBeenCalledWith('https://api.github.com/repos/electron/electron/releases/latest',
                expect.objectContaining({ credentials: 'omit' }));
            expect(component.latestAngular()).toBeNull();
            expect(versionStatus(component.frameworkVersion, component.latestFramework())).toBe('latest');
            component.latestElectron.set('45.8.0');
            expect(versionStatus(component.frameworkVersion, component.latestFramework())).toBe('not-latest');
            component.latestElectron.set(null);
            expect(versionStatus(component.frameworkVersion, component.latestFramework())).toBe('unverified');
        } finally {
            component.ngOnDestroy();
            request.mockRestore();
        }
    });

    it('can render About immediately and update version indicators without fetching build metadata', async () => {
        const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
            new Response(JSON.stringify({
                tag_name: String(input).includes('angular/angular') ? 'v' + VERSION.full :
                    String(input).includes('electron/electron') ? 'v45.7.0' : 'v1.20.0',
                draft: false, prerelease: false
            })));
        const component = createAbout();
        try {
            expect(() => component.ngOnInit()).not.toThrow();
            expect(component.latestNault()).toBeNull();
            expect(component.latestAngular()).toBeNull();
            expect(component.latestElectron()).toBeNull();
            if (component.isDesktop && component.frameworkVersion) {
                await vi.waitFor(() => expect(component.latestElectron()).toBe('45.7.0'));
            }
            if (!component.isDesktop && component.frameworkVersion) {
                await vi.waitFor(() => expect(component.latestAngular()).toBe(VERSION.full));
            }
            if (component.releaseVersion) {
                await vi.waitFor(() => expect(component.latestNault()).toBe('1.20.0'));
            }
            expect(request.mock.calls.map(([url]) => url)).toEqual([
                ...(component.releaseVersion ? ['https://api.github.com/repos/twister65/Nault/releases/latest'] : []),
                ...(component.frameworkVersion ? [component.isDesktop
                    ? 'https://api.github.com/repos/electron/electron/releases/latest'
                    : 'https://api.github.com/repos/angular/angular/releases/latest'] : [])
            ]);
            expect(component.applicationTypeKey).toBe(component.isDesktop ? 'about-nault.platform-desktop' : 'about-nault.platform-pwa');
            expect(component.pwaDomain).toBe(component.isDesktop ? null : readPwaDomain(false, window.location));
            if (component.releaseVersion !== null) {
                expect(component.releaseVersion).toMatch(/^\d+\.\d+\.\d+/);
            }
            expect(component.releaseUrl).toBe(readReleaseUrl(component.releaseVersion));
            expect(component.frameworkUrl).toBe(readFrameworkUrl(component.isDesktop, component.frameworkVersion));
            if (component.commitShort !== null) {
                expect(component.commitShort).toMatch(/^[0-9a-f]{7}$/);
                expect(component.commitUrl).toContain('/commit/');
            }
            else {
                expect(component.commitUrl).toBeNull();
            }
        } finally {
            component.ngOnDestroy();
            request.mockRestore();
        }
    });
});
