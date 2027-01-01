import { expect } from 'vitest';
import { CurrencySymbolPipe } from './currency-symbol.pipe';

describe('CurrencySymbolPipe', () => {
  const pipe = new CurrencySymbolPipe();
  it('returns only the localized currency part, without decimal separators or spaces', () => {
    expect(pipe.transform('USD', 'fr')).toBe('$US');
    expect(pipe.transform('USD', 'en')).toBe('$');
    expect(pipe.transform('EUR', 'fr')).toBe('€');
    expect(pipe.transform('JPY', 'ja')).toBe('￥');
    expect(pipe.transform('BTC', 'fr')).toBe('BTC');
    expect(pipe.transform('', 'fr')).toBe('');
  });
});
