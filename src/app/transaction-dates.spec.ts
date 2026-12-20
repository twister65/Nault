import { expect, it } from 'vitest';
import { transactionDates } from './transaction-dates';

it('uses the wallet locale and local calendar days across a year boundary', () => {
  const now = new Date(2026, 0, 1, 0, 15, 30);
  const fr = transactionDates('fr', now);
  expect(fr.heading(fr.date(now))).toMatch(/^Aujourd['’]hui$/);
  expect(fr.heading(fr.date(new Date(2025, 11, 31, 23)))).toBe('Hier');
  const past = new Date(2025, 6, 14, 14, 5, 9);
  expect(fr.heading(fr.date(past))).toBe('14 juil. 2025');
  expect(fr.time(past)).toBe('14:05:09');
  expect(transactionDates('en', now).date(past)).toBe('Jul 14, 2025');
});
