import { Pipe, PipeTransform } from '@angular/core';

// Locale belongs to the selected application language, not the browser or
// Angular's initial LOCALE_ID. Keep currency formatting and symbols together.
export function currencyFormatter(currency: string, language: string): Intl.NumberFormat | null {
  const code = currency.toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  const options: Intl.NumberFormatOptions = {
    style: 'currency', currency: code,
    currencyDisplay: code === 'BTC' ? 'code' : 'symbol',
    ...(code === 'BTC' ? { minimumFractionDigits: 6, maximumFractionDigits: 6 } : {}),
  };
  try {
    return new Intl.NumberFormat(language || 'en-US', options);
  } catch {
    return new Intl.NumberFormat('en-US', options);
  }
}

@Pipe({ name: 'fiat', standalone: false })
export class FiatPipe implements PipeTransform {
  transform(value: number | string | null | undefined, currency = 'USD', language = 'en-US'): string {
    if (value == null || (typeof value === 'string' && !value.trim()) || !currency) return '';
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    return currencyFormatter(currency, language)?.format(number) ?? '';
  }
}
