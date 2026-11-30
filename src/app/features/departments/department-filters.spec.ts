import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEPARTMENT_FILTERS,
  DepartmentFilters,
  departmentFiltersFromQuery,
  departmentFiltersToQuery,
  hasWorkFilters,
  isInvalidRange,
  toDepartmentWorkFilter,
} from './department-filters';

const filters = (change: Partial<DepartmentFilters>): DepartmentFilters => ({
  ...DEFAULT_DEPARTMENT_FILTERS,
  ...change,
});

describe('department filters', () => {
  it('round-trips through the query string', () => {
    const f = filters({
      projectId: 'p1',
      assigneeId: 'u1',
      category: 'blocked',
      period: 'custom',
      from: '2026-01-01',
      to: '2026-01-31',
      search: 'ERP',
      hideArchived: true,
    });
    const query = departmentFiltersToQuery(f);
    expect(departmentFiltersFromQuery((k) => query[k])).toEqual(f);
  });

  it('writes no parameter for a default value and ignores unknown values', () => {
    expect(
      Object.values(departmentFiltersToQuery(DEFAULT_DEPARTMENT_FILTERS)).every((v) => v === null),
    ).toBe(true);
    const bad: Record<string, string> = { category: 'x', period: 'year', from: 'yesterday' };
    expect(departmentFiltersFromQuery((k) => bad[k] ?? null)).toEqual(DEFAULT_DEPARTMENT_FILTERS);
  });

  it('turns period presets into inclusive calendar bounds', () => {
    const today = '2026-02-10';
    expect(toDepartmentWorkFilter(filters({ period: 'month' }), today)).toMatchObject({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(toDepartmentWorkFilter(filters({ period: 'last30' }), today)).toMatchObject({
      from: '2026-01-11',
      to: today,
    });
    const stale = toDepartmentWorkFilter(filters({ from: '2026-01-01' }), today);
    expect(stale.from).toBeUndefined();
  });

  it('sends the category as a list and leaves the archive-only filters out', () => {
    const sent = toDepartmentWorkFilter(
      filters({ category: 'done', search: 'x', hideArchived: true }),
      '2026-02-10',
    );
    expect(sent).toEqual({ statusCategory: ['done'] });
  });

  it('flags a custom period that ends before it starts', () => {
    const backwards = { period: 'custom', from: '2026-02-02', to: '2026-02-01' } as const;
    expect(isInvalidRange(backwards)).toBe(true);
    expect(isInvalidRange({ ...backwards, to: '2026-02-02' })).toBe(false);
    expect(isInvalidRange({ ...backwards, period: 'all' })).toBe(false);
  });

  it('does not count the archive-only filters as shared filters', () => {
    expect(hasWorkFilters(filters({ search: 'x', hideArchived: true }))).toBe(false);
    expect(hasWorkFilters(filters({ assigneeId: 'u1' }))).toBe(true);
  });
});
