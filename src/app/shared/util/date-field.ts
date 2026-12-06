/**
 * Bridges the app's ISO date strings (`YYYY-MM-DD`) and the `Date` objects Material's datepicker works with.
 * Both directions use the local calendar date (year / month / day parts), never a UTC conversion,
 * so a date never shifts by a day in time zones east or west of Greenwich.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** `'2026-03-09'` (or an ISO timestamp, whose date part is used) → local `Date` at 00:00; `null` when empty or invalid. */
export function isoToDate(value: string | null | undefined): Date | null {
  const match = typeof value === 'string' ? ISO_DATE.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  date.setFullYear(year); // years 0–99 would otherwise map to 1900–1999
  // Reject rollovers such as 2026-02-31.
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** Local `Date` → `'YYYY-MM-DD'`; `null` for `null` / an invalid date. */
export function dateToIso(value: Date | null | undefined): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
  return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}
