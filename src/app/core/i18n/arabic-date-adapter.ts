import { Injectable, Provider } from '@angular/core';
import { DateAdapter, MAT_DATE_FORMATS, MAT_NATIVE_DATE_FORMATS, NativeDateAdapter } from '@angular/material/core';

// RLM, LRM and ALM: Intl adds them to Arabic dates ("16‏/12‏/2026"); inside an input they reorder
// the digits and slashes to "162026/12/".
const BIDI_MARKS = /[‎‏؜]/g;
const DAY_MONTH_YEAR = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const YEAR_MONTH_DAY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits → 0-9. */
function toLatinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

/**
 * NativeDateAdapter with two fixes for the Arabic locale:
 * - formatted dates lose the invisible bidi marks, so a date input shows 16/12/2026;
 * - typed dates are read as day/month/year (or ISO year-month-day) instead of Date.parse's
 *   US month/day order, and impossible dates (31/2) are invalid instead of rolling over.
 */
@Injectable()
export class ArabicDateAdapter extends NativeDateAdapter {
  override format(date: Date, displayFormat: object): string {
    return super.format(date, displayFormat).replace(BIDI_MARKS, '');
  }

  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value !== 'string') return super.parse(value, parseFormat);
    const text = toLatinDigits(value).replace(BIDI_MARKS, '').trim();
    if (!text) return null;
    const dmy = DAY_MONTH_YEAR.exec(text);
    if (dmy) return this.build(+dmy[3], +dmy[2], +dmy[1]);
    const iso = YEAR_MONTH_DAY.exec(text);
    if (iso) return this.build(+iso[1], +iso[2], +iso[3]);
    return this.invalid();
  }

  private build(year: number, month: number, day: number): Date {
    if (month < 1 || month > 12 || day < 1) return this.invalid();
    if (day > this.getNumDaysInMonth(this.createDate(year, month - 1, 1))) return this.invalid();
    return this.createDate(year, month - 1, day);
  }
}

/** Replaces provideNativeDateAdapter() app-wide. */
export function provideArabicDateAdapter(): Provider[] {
  return [
    { provide: DateAdapter, useClass: ArabicDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: MAT_NATIVE_DATE_FORMATS },
  ];
}
