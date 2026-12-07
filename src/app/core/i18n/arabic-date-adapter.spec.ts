import { TestBed } from '@angular/core/testing';
import { DateAdapter, MAT_DATE_LOCALE } from '@angular/material/core';
import { describe, expect, it, beforeEach } from 'vitest';
import { ArabicDateAdapter } from './arabic-date-adapter';

describe('ArabicDateAdapter', () => {
  let adapter: DateAdapter<Date>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: MAT_DATE_LOCALE, useValue: 'ar-u-nu-latn' }, { provide: DateAdapter, useClass: ArabicDateAdapter }],
    });
    adapter = TestBed.inject(DateAdapter);
  });

  const ymd = (d: Date | null) => (d && adapter.isValid(d) ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : d);

  it('formats input dates without invisible bidi marks', () => {
    const text = adapter.format(new Date(2026, 11, 16), { year: 'numeric', month: 'numeric', day: 'numeric' });
    expect(text).not.toMatch(/[‎‏؜]/);
    expect(text).toBe('16/12/2026');
  });

  it('reads typed dates as day/month/year', () => {
    expect(ymd(adapter.parse('16/12/2026', null))).toEqual([2026, 12, 16]);
    expect(ymd(adapter.parse('3/1/2027', null))).toEqual([2027, 1, 3]);
    expect(ymd(adapter.parse('3-1-2027', null))).toEqual([2027, 1, 3]);
  });

  it('reads ISO year-month-day and Arabic-Indic digits', () => {
    expect(ymd(adapter.parse('2026-12-16', null))).toEqual([2026, 12, 16]);
    expect(ymd(adapter.parse('١٦/١٢/٢٠٢٦', null))).toEqual([2026, 12, 16]);
  });

  it('reads back what it formats, marks included', () => {
    expect(ymd(adapter.parse('16‏/12‏/2026', null))).toEqual([2026, 12, 16]);
  });

  it('returns null for empty text and an invalid date for nonsense or impossible dates', () => {
    expect(adapter.parse('  ', null)).toBeNull();
    for (const text of ['abc', '31/2/2026', '16/13/2026', '12/16']) {
      const d = adapter.parse(text, null);
      expect(d && adapter.isValid(d)).toBe(false);
    }
  });
});
