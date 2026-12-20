import { describe, expect, it } from 'vitest';
import { savedViewProblem } from './saved-view.models';

describe('saved view rules (R9)', () => {
  it('needs a name of at most 120 characters and a state under 16 KB', () => {
    expect(savedViewProblem('  ', {})).toBe('اسم العرض مطلوب');
    expect(savedViewProblem('x'.repeat(121), {})).toContain('120');
    expect(savedViewProblem('كبير', { search: 'x'.repeat(17_000) })).toContain('أكبر');
    expect(savedViewProblem('مفتوحة', { filters: {}, view: 'table' })).toBeNull();
  });
});
