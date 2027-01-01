import { Pipe, PipeTransform } from '@angular/core';

// Read only the currency position from CLDR; never round or convert Nano amounts.
export function nanoSymbolFirst(language: string): boolean {
  try {
    const parts = new Intl.NumberFormat(language || 'en', { style: 'currency', currency: 'XNO' }).formatToParts(1);
    return parts.findIndex(part => part.type === 'currency') < parts.findIndex(part => part.type === 'integer');
  } catch {
    return true;
  }
}

@Pipe({ name: 'nanoSymbol', standalone: false })
export class NanoSymbolPipe implements PipeTransform {
  transform(language: string, side: 'before' | 'after'): string {
    const first = nanoSymbolFirst(language);
    return side === 'before' ? (first ? 'Ӿ' : '') : (first ? '' : '\u00a0Ӿ');
  }
}
