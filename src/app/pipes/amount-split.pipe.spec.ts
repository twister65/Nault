import { expect } from 'vitest';
import { AmountSplitPipe } from './amount-split.pipe';

describe('AmountSplitPipe', () => {
    const pipe = new AmountSplitPipe();

    it('localizes the fractional separator without changing the existing digits or precision', () => {
        for (const language of ['fr', 'pt-BR', 'de', 'es', 'it', 'da', 'nl', 'fi', 'nb']) {
            expect(pipe.transform('50.123456', 0, language)).toBe('50');
            expect(pipe.transform('50.123456', 1, language)).toBe(',123456');
            expect(pipe.transform('0.100000', 1, language)).toBe(',1');
        }
        for (const language of ['en', 'ja', 'ko', 'zh-Hans', 'zh-Hant']) {
            expect(pipe.transform('0.100000', 1, language)).toBe('.1');
        }
    });

    it('preserves leading fractional zeros, removes trailing zeros, and does not add a decimal to whole amounts', () => {
        expect(pipe.transform('0.000001', 1, 'pt-BR')).toBe(',000001');
        expect(pipe.transform('50.000000', 1, 'fr')).toBe('');
        expect(pipe.transform('50', 1, 'pt-BR')).toBe('');
        expect(pipe.transform('50.5', 1)).toBe('.5');
        expect(pipe.transform('50.5', 1, 'invalid_locale')).toBe('.5');
        expect(pipe.transform('BTC 50.5', 0, 'fr')).toBe('50');
    });
});
