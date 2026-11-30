import { inject, Injectable, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { ApiError, isApiError } from '@core/models/api-error.model';
import { DEFAULT_PAGE_SIZE, ListQuery, PagedResult } from '@core/models/entity.model';
import { EntityListStore } from '@core/state/entity-list.store';
import { DepartmentsApi } from '@domain/departments/department.api';
import { Department } from '@domain/departments/department.models';
import { loadTablePrefs } from '@shared/ui/data-table/data-table.models';

export const DEPARTMENTS_TABLE_ID = 'departments';

/** Paged department list; provided by the page so each visit owns its own query state. */
@Injectable()
export class DepartmentListStore extends EntityListStore<Department> {
  protected readonly api = inject(DepartmentsApi);

  /** The last failed load (status and trace id); only meaningful while `error()` is set. */
  readonly failure = signal<ApiError | null>(null);

  protected override initialQuery(): ListQuery<Department> {
    return {
      page: 1,
      pageSize: loadTablePrefs(DEPARTMENTS_TABLE_ID).pageSize ?? DEFAULT_PAGE_SIZE,
    };
  }

  protected override fetch(query: ListQuery<Department>): Observable<PagedResult<Department>> {
    return super
      .fetch(query)
      .pipe(tap({ error: (e: unknown) => this.failure.set(isApiError(e) ? e : null) }));
  }
}
