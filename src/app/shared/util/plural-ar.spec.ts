import { describe, expect, it } from 'vitest';
import { pluralAr } from './plural-ar';

const forms = { one: 'طلب واحد', two: 'طلبان', few: 'طلبات', many: 'طلبًا' };

describe('pluralAr', () => {
  it('uses the zero form, or falls back to the many form', () => {
    expect(pluralAr(0, forms)).toBe('0 طلبًا');
    expect(pluralAr(0, { ...forms, zero: 'لا توجد طلبات' })).toBe('لا توجد طلبات');
  });

  it('uses the one and two forms as-is', () => {
    expect(pluralAr(1, forms)).toBe('طلب واحد');
    expect(pluralAr(2, forms)).toBe('طلبان');
  });

  it('uses the few form for 3 to 10', () => {
    expect(pluralAr(3, forms)).toBe('3 طلبات');
    expect(pluralAr(10, forms)).toBe('10 طلبات');
  });

  it('uses the many form from 11 up, including round hundreds', () => {
    expect(pluralAr(11, forms)).toBe('11 طلبًا');
    expect(pluralAr(99, forms)).toBe('99 طلبًا');
    expect(pluralAr(100, forms)).toBe('100 طلبًا');
  });

  it('decides on the last two digits for larger numbers', () => {
    expect(pluralAr(103, forms)).toBe('103 طلبات');
    expect(pluralAr(110, forms)).toBe('110 طلبات');
    expect(pluralAr(111, forms)).toBe('111 طلبًا');
  });
});
