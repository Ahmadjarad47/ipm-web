/** The four phrase shapes Arabic needs for a counted noun. */
export interface PluralForms {
  /** Exactly 1, used as-is (it already contains the number, e.g. "طلب واحد"). */
  readonly one: string;
  /** Exactly 2, used as-is (e.g. "طلبان"). */
  readonly two: string;
  /** Noun after 3–10 (and 103–110…), e.g. "طلبات". */
  readonly few: string;
  /** Noun after 11+ and round hundreds, e.g. "طلبًا". */
  readonly many: string;
  /** Optional phrase for 0 (e.g. "لا توجد طلبات"); defaults to `0 ${many}`. */
  readonly zero?: string;
}

/**
 * Full Arabic counted phrase, number included where the grammar needs it:
 *
 *   pluralAr(0, f)  -> f.zero ?? "0 طلبًا"
 *   pluralAr(1, f)  -> "طلب واحد"      (f.one)
 *   pluralAr(2, f)  -> "طلبان"          (f.two)
 *   pluralAr(3, f)  -> "3 طلبات"        (few)
 *   pluralAr(11, f) -> "11 طلبًا"       (many)
 *
 * Numbers use Latin digits like the rest of the app. Limitation: only exact 1 and 2 get the singular/dual
 * form, so 101, 102, 201... use the "many" form (common in practice, not strict literary grammar). 3–10 is decided on `n % 100`, so 103 is "few" too.
 */
export function pluralAr(n: number, forms: PluralForms): string {
  if (n === 0) return forms.zero ?? `0 ${forms.many}`;
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  const r = n % 100;
  if (Number.isInteger(n) && n > 0 && r >= 3 && r <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}
