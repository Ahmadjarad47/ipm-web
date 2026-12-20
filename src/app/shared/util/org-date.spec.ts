import { describe, expect, it } from 'vitest';
import { addDays, isPastDue, monthRange, orgDateOf, orgToday, orgTimeOf, orgWallTimeToIso } from './org-date';

describe('org-date', () => {
  it('uses the org zone, not UTC, to decide today', () => {
    const at = new Date('2026-03-10T22:30:00Z');
    expect(orgToday('UTC', at)).toBe('2026-03-10');
    expect(orgToday('Asia/Riyadh', at)).toBe('2026-03-11'); // UTC+3
    expect(orgToday('America/Los_Angeles', at)).toBe('2026-03-10');
  });

  it('handles the DST switch (US spring forward 2026-03-08)', () => {
    // 07:30Z is 23:30 PST the day before; 08:30Z is 00:30 PST/01:30 PDT still 3-8 in LA.
    expect(orgDateOf('America/Los_Angeles', '2026-03-08T07:30:00Z')).toBe('2026-03-07');
    expect(orgDateOf('America/Los_Angeles', '2026-03-08T08:30:00Z')).toBe('2026-03-08');
    // 06:59Z on the 9th is 23:59 PDT (UTC-7) on the 8th; 07:00Z is the 9th.
    expect(orgDateOf('America/Los_Angeles', '2026-03-09T06:59:00Z')).toBe('2026-03-08');
    expect(orgDateOf('America/Los_Angeles', '2026-03-09T07:00:00Z')).toBe('2026-03-09');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('computes month ranges incl. leap February', () => {
    expect(monthRange('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-11-18')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('flags overdue by org date', () => {
    const now = new Date('2026-03-10T22:30:00Z');
    expect(isPastDue('2026-03-10', 'Asia/Riyadh', now)).toBe(true);
    expect(isPastDue('2026-03-10', 'UTC', now)).toBe(false);
    expect(isPastDue(null, 'UTC', now)).toBe(false);
  });
});

describe('org wall-clock time', () => {
  it('turns a date and time typed in the org zone into the UTC instant, and back', () => {
    expect(orgWallTimeToIso('2026-12-21', '10:30', 'Asia/Riyadh')).toBe('2026-12-21T07:30:00.000Z');
    expect(orgWallTimeToIso('2026-12-21', '01:00', 'Asia/Riyadh')).toBe('2026-12-20T22:00:00.000Z');
    expect(orgTimeOf('Asia/Riyadh', '2026-12-21T07:30:00Z')).toBe('10:30');
  });

  it('follows daylight saving in zones that have it', () => {
    expect(orgWallTimeToIso('2026-07-01', '09:00', 'America/Los_Angeles')).toBe('2026-07-01T16:00:00.000Z');
    expect(orgWallTimeToIso('2026-01-15', '09:00', 'America/Los_Angeles')).toBe('2026-01-15T17:00:00.000Z');
  });

  it('refuses a malformed date or time', () => {
    expect(orgWallTimeToIso('2026-12-21', '25:00', 'UTC')).toBeNull();
    expect(orgWallTimeToIso('21/12/2026', '10:00', 'UTC')).toBeNull();
    expect(orgWallTimeToIso('2026-12-21', '', 'UTC')).toBeNull();
  });
});
