import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { asPage, ifMatch } from '@core/api/query-params';
import { PagedResult } from '@core/models/entity.model';
import { SavedView, SavedViewSave } from './saved-view.models';

type ServerView = Partial<SavedView> & Pick<SavedView, 'id' | 'name'>;

/** The one place that knows the wire shape of a saved view. */
export function toSavedView(v: ServerView): SavedView {
  return {
    ownerId: '',
    version: 0,
    ...v,
    projectId: v.projectId ?? null,
    isPublic: !!v.isPublic,
    ownerName: v.ownerName ?? '',
    isMine: v.isMine ?? false,
    canEdit: v.canEdit ?? v.isMine ?? false,
    state: v.state ?? null,
  };
}

/** Saved views of the work-item list (R9): `GET` lists mine and the public ones; writes go by id with `If-Match`. */
@Injectable({ providedIn: 'root' })
export class SavedViewsApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(API_BASE_URL)}/views`;

  /** My private views and the public ones of the project (when given) and of the whole system. */
  list(projectId?: string | null): Observable<readonly SavedView[]> {
    const params = projectId ? new HttpParams().set('projectId', projectId) : undefined;
    return this.http
      .get<PagedResult<ServerView> | readonly ServerView[]>(this.url, { params })
      .pipe(map((r) => asPage(r).items.map(toSavedView)));
  }

  create(body: SavedViewSave): Observable<SavedView> {
    return this.http.post<ServerView>(this.url, body).pipe(map(toSavedView));
  }

  /** The answer is not relied on: callers read the list again. */
  update(id: string, body: SavedViewSave, version: number): Observable<void> {
    return this.http.put<unknown>(`${this.url}/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) }).pipe(map(() => undefined));
  }

  remove(id: string, version: number): Observable<void> {
    return this.http.delete<void>(`${this.url}/${encodeURIComponent(id)}`, { headers: ifMatch(version) });
  }
}
