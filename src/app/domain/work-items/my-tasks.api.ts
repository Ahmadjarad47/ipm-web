import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { PagedResult } from '@core/models/entity.model';
import { Priority } from './work-item.models';
import { MyTaskItem, MyTasksState, MyTasksSummary } from './work-item.models';
import { toWorkItem } from './work-item.api';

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

/** `GET /me/tasks`: the caller's own tasks across every project they can see (the caller is never a parameter). */
@Injectable({ providedIn: 'root' })
export class MyTasksApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  list(query: MyTasksQuery): Observable<MyTasks> {
    let params = new HttpParams().set('state', query.state).set('page', query.page).set('pageSize', query.pageSize);
    if (query.projectId) params = params.set('projectId', query.projectId);
    if (query.priorities?.length) params = params.set('priority', query.priorities.join(','));
    if (query.q?.trim()) params = params.set('q', query.q.trim());
    return this.http.get<MyTasks>(`${this.baseUrl}/me/tasks`, { params }).pipe(map(toMyTasks));
  }
}

/** The one place that knows the wire shape of the paged part. */
function toMyTasks(r: MyTasks): MyTasks {
  const p = r.page;
  return { page: { items: (p?.items ?? []).map(toWorkItem), total: p?.total ?? 0, page: p?.page ?? 1, pageSize: p?.pageSize ?? 0 }, summary: r.summary };
}
