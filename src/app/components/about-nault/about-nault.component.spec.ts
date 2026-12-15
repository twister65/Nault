import { expect } from "vitest";
import { AboutNaultComponent, readBuildCommit, readBuildVersion, readPwaDomain, readFrameworkVersion, readReleaseUrl, readFrameworkUrl } from './about-nault.component';

import { VERSION } from '@angular/core';

describe('Nault build commit', () => {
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

    it('can render About without fetching a revision file or a network request', () => {
        const component = new AboutNaultComponent();
        expect(() => component.ngOnInit()).not.toThrow();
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
    });
});
