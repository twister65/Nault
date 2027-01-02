import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
    name: 'amountsplit',
    standalone: false
})
export class AmountSplitPipe implements PipeTransform {
  transform(input: string, idx: number, language = 'en'): string {
    const splitAmount = input.split('.')[idx];

    if (idx === 0) {
      // Integer
      return splitAmount.replace('BTC ', '');
    }

    // Fractional

    if (splitAmount == null) {
      return '';
    }

    const fractionalAmount = splitAmount.replace(/0+$/g, '');

    if (fractionalAmount === '') {
      return '';
    }

    // Only localize the separator of the already formatted display string.
    // Do not parse the amount or change its digits, rounding or raw value.
    let separator = '.';
    try {
      separator = new Intl.NumberFormat(language || 'en').formatToParts(1.1)
        .find(part => part.type === 'decimal')?.value ?? '.';
    } catch {
      // Invalid locale: use the existing English presentation.
    }
    return separator + fractionalAmount;
  }
}
