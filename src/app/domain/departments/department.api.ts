import { HttpParams } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { map, Observable, switchMap } from 'rxjs';
import { BaseApiService } from '@core/api/base-api.service';
import { asPage, toHttpParams } from '@core/api/query-params';
import { isApiError } from '@core/models/api-error.model';
import { Filters, ListQuery, PagedResult, UpdateDto } from '@core/models/entity.model';
import { LookupStore } from '@core/state/lookup.store';
import {
  Department,
  DepartmentArchiveQuery,
  DepartmentArchiveRow,
  DepartmentCreate,
  DepartmentMember,
  DepartmentMemberQuery,
  DepartmentStats,
  DepartmentWorkFilter,
} from './department.models';

/** A department as the API names it; the lookup and the list carry only part of it. */
interface ServerDepartment {
  readonly id: string;
  readonly name: string;
  readonly description?: string | null;
  readonly isActive: boolean;
  readonly isDefault: boolean;
  readonly activeMemberCount?: number;
  readonly version?: number;
  readonly createdAt?: string;
  readonly updatedAt?: string | null;
}

type ServerMember = Omit<DepartmentMember, 'id' | 'title' | 'active'> & {
  readonly title?: string | null;
  readonly isActive: boolean;
};

type ServerArchiveRow = Omit<DepartmentArchiveRow, 'id'>;

const toDepartment = (s: ServerDepartment): Department => ({
  id: s.id,
  name: s.name,
  description: s.description ?? '',
  active: s.isActive,
  isDefault: s.isDefault,
  activeMemberCount: s.activeMemberCount,
  version: s.version ?? 0,
  createdAt: s.createdAt ?? '',
  updatedAt: s.updatedAt ?? '',
});

const toMember = ({ isActive, title, ...s }: ServerMember): DepartmentMember => ({
  ...s,
  id: `${s.userId}:${s.from}`,
  title: title ?? '',
  active: isActive,
});

@Injectable({ providedIn: 'root' })
export class DepartmentsApi extends BaseApiService<Department, DepartmentCreate> {
  protected readonly resource = 'departments';

  override list(query: ListQuery<Department>): Observable<PagedResult<Department>> {
    return this.http
      .get<PagedResult<ServerDepartment>>(this.url, { params: this.toParams(query) })
      .pipe(map((page) => ({ ...page, items: page.items.map(toDepartment) })));
  }

  /** Every department by name, for pickers: the lookup any signed-in user may read. */
  override all(): Observable<readonly Department[]> {
    return this.http
      .get<readonly ServerDepartment[]>(`${this.url}/lookup`)
      .pipe(map((departments) => departments.map(toDepartment)));
  }

  override getById(id: string): Observable<Department> {
    return this.http.get<ServerDepartment>(this.recordUrl(id)).pipe(map(toDepartment));
  }

  override create(payload: DepartmentCreate): Observable<Department> {
    return this.http.post<ServerDepartment>(this.url, payload).pipe(map(toDepartment));
  }

  override update(id: string, payload: UpdateDto<Department>): Observable<Department> {
    // The base class hands back the PUT answer as the server wrote it.
    return super
      .update(id, payload)
      .pipe(map((saved) => toDepartment(saved as unknown as ServerDepartment)));
  }

  protected override toUpdateBody(merged: Department): unknown {
    return { name: merged.name, description: merged.description };
  }

  activate(id: string, version?: number): Observable<Department> {
    return this.setActive(id, 'activate', version);
  }

  /** Refused for the default department and while active users still belong to it. */
  deactivate(id: string, version?: number): Observable<Department> {
    return this.setActive(id, 'deactivate', version);
  }

  members(id: string, query: DepartmentMemberQuery): Observable<PagedResult<DepartmentMember>> {
    const params = new HttpParams()
      .set('includeFormer', query.includeFormer ?? false)
      .set('page', query.page)
      .set('pageSize', query.pageSize);
    return this.http
      .get<PagedResult<ServerMember>>(`${this.recordUrl(id)}/members`, { params })
      .pipe(map((page) => ({ ...page, items: page.items.map(toMember) })));
  }

  /** Every work item ever assigned to someone while they were in the department. */
  archive(
    id: string,
    query: DepartmentArchiveQuery,
  ): Observable<PagedResult<DepartmentArchiveRow>> {
    const { page, pageSize, search, sort, ...filters } = query;
    const params = toHttpParams<Record<string, unknown>>({
      page,
      pageSize,
      search,
      sort,
      filters: filters as Filters<Record<string, unknown>>,
    });
    return this.http
      .get<PagedResult<ServerArchiveRow>>(`${this.recordUrl(id)}/archive`, { params })
      .pipe(
        map((result) => ({
          ...asPage(result),
          items: result.items.map((row) => ({ ...row, id: row.workItemId })),
        })),
      );
  }

  /** Counts of the work currently assigned to the department. */
  stats(id: string, filter: DepartmentWorkFilter = {}): Observable<DepartmentStats> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filter) as [string, string | readonly string[]][]) {
      if (value?.length)
        params = params.set(key, typeof value === 'string' ? value : value.join(','));
    }
    return this.http.get<DepartmentStats>(`${this.recordUrl(id)}/stats`, { params });
  }

  private recordUrl(id: string): string {
    return `${this.url}/${encodeURIComponent(id)}`;
  }

  /** A list row carries no version: the current one is read first. The record is re-read afterwards. */
  private setActive(
    id: string,
    name: 'activate' | 'deactivate',
    version?: number,
  ): Observable<Department> {
    const call = (v: number) => this.action<{ version: number }, unknown>(id, name, { version: v });
    const sent = version
      ? call(version)
      : this.getById(id).pipe(switchMap((current) => call(current.version)));
    return sent.pipe(switchMap(() => this.getById(id)));
  }
}

@Injectable({ providedIn: 'root' })
export class DepartmentLookup extends LookupStore<Department> {
  protected readonly api = inject(DepartmentsApi);

  /** The trace id of the failed load, when there is one. */
  readonly correlationId = computed(() => {
    const error: unknown = this.error();
    // A resource wraps what is not an `Error` and keeps the original as `cause`.
    const cause = (error as { cause?: unknown } | undefined)?.cause ?? error;
    return isApiError(cause) ? (cause.correlationId ?? null) : null;
  });

  nameOf(id: string | null | undefined): string {
    return this.get(id)?.name ?? '—';
  }
}
