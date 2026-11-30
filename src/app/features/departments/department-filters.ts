import { DepartmentWorkFilter } from '@domain/departments/department.models';
import { STATUS_CATEGORIES, StatusCategory } from '@domain/workflow/workflow.models';
import { addDays, monthRange } from '@shared/util/org-date';

export type DepartmentPeriod = 'all' | 'last30' | 'next30' | 'month' | 'custom';

export const DEPARTMENT_PERIOD_LABELS: Readonly<Record<DepartmentPeriod, string>> = {
  all: 'كل الفترات',
  last30: 'آخر 30 يومًا',
  next30: 'الـ 30 يومًا القادمة',
  month: 'هذا الشهر',
  custom: 'مخصص (من – إلى)',
};

/** What the dashboard and the archive of a department are filtered by (kept in the query string). */
export interface DepartmentFilters {
  readonly projectId: string;
  readonly assigneeId: string;
  readonly category: StatusCategory | '';
  readonly period: DepartmentPeriod;
  /** ISO dates, used when `period === 'custom'`. */
  readonly from: string;
  readonly to: string;
  /** Archive only. */
  readonly search: string;
  /** Archive only: archived work items are included unless hidden. */
  readonly hideArchived: boolean;
}

export const DEFAULT_DEPARTMENT_FILTERS: DepartmentFilters = {
  projectId: '',
  assigneeId: '',
  category: '',
  period: 'all',
  from: '',
  to: '',
  search: '',
  hideArchived: false,
};

/** Resolves a period preset to org-zone calendar bounds; `undefined` = unbounded. */
export function resolveDepartmentPeriod(
  f: Pick<DepartmentFilters, 'period' | 'from' | 'to'>,
  today: string,
): { from?: string; to?: string } {
  switch (f.period) {
    case 'last30':
      return { from: addDays(today, -30), to: today };
    case 'next30':
      return { from: today, to: addDays(today, 30) };
    case 'month':
      return monthRange(today);
    case 'custom':
      return { from: f.from || undefined, to: f.to || undefined };
    default:
      return {};
  }
}

/** A custom period that ends before it starts: the server refuses it, so nothing is asked for. */
export function isInvalidRange(f: Pick<DepartmentFilters, 'period' | 'from' | 'to'>): boolean {
  return f.period === 'custom' && !!f.from && !!f.to && f.from > f.to;
}

export function toDepartmentWorkFilter(f: DepartmentFilters, today: string): DepartmentWorkFilter {
  return {
    projectId: f.projectId || undefined,
    assigneeId: f.assigneeId || undefined,
    statusCategory: f.category ? [f.category] : undefined,
    ...resolveDepartmentPeriod(f, today),
  };
}

/** True when something the dashboard and the archive share narrows the result. */
export function hasWorkFilters(f: DepartmentFilters): boolean {
  return !!(f.projectId || f.assigneeId || f.category || f.period !== 'all');
}

const PERIODS: readonly DepartmentPeriod[] = ['last30', 'next30', 'month', 'custom'];

const isoDate = (value: string | null): string =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';

export function departmentFiltersFromQuery(get: (key: string) => string | null): DepartmentFilters {
  const period = get('period');
  const category = get('category');
  return {
    projectId: get('project') ?? '',
    assigneeId: get('assignee') ?? '',
    category: STATUS_CATEGORIES.find((c) => c === category) ?? '',
    period: PERIODS.find((p) => p === period) ?? 'all',
    from: isoDate(get('from')),
    to: isoDate(get('to')),
    search: get('q') ?? '',
    hideArchived: get('archived') === 'false',
  };
}

/** `null` removes a parameter when the query is merged into the current one. */
export function departmentFiltersToQuery(f: DepartmentFilters): Record<string, string | null> {
  const custom = f.period === 'custom';
  return {
    project: f.projectId || null,
    assignee: f.assigneeId || null,
    category: f.category || null,
    period: f.period === 'all' ? null : f.period,
    from: custom && f.from ? f.from : null,
    to: custom && f.to ? f.to : null,
    q: f.search || null,
    archived: f.hideArchived ? 'false' : null,
  };
}
