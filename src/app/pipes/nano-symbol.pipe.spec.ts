import { expect } from 'vitest';
import { NanoSymbolPipe } from './nano-symbol.pipe';

describe('NanoSymbolPipe', () => {
    const pipe = new NanoSymbolPipe();
    const format = (lang: string) => pipe.transform(lang, 'before') + '50.5' + pipe.transform(lang, 'after');

    it('uses the selected language without changing the amount', () => {
        expect(format('en')).toBe('Ӿ50.5');
        expect(format('en-GB')).toBe('Ӿ50.5');
        expect(format('fr')).toBe('50.5\u00a0Ӿ');
        expect(format('de')).toBe('50.5\u00a0Ӿ');
        expect(format('ja')).toBe('Ӿ50.5');
        expect(format('zh-Hant')).toBe('Ӿ50.5');
    });

    it('falls back to English for invalid or empty locales', () => {
        expect(format('invalid_locale')).toBe('Ӿ50.5');
        expect(format('')).toBe('Ӿ50.5');
    });
});
