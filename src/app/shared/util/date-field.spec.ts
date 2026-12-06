import { describe, expect, it } from 'vitest';
import { dateToIso, isoToDate } from './date-field';

describe('date-field helpers', () => {
  it('builds a local date from the y/m/d parts', () => {
    const d = isoToDate('2026-03-09');
    expect(d).not.toBeNull();
    expect([d!.getFullYear(), d!.getMonth(), d!.getDate(), d!.getHours()]).toEqual([2026, 2, 9, 0]);
  });

  it('round-trips without a time-zone shift, including around DST and year edges', () => {
    for (const iso of ['2026-01-01', '2026-03-29', '2026-10-25', '2026-12-31', '2024-02-29']) {
      expect(dateToIso(isoToDate(iso))).toBe(iso);
    }
  });

  it('uses the local date of a Date, not its UTC date', () => {
    expect(dateToIso(new Date(2026, 5, 15, 23, 59))).toBe('2026-06-15');
    expect(dateToIso(new Date(2026, 5, 15, 0, 0))).toBe('2026-06-15');
  });

  it('accepts an ISO timestamp by its date part', () => {
    expect(dateToIso(isoToDate('2026-06-15T22:30:00Z'))).toBe('2026-06-15');
  });

  it('returns null for empty or invalid input', () => {
    expect(isoToDate(null)).toBeNull();
    expect(isoToDate('')).toBeNull();
    expect(isoToDate('nope')).toBeNull();
    expect(isoToDate('2026-02-31')).toBeNull();
    expect(dateToIso(null)).toBeNull();
    expect(dateToIso(new Date('x'))).toBeNull();
  });
});
