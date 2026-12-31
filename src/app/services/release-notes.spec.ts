import { expect, vi } from "vitest";
import { localizedReleaseNotes, pendingReleaseNotes, rememberReleaseNotes } from './release-notes';

describe('Release notes', () => {
    let store: Storage;
    const settings = 'test-settings';
    const marker = 'nault-release-notes-acknowledged';
    beforeEach(() => {
        const values = new Map<string, string>();
        store = {
            get length() { return values.size; },
            clear: () => values.clear(),
            getItem: key => values.get(key) ?? null,
            key: index => [...values.keys()][index] ?? null,
            removeItem: key => { values.delete(key); },
            setItem: (key, value) => { values.set(key, value); }
        };
    });

    it('establishes a baseline for a new installation', () => {
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBeNull();
        expect(store.getItem(marker)).toBe('1.19.9');
    });

    it('shows the installed update until acknowledged, including migration', () => {
        store.setItem(settings, '{}');
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBe('1.19.9');
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBe('1.19.9');
        rememberReleaseNotes('1.19.9', store);
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBeNull();
    });

    it('detects an upgrade without requiring a network or updater event', () => {
        store.setItem(marker, '1.19.8');
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBe('1.19.9');
    });

    it('does not show notes on downgrade, same version, or unrecognized builds', () => {
        store.setItem(marker, '1.20.0');
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBeNull();
        rememberReleaseNotes('1.19.9', store);
        expect(store.getItem(marker)).toBe('1.20.0');
        expect(pendingReleaseNotes('1.19.9-rc.1', settings, store)).toBeNull();
        expect(pendingReleaseNotes('9.9.9', settings, store)).toBeNull();
        expect(pendingReleaseNotes(null, settings, store)).toBeNull();
    });

    it('uses the selected language and safely falls back to English', () => {
        expect(localizedReleaseNotes('1.19.9', 'fr').understood).toBe('Compris');
        expect(localizedReleaseNotes('1.19.9', 'fr').summary).toContain('bascule');
        expect(localizedReleaseNotes('1.19.9', 'unknown').understood).toBe('Got it');
        expect(localizedReleaseNotes('1.19.9', '__proto__').understood).toBe('Got it');
    });

    it('uses the script-based Chinese release-note catalogs', () => {
        const simplified = localizedReleaseNotes('1.20.5', 'zh-Hans');
        const traditional = localizedReleaseNotes('1.20.5', 'zh-Hant');
        expect(simplified.summary).toBeTruthy();
        expect(traditional.summary).toBeTruthy();
        expect(simplified).not.toEqual(traditional);
        expect(simplified).not.toEqual(localizedReleaseNotes('1.20.5', 'en'));
        expect(traditional).not.toEqual(localizedReleaseNotes('1.20.5', 'en'));
    });

    it('shows the 1.20.0 localized summary after upgrading from 1.19.11', () => {
        store.setItem(marker, '1.19.11');
        expect(pendingReleaseNotes('1.20.0', settings, store)).toBe('1.20.0');
        expect(localizedReleaseNotes('1.20.0', 'fr').summary).toContain('QR code');
        expect(localizedReleaseNotes('1.20.0', 'en').summary).toContain('QR code');
        rememberReleaseNotes('1.20.0', store);
        expect(pendingReleaseNotes('1.20.0', settings, store)).toBeNull();
    });

    it('shows 1.20.1 until acknowledged after the upgrade from 1.20.0', () => {
        store.setItem(marker, '1.20.0');
        expect(pendingReleaseNotes('1.20.1', settings, store)).toBe('1.20.1');
        expect(localizedReleaseNotes('1.20.1', 'fr').summary).toContain('diagnostic local');
        expect(localizedReleaseNotes('1.20.1', 'en').summary).toContain('Bluetooth');
        rememberReleaseNotes('1.20.1', store);
        expect(pendingReleaseNotes('1.20.1', settings, store)).toBeNull();
    });

    it('explains the encryption upgrade once after updating from 1.20.1', () => {
        store.setItem(marker, '1.20.1');
        expect(pendingReleaseNotes('1.20.2', settings, store)).toBe('1.20.2');
        expect(localizedReleaseNotes('1.20.2', 'fr').summary).toContain('nouveau mot de passe');
        expect(localizedReleaseNotes('1.20.2', 'en').summary).toContain('new password');
        rememberReleaseNotes('1.20.2', store);
        expect(pendingReleaseNotes('1.20.2', settings, store)).toBeNull();
    });

    it('shows the desktop changes once after upgrading from 1.20.2', () => {
        store.setItem(marker, '1.20.2');
        expect(pendingReleaseNotes('1.20.3', settings, store)).toBe('1.20.3');
        expect(localizedReleaseNotes('1.20.3', 'fr').summary).toContain('logithèques');
        expect(localizedReleaseNotes('1.20.3', 'en').summary).toContain('Electron 45.8.2');
        rememberReleaseNotes('1.20.3', store);
        expect(pendingReleaseNotes('1.20.3', settings, store)).toBeNull();
    });

    it('shows the localized wallet guide update once after upgrading from 1.20.3', () => {
        store.setItem(marker, '1.20.3');
        expect(pendingReleaseNotes('1.20.4', settings, store)).toBe('1.20.4');
        expect(localizedReleaseNotes('1.20.4', 'en').summary).toContain('wallet assistant');
        expect(localizedReleaseNotes('1.20.4', 'fr').summary).toContain('assistant local');
        rememberReleaseNotes('1.20.4', store);
        expect(pendingReleaseNotes('1.20.4', settings, store)).toBeNull();
    });

    it('shows the QR and balance update once after upgrading from 1.20.4', () => {
        store.setItem(marker, '1.20.4');
        expect(pendingReleaseNotes('1.20.5', settings, store)).toBe('1.20.5');
        expect(localizedReleaseNotes('1.20.5', 'en').summary).toContain('balance card');
        expect(localizedReleaseNotes('1.20.5', 'fr').summary).toContain('caméra');
        rememberReleaseNotes('1.20.5', store);
        expect(pendingReleaseNotes('1.20.5', settings, store)).toBeNull();
    });

    it('never blocks startup or acknowledgment if storage throws', () => {
        vi.spyOn(store, 'getItem').mockImplementation(() => {
            throw new Error('Storage unavailable');
        });
        expect(pendingReleaseNotes('1.19.9', settings, store)).toBeNull();
        expect(() => rememberReleaseNotes('1.19.9', store)).not.toThrow();
    });
});
