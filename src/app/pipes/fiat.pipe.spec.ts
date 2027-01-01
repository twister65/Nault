import { expect } from 'vitest';
import { FiatPipe } from './fiat.pipe';

describe('FiatPipe', () => {
  const pipe = new FiatPipe();
  it('uses the selected language independently of the currency', () => {
    expect(pipe.transform(9.59, 'EUR', 'fr')).toBe('9,59\u00a0€');
    expect(pipe.transform(9.59, 'EUR', 'en')).toBe('€9.59');
    expect(pipe.transform(1234.56, 'EUR', 'fr')).toBe('1\u202f234,56\u00a0€');
    expect(pipe.transform(1234.56, 'EUR', 'de')).toBe('1.234,56\u00a0€');
    expect(pipe.transform(9.59, 'USD', 'fr')).toBe('9,59\u00a0$US');
    expect(pipe.transform(9.59, 'USD', 'en')).toBe('$9.59');
    expect(pipe.transform(1234.56, 'JPY', 'ja')).toBe('￥1,235');
  });
  it('keeps currency-specific precision and handles zero, strings and negative values', () => {
    expect(pipe.transform(9.5, 'EUR', 'fr')).toBe('9,50\u00a0€');
    expect(pipe.transform(0, 'EUR', 'fr')).toBe('0,00\u00a0€');
    expect(pipe.transform('-9.59', 'EUR', 'fr')).toBe('-9,59\u00a0€');
    expect(pipe.transform(0.000019, 'BTC', 'fr')).toBe('0,000019\u00a0BTC');
    expect(pipe.transform(0.000019, 'BTC', 'en')).toBe('BTC\u00a00.000019');
  });
  it('formats all 14 language choices with the browser locale rules', () => {
    for (const language of ['en', 'fr', 'es', 'de', 'zh-Hant', 'nb', 'da', 'nl', 'fi', 'pt-BR', 'it', 'ja', 'ko', 'zh-Hans']) {
      for (const currency of ['EUR', 'USD', 'JPY', 'CHF', 'CNY', 'BRL']) {
        expect(pipe.transform(1234.56, currency, language)).toBe(new Intl.NumberFormat(language, { style: 'currency', currency }).format(1234.56));
      }
    }
  });
  it('does not display absent, invalid or disabled conversions', () => {
    expect(pipe.transform(9.59, '', 'fr')).toBe('');
    expect(pipe.transform(null, 'EUR', 'fr')).toBe('');
    expect(pipe.transform('', 'EUR', 'fr')).toBe('');
    expect(pipe.transform(NaN, 'EUR', 'fr')).toBe('');
    expect(pipe.transform(Infinity, 'EUR', 'fr')).toBe('');
    expect(pipe.transform(9.59, 'INVALID', 'fr')).toBe('');
    expect(pipe.transform(9.59, 'EUR', 'not_a_locale')).toBe('€9.59');
  });
});
