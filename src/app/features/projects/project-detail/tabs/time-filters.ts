import { TimeEntryQuery } from '@domain/time/time.models';

/** What the «الوقت» tab of a project filters by; dates are `yyyy-MM-dd` or `null`. */
export interface ProjectTimeFilters {
  readonly userId: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

export const EMPTY_TIME_FILTERS: ProjectTimeFilters = { userId: null, from: null, to: null };

/** A period that ends before it starts is refused before asking the server. */
export function timeRangeProblem(filters: ProjectTimeFilters): string | null {
  return filters.from && filters.to && filters.to < filters.from ? 'تاريخ النهاية قبل تاريخ البداية' : null;
}

/** The `GET /time-entries` query of one page of a project's time. */
export function projectTimeQuery(projectId: string, filters: ProjectTimeFilters, page: number, pageSize: number): TimeEntryQuery {
  return { projectId, userId: filters.userId || null, from: filters.from || null, to: filters.to || null, page, pageSize };
}

/** True when any filter is set (the screen offers «مسح الفلاتر»). */
export function hasTimeFilters(filters: ProjectTimeFilters): boolean {
  return !!(filters.userId || filters.from || filters.to);
}
