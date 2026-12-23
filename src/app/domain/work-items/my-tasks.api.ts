import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, forkJoin, map, Observable, throwError } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { AuthService } from '@core/auth/auth.service';
import { isNotAvailable } from '@core/models/api-error.model';
import { PagedResult } from '@core/models/entity.model';
import { ProjectsApi } from '@domain/projects/project.api';
import { SettingsStore } from '@domain/settings/settings.api';
import { StatusesApi } from '@domain/workflow/workflow.api';
import { orgToday } from '@shared/util/org-date';
import { composeMyTasks } from './my-tasks-compose';
import { Priority } from './work-item.models';
import { MyTaskItem, MyTasksState, MyTasksSummary } from './work-item.models';
import { toWorkItem, WorkItemsApi } from './work-item.api';

export interface MyTasksQuery {
  readonly state: MyTasksState;
  readonly projectId?: string;
  readonly priorities?: readonly Priority[];
  readonly q?: string;
  readonly page: number;
  readonly pageSize: number;
}

export interface MyTasks {
  readonly page: PagedResult<MyTaskItem>;
  readonly summary: MyTasksSummary;
}

/**
 * `GET /me/tasks`: the caller's own tasks across every project they can see (the caller is never a parameter).
 * A server without that route gets the same answer composed here from the work-item list filtered by assignee.
 */
@Injectable({ providedIn: 'root' })
export class MyTasksApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsStore);
  private readonly workItems = inject(WorkItemsApi);
  private readonly projects = inject(ProjectsApi);
  private readonly statuses = inject(StatusesApi);
  /** The user this was learned for; remembered until someone else signs in, so each filter change does not ask for the missing route again. */
  private routeMissingFor: string | null = null;

  list(query: MyTasksQuery): Observable<MyTasks> {
    const user = this.auth.user()?.id;
    if (user && user === this.routeMissingFor) return this.compose(query, user);
    let params = new HttpParams().set('state', query.state).set('page', query.page).set('pageSize', query.pageSize);
    if (query.projectId) params = params.set('projectId', query.projectId);
    if (query.priorities?.length) params = params.set('priority', query.priorities.join(','));
    if (query.q?.trim()) params = params.set('q', query.q.trim());
    return this.http.get<MyTasks>(`${this.baseUrl}/me/tasks`, { params }).pipe(
      map(toMyTasks),
      catchError((error: unknown) => {
        const me = this.auth.user()?.id;
        // Without a user the assignee filter would be dropped and every work item would come back.
        if (!me || !isNotAvailable(error)) return throwError(() => error);
        this.routeMissingFor = me;
        return this.compose(query, me);
      }),
    );
  }

  private compose(query: MyTasksQuery, me: string): Observable<MyTasks> {
    return forkJoin([this.workItems.allAssignedTo(me), this.projects.all(), this.statuses.all()]).pipe(
      map(([items, projects, statuses]) => composeMyTasks(query, items, projects, statuses, orgToday(this.settings.value().timeZone))),
    );
  }
}

/** The one place that knows the wire shape of the paged part. */
function toMyTasks(r: MyTasks): MyTasks {
  const p = r.page;
  return { page: { items: (p?.items ?? []).map(toWorkItem), total: p?.total ?? 0, page: p?.page ?? 1, pageSize: p?.pageSize ?? 0 }, summary: r.summary };
}
