import { HttpClient, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { map, Observable, tap } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { ifMatch } from '@core/api/query-params';
import { AuthService } from '@core/auth/auth.service';
import { rxResource } from '@core/state/safe-resource';
import { TimeActivity, TimeActivitySave, TimeEntry, TimeEntryPage, TimeEntryQuery, TimeEntrySave, timeEntryParams } from './time.models';

/** The one place that knows the wire shape of a time entry: optional texts become empty strings, missing ids `null`. */
export function toTimeEntry(e: Partial<TimeEntry> & Pick<TimeEntry, 'id'>): TimeEntry {
  return {
    workItemId: '',
    projectId: '',
    userId: '',
    spentOn: '',
    hours: 0,
    loggedBy: '',
    createdAt: '',
    version: 0,
    ...e,
    userName: e.userName ?? '',
    activityId: e.activityId ?? null,
    activityName: e.activityName ?? null,
    comment: e.comment ?? '',
  };
}

const toActivity = (a: TimeActivity): TimeActivity => ({ ...a, active: a.active ?? true, isDefault: !!a.isDefault, sortOrder: a.sortOrder ?? 0 });

/** Kinds of activity: read by anyone signed in, written with `settings.manage`. */
@Injectable({ providedIn: 'root' })
export class TimeActivitiesApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  list(): Observable<readonly TimeActivity[]> {
    return this.http.get<readonly TimeActivity[]>(`${this.base}/time-activities`).pipe(map((list) => (list ?? []).map(toActivity)));
  }

  create(body: TimeActivitySave): Observable<TimeActivity> {
    return this.http.post<TimeActivity>(`${this.base}/time-activities`, body);
  }

  update(id: string, body: TimeActivitySave, version: number): Observable<TimeActivity> {
    return this.http.put<TimeActivity>(`${this.base}/time-activities/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) });
  }
}

/** The activities, read once per signed-in user and reloaded after an admin change. */
@Injectable({ providedIn: 'root' })
export class TimeActivityStore {
  private readonly api = inject(TimeActivitiesApi);
  private readonly auth = inject(AuthService);

  private readonly resource = rxResource<readonly TimeActivity[], string | undefined>({
    params: () => this.auth.user()?.id,
    stream: () => this.api.list(),
    defaultValue: [],
  });

  readonly items = computed(() => this.resource.value());
  readonly loading = this.resource.isLoading;
  readonly error = computed(() => this.resource.error());

  reload(): void {
    this.resource.reload();
  }

  /** Runs a write and reloads the list when it succeeds. */
  afterWrite<T>(request$: Observable<T>): Observable<T> {
    return request$.pipe(tap(() => this.reload()));
  }
}

/** Time entries (R1–R4): logged on a work item, changed and deleted by id with `If-Match`. */
@Injectable({ providedIn: 'root' })
export class TimeEntriesApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  /** The entries of one work item the caller may see (their own, or everyone's with `time.view`). */
  forWorkItem(workItemId: string): Observable<readonly TimeEntry[]> {
    return this.http
      .get<readonly TimeEntry[]>(`${this.base}/work-items/${encodeURIComponent(workItemId)}/time-entries`)
      .pipe(map((list) => (list ?? []).map(toTimeEntry)));
  }

  create(workItemId: string, body: TimeEntrySave): Observable<TimeEntry> {
    return this.http.post<TimeEntry>(`${this.base}/work-items/${encodeURIComponent(workItemId)}/time-entries`, body).pipe(map(toTimeEntry));
  }

  update(id: string, body: TimeEntrySave, version: number): Observable<TimeEntry> {
    return this.http.put<TimeEntry>(`${this.base}/time-entries/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) }).pipe(map(toTimeEntry));
  }

  /** Final delete (as in OpenProject); the audit log keeps the trace. */
  remove(id: string, version: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/time-entries/${encodeURIComponent(id)}`, { headers: ifMatch(version) });
  }

  /** A page of entries across work items, with the total hours of everything the filters match. */
  list(query: TimeEntryQuery): Observable<TimeEntryPage> {
    return this.http
      .get<Partial<TimeEntryPage>>(`${this.base}/time-entries`, { params: new HttpParams({ fromObject: timeEntryParams(query) }) })
      .pipe(
        map((p) => ({
          items: (p.items ?? []).map(toTimeEntry),
          page: p.page ?? query.page,
          pageSize: p.pageSize ?? query.pageSize,
          total: p.total ?? 0,
          totalHours: p.totalHours ?? 0,
        })),
      );
  }
}
