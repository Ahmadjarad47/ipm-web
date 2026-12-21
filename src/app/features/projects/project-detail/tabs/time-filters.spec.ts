import { describe, expect, it } from 'vitest';
import { EMPTY_TIME_FILTERS, hasTimeFilters, projectTimeQuery, timeRangeProblem } from './time-filters';

describe('project time filters', () => {
  it('builds the query of a page, leaving empty filters out', () => {
    expect(projectTimeQuery('p1', EMPTY_TIME_FILTERS, 1, 20)).toEqual({ projectId: 'p1', userId: null, from: null, to: null, page: 1, pageSize: 20 });
    expect(projectTimeQuery('p1', { userId: 'u1', from: '2026-12-01', to: '2026-12-31' }, 3, 50)).toEqual({
      projectId: 'p1', userId: 'u1', from: '2026-12-01', to: '2026-12-31', page: 3, pageSize: 50,
    });
  });

  it('refuses a period that ends before it starts', () => {
    expect(timeRangeProblem({ userId: null, from: '2026-12-10', to: '2026-12-01' })).toBe('تاريخ النهاية قبل تاريخ البداية');
    expect(timeRangeProblem({ userId: null, from: '2026-12-10', to: '2026-12-10' })).toBeNull();
    expect(timeRangeProblem({ userId: null, from: '2026-12-10', to: null })).toBeNull();
  });

  it('knows when a filter is set', () => {
    expect(hasTimeFilters(EMPTY_TIME_FILTERS)).toBe(false);
    expect(hasTimeFilters({ ...EMPTY_TIME_FILTERS, to: '2026-12-01' })).toBe(true);
  });
});
