/**
 * App-wide formatting locale: Arabic text, Gregorian calendar, Latin (0-9) digits everywhere
 * so numbers in tables, dates and counters never mix digit systems.
 */
export const APP_LOCALE = 'ar-SA-u-ca-gregory-nu-latn';

/** Locale for number / relative-time formatting (no calendar needed). */
export const APP_NUMBER_LOCALE = 'ar-u-nu-latn';

const numberFmt = new Intl.NumberFormat(APP_NUMBER_LOCALE);

/** Grouped Latin-digit number: 1234567 -> "1,234,567". */
export function formatNumber(value: number): string {
  return Number.isFinite(value) ? numberFmt.format(value) : '—';
}
