import { Pipe, PipeTransform } from '@angular/core';
import { currencyFormatter } from './fiat.pipe';

@Pipe({ name: 'currencySymbol', standalone: false })
export class CurrencySymbolPipe implements PipeTransform {
  transform(currency: string, language = 'en-US'): string {
    if (!currency) return '';
    return currencyFormatter(currency, language)?.formatToParts(0)
      .find(part => part.type === 'currency')?.value ?? '';
  }
}
