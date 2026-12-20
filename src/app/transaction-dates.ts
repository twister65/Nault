// Reuse formatters across history rows. Keep the device time zone and the
// existing 24-hour clock, even when the wallet language differs from the OS.
export function transactionDates(locale: string, now = new Date()) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'medium', hourCycle: 'h23' });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const todayKey = date.format(now);
  const yesterdayKey = date.format(yesterday);
  const label = (offset: number) => {
    const text = relative.format(offset, 'day');
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };
  const todayLabel = label(0);
  const yesterdayLabel = label(-1);

  return {
    date: date.format,
    time: time.format,
    heading(day: string) {
      if (day === todayKey) return todayLabel;
      if (day === yesterdayKey) return yesterdayLabel;
      return day;
    },
  };
}
