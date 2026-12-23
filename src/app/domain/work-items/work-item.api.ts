import { HttpClient, HttpEvent, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { expand, forkJoin, map, Observable, of, reduce, switchMap } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { BaseApiService, SequenceStep } from '@core/api/base-api.service';
import { ifMatch, toHttpParams } from '@core/api/query-params';
import { ListQuery, PagedResult, UpdateDto } from '@core/models/entity.model';
import { LookupStore } from '@core/state/lookup.store';
import { AssigneeDepartment } from '@domain/departments/department.models';
import { CloseRequest, ReopenRequest, TransitionRequest } from '@domain/workflow/workflow.models';
import {
  BoardItem,
  FieldValue,
  HierarchyPair,
  ImpactInfo,
  Priority,
  RelationType,
  TypeChangeConflict,
  WorkItem,
  Watcher,
  WorkItemAssignment,
  WorkItemAttachment,
  WorkItemCreate,
  WorkItemPlanning,
  WorkItemRelation,
  WorkItemType,
} from './work-item.models';

/** Keys added with planning, watchers and work-item attachments: the list (and older answers) may leave them out. */
type PlanningKeys =
  | 'accountableId'
  | 'versionId'
  | 'estimateHours'
  | 'remainingHours'
  | 'progressPercent'
  | 'totals'
  | 'watcherCount'
  | 'isWatching'
  | 'attachmentCount'
  | 'spentHours'
  | 'allowedToStatusIds'
  | 'durationDays';
export type ServerWorkItem = Omit<WorkItem, PlanningKeys> & Partial<Pick<WorkItem, PlanningKeys>>;

/** The one place that knows the wire shape of a work item: every planning key gets a value. */
export function toWorkItem<T extends ServerWorkItem>(w: T): T & Pick<WorkItem, PlanningKeys> {
  return {
    ...w,
    accountableId: w.accountableId ?? null,
    versionId: w.versionId ?? null,
    estimateHours: w.estimateHours ?? null,
    remainingHours: w.remainingHours ?? null,
    progressPercent: w.progressPercent ?? null,
    totals: w.totals ? { ...w.totals, spentHours: w.totals.spentHours ?? null } : null,
    watcherCount: w.watcherCount ?? 0,
    isWatching: w.isWatching ?? false,
    attachmentCount: w.attachmentCount ?? 0,
    spentHours: w.spentHours ?? 0,
    allowedToStatusIds: w.allowedToStatusIds ?? null,
    durationDays: w.durationDays ?? null,
  };
}

@Injectable({ providedIn: 'root' })
export class WorkItemsApi extends BaseApiService<WorkItem, WorkItemCreate, UpdateDto<WorkItem>> {
  protected readonly resource = 'work-items';

  override list(query: ListQuery<WorkItem>): Observable<PagedResult<WorkItem>> {
    return super.list(query).pipe(map((page) => ({ ...page, items: page.items.map(toWorkItem) })));
  }

  /** Every work item assigned to one person, read page after page. */
  allAssignedTo(userId: string): Observable<readonly WorkItem[]> {
    const page = (n: number) => this.list({ page: n, pageSize: 200, filters: { assigneeId: userId } as ListQuery<WorkItem>['filters'] });
    return page(1).pipe(
      expand((res) => (res.items.length && res.page * 200 < res.total ? page(res.page + 1) : [])),
      reduce((all, res) => [...all, ...res.items], [] as readonly WorkItem[]),
    );
  }

  override getById(id: string): Observable<WorkItem> {
    return super.getById(id).pipe(map(toWorkItem));
  }

  override create(payload: WorkItemCreate): Observable<WorkItem> {
    return super.create(payload).pipe(map(toWorkItem));
  }

  override update(id: string, payload: UpdateDto<WorkItem>): Observable<WorkItem> {
    return super.update(id, payload).pipe(map(toWorkItem));
  }

  // ---------- planning («المسؤول»، الإصدار، الساعات، نسبة الإنجاز) ----------

  /** Replaces the whole planning set. In `status` progress mode the server computes the percent and refuses another value (422). */
  setPlanning(id: string, planning: WorkItemPlanning, version: number): Observable<WorkItem> {
    return this.http
      .put<WorkItem>(`${this.url}/${encodeURIComponent(id)}/planning`, planning, { headers: ifMatch(version) })
      .pipe(map(toWorkItem));
  }

  // ---------- watchers (never move the work item's version) ----------

  watchers(id: string): Observable<readonly Watcher[]> {
    return this.http.get<readonly Watcher[]>(`${this.url}/${encodeURIComponent(id)}/watchers`);
  }

  /** Starts (`true`) or stops watching the work item for the caller. */
  watch(id: string, watching: boolean): Observable<void> {
    const url = `${this.url}/${encodeURIComponent(id)}/watch`;
    return watching ? this.http.post<void>(url, null) : this.http.delete<void>(url);
  }

  /** Replaces the whole watcher list (tasks.edit). */
  setWatchers(id: string, userIds: readonly string[]): Observable<readonly Watcher[]> {
    return this.http.put<readonly Watcher[]>(`${this.url}/${encodeURIComponent(id)}/watchers`, { userIds });
  }

  // ---------- attachments ----------

  attachments(id: string): Observable<readonly WorkItemAttachment[]> {
    return this.http
      .get<readonly WorkItemAttachment[]>(`${this.url}/${encodeURIComponent(id)}/attachments`)
      .pipe(map((list) => (list ?? []).map((a) => ({ ...a, description: a.description ?? '' }))));
  }

  /** One multipart request (`files` repeated, 1–10) with upload progress; all files are stored or none. */
  uploadAttachments(id: string, files: readonly File[], description = ''): Observable<HttpEvent<readonly WorkItemAttachment[]>> {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    if (description.trim()) form.append('description', description.trim());
    return this.http.post<readonly WorkItemAttachment[]>(`${this.url}/${encodeURIComponent(id)}/attachments`, form, { reportProgress: true, observe: 'events' });
  }

  /** The bytes of one attachment; `inline` asks for an image preview (png/jpg/gif). Every download is audited. */
  downloadAttachment(id: string, attachmentId: string, inline = false): Observable<Blob> {
    const params = inline ? new HttpParams().set('inline', 'true') : undefined;
    return this.http.get(`${this.url}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`, { params, responseType: 'blob' });
  }

  /** Soft delete (files.delete, or the uploader). */
  deleteAttachment(id: string, attachmentId: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`);
  }

  /** The screens filter by `assigneeIds`; the API names that filter `assigneeId` (a comma list matches any of them). */
  protected override toParams(query: ListQuery<WorkItem>): HttpParams {
    const { assigneeIds, ...rest } = (query.filters ?? {}) as Record<string, unknown>;
    const filters = assigneeIds === undefined ? rest : { ...rest, assigneeId: assigneeIds };
    return toHttpParams({ ...query, filters } as ListQuery<WorkItem>, this.searchParam);
  }

  protected override toUpdateBody(m: WorkItem): unknown {
    return {
      title: m.title,
      description: m.description,
      priority: m.priority,
      startDate: m.startDate,
      dueDate: m.dueDate,
      assigneeIds: m.assigneeIds,
      fields: m.fields,
      ...(m.assigneeDepartments?.length ? { assigneeDepartments: m.assigneeDepartments } : {}),
    };
  }

  /** Who has been assigned to the item over time, with the department each belonged to then. */
  assignments(id: string): Observable<readonly WorkItemAssignment[]> {
    return this.http.get<readonly WorkItemAssignment[]>(`${this.url}/${encodeURIComponent(id)}/assignments`);
  }

  /** Server validates the transition, permissions and blocking rules (FR-WF-05). */
  transition(id: string, request: TransitionRequest): Observable<WorkItem> {
    return this.action(id, 'transition', request);
  }

  /** Moves the item to a "done" or "cancelled" status; the server picks the target when none is given. */
  close(id: string, request: CloseRequest): Observable<WorkItem> {
    return this.action(id, 'close', request);
  }

  reopen(id: string, request: ReopenRequest): Observable<WorkItem> {
    return this.action(id, 'reopen', request);
  }

  /** Board data: the items of one project, each with the workflow that applies to it (the project's override or its type's). */
  board(projectId: string): Observable<readonly BoardItem[]> {
    return this.http
      .get<{
        readonly workflows: readonly { readonly typeId: string; readonly workflowId: string }[];
        readonly items: readonly Omit<BoardItem, 'workflowId'>[];
      }>(`${this.url}/board`, { params: new HttpParams().set('projectId', projectId) })
      .pipe(
        map((board) => {
          const workflowOf = new Map(board.workflows.map((w) => [w.typeId, w.workflowId]));
          return board.items.map((item) => ({ ...item, workflowId: workflowOf.get(item.typeId) ?? '' }));
        }),
      );
  }

  setParent(id: string, parentId: string | null, version: number): Observable<WorkItem> {
    return this.sequence(id, version, [{ method: 'PUT', path: '/parent', body: { parentId } }]);
  }

  /** Dry run of a type change: what would stop it (required fields, children that no longer fit). */
  checkTypeChange(id: string, typeId: string, fields?: Readonly<Record<string, FieldValue>>): Observable<readonly TypeChangeConflict[]> {
    return this.http
      .post<{ readonly conflicts: readonly TypeChangeConflict[] }>(`${this.url}/${encodeURIComponent(id)}/type-change/check`, fields ? { typeId, fields } : { typeId })
      .pipe(map((r) => r.conflicts));
  }

  /** `fields` are values the new type needs that the item does not hold yet (for example its required fields). */
  changeType(id: string, typeId: string, version: number, fields?: Readonly<Record<string, FieldValue>>): Observable<WorkItem> {
    return this.action(id, 'type-change', fields ? { typeId, version, fields } : { typeId, version });
  }

  bulk(request: BulkRequest): Observable<readonly BulkResult[]> {
    return this.http.post<readonly BulkResult[]>(`${this.url}/bulk`, request);
  }
}

export type BulkAction =
  | {
      readonly kind: 'assign';
      readonly assigneeIds: readonly string[];
      readonly assigneeDepartments?: readonly AssigneeDepartment[];
    }
  | { readonly kind: 'priority'; readonly priority: Priority }
  | { readonly kind: 'transition'; readonly toStatusId: string }
  | { readonly kind: 'dueDate'; readonly dueDate: string | null };

export interface BulkRequest {
  readonly ids: readonly string[];
  readonly action: BulkAction;
}

export interface BulkResult {
  readonly id: string;
  readonly ref: string;
  readonly ok: boolean;
  readonly message: string | null;
}

@Injectable({ providedIn: 'root' })
export class WorkItemTypesApi extends BaseApiService<WorkItemType> {
  protected readonly resource = 'work-item-types';

  impact(id: string): Observable<ImpactInfo> {
    return this.http.get<ImpactInfo>(`${this.url}/${encodeURIComponent(id)}/impact`);
  }

  /** The API keeps a type's own data, its fields and the child types it allows as three records; only what changed is sent. */
  override update(id: string, payload: UpdateDto<WorkItemType>): Observable<WorkItemType> {
    const { version } = payload;
    return this.getById(id).pipe(
      switchMap((current) => {
        const next = { ...current, ...payload };
        const steps: SequenceStep[] = [];
        const same = <T>(a: T, b: T): boolean => JSON.stringify(a) === JSON.stringify(b);
        if (!same([current.name, current.description, current.color, current.icon, current.order, current.active, current.workflowId], [next.name, next.description, next.color, next.icon, next.order, next.active, next.workflowId])) {
          steps.push({
            method: 'PUT',
            path: '',
            body: { name: next.name, description: next.description, color: next.color, icon: next.icon, order: next.order, active: next.active, workflowId: next.workflowId },
          });
        }
        if (!same(current.fields, next.fields)) steps.push({ method: 'PUT', path: '/fields', body: { fields: next.fields } });
        if (!same([...current.allowedChildTypeIds].sort(), [...next.allowedChildTypeIds].sort())) {
          steps.push({ method: 'PUT', path: '/children', body: { childTypeIds: next.allowedChildTypeIds } });
        }
        return steps.length ? this.sequence(id, version || current.version, steps) : of(current);
      }),
    );
  }
}

/** Which types may hold which: the screen edits all pairs at once, the API stores them per parent type. */
@Injectable({ providedIn: 'root' })
export class HierarchyRulesApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly types = inject(WorkItemTypesApi);

  get(): Observable<{ readonly pairs: readonly HierarchyPair[] }> {
    return this.http.get<{ readonly pairs: readonly HierarchyPair[] }>(`${this.baseUrl}/hierarchy-rules`);
  }

  save(pairs: readonly HierarchyPair[]): Observable<{ readonly pairs: readonly HierarchyPair[] }> {
    return this.types.all().pipe(
      switchMap((types) => {
        const changes = types
          .map((type) => ({ type, children: pairs.filter((p) => p.parentTypeId === type.id).map((p) => p.childTypeId) }))
          .filter(({ type, children }) => [...children].sort().join() !== [...type.allowedChildTypeIds].sort().join());
        return changes.length
          ? forkJoin(changes.map(({ type, children }) => this.types.update(type.id, { version: type.version, allowedChildTypeIds: children })))
          : of([]);
      }),
      switchMap(() => this.get()),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class RelationTypesApi extends BaseApiService<RelationType> {
  protected readonly resource = 'relation-types';
}

@Injectable({ providedIn: 'root' })
export class RelationsApi extends BaseApiService<WorkItemRelation> {
  protected readonly resource = 'relations';

  forWorkItem(workItemId: string): Observable<readonly WorkItemRelation[]> {
    return this.http.get<readonly WorkItemRelation[]>(`${this.root()}/work-items/${encodeURIComponent(workItemId)}/relations`);
  }

  forProject(projectId: string): Observable<readonly WorkItemRelation[]> {
    return this.http.get<readonly WorkItemRelation[]>(`${this.root()}/projects/${encodeURIComponent(projectId)}/relations`);
  }

  /** A link has no version of its own: it is created and removed, never edited. */
  override remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${encodeURIComponent(id)}`);
  }

  private root(): string {
    return this.url.slice(0, this.url.lastIndexOf('/'));
  }
}

@Injectable({ providedIn: 'root' })
export class WorkItemTypeLookup extends LookupStore<WorkItemType> {
  protected readonly api = inject(WorkItemTypesApi);
  protected override readonly alsoDependsOn = ['hierarchy-rules', 'workflows'];
}

@Injectable({ providedIn: 'root' })
export class RelationTypeLookup extends LookupStore<RelationType> {
  protected readonly api = inject(RelationTypesApi);
}
