import { HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, switchMap } from 'rxjs';
import { BaseApiService } from '@core/api/base-api.service';
import { asPage, ifMatch } from '@core/api/query-params';
import { ListQuery, PagedResult, UpdateDto } from '@core/models/entity.model';
import { LookupStore } from '@core/state/lookup.store';
import {
  MemberWarning,
  Project,
  ProjectDepartment,
  ProjectChildRef,
  ProjectCreate,
  ProjectFieldValue,
  ProjectHealthUpdate,
  ProjectMember,
  ProjectMembersResult,
  ProjectSummary,
  ProjectTransitionRequest,
  Repository,
  RepositoryConnect,
  RotatedSecret,
} from './project.models';

/** Keys added with sub-projects, project fields and health: older answers (and the list) may leave some out. */
type NewProjectKeys = 'parentId' | 'parentName' | 'children' | 'childCount' | 'fields' | 'health' | 'healthNote' | 'healthUpdatedAt' | 'healthUpdatedBy' | 'departments' | 'isFavorite';

/** A project as the list and the single read return it: the Git repositories are a resource of their own. */
type ServerProject = Omit<ProjectSummary, 'repositories' | NewProjectKeys> &
  Partial<Pick<ProjectSummary, NewProjectKeys>> & { readonly repositories?: readonly Repository[] };

const NO_CHILDREN: readonly ProjectChildRef[] = [];
const NO_REPOSITORIES: readonly Repository[] = [];
const NO_DEPARTMENTS: readonly ProjectDepartment[] = [];

/** Every member gets its extra roles and the department it came through (both added with OpenProject parity, phase 2). */
export function toMember(m: ProjectMember): ProjectMember {
  return { ...m, extraRoleIds: m.extraRoleIds ?? [], viaDepartmentId: m.viaDepartmentId ?? null };
}

/** What `PUT /projects/{id}/members` takes for one member: the read-only department link is never sent back. */
export function toMemberWrite(m: ProjectMember): ProjectMember {
  return { userId: m.userId, roleId: m.roleId, extraRoleIds: m.extraRoleIds ?? [] };
}

/** The one place that knows the wire shape of a project: every key the screens read gets a value. */
export function toProject(p: ServerProject): ProjectSummary {
  return {
    ...p,
    repositories: p.repositories ?? NO_REPOSITORIES,
    members: (p.members ?? []).map(toMember),
    departments: p.departments ?? NO_DEPARTMENTS,
    parentId: p.parentId ?? null,
    parentName: p.parentName ?? null,
    children: p.children ?? NO_CHILDREN,
    childCount: p.childCount ?? p.children?.length ?? 0,
    fields: p.fields ?? {},
    health: p.health ?? null,
    healthNote: p.healthNote ?? '',
    healthUpdatedAt: p.healthUpdatedAt ?? null,
    healthUpdatedBy: p.healthUpdatedBy ?? null,
    isFavorite: p.isFavorite ?? false,
  };
}

@Injectable({ providedIn: 'root' })
export class ProjectsApi extends BaseApiService<ProjectSummary, ProjectCreate, UpdateDto<Project>> {
  protected readonly resource = 'projects';

  override list(query: ListQuery<ProjectSummary>): Observable<PagedResult<ProjectSummary>> {
    return this.http
      .get<PagedResult<ServerProject> | readonly ServerProject[]>(this.url, { params: this.toParams(query) })
      .pipe(map((r) => asPage(r)), map((page) => ({ ...page, items: page.items.map(toProject) })));
  }

  /** The project with its Git repositories (the API includes them for those who hold git.view). */
  override getById(id: string): Observable<ProjectSummary> {
    return this.http.get<ServerProject>(`${this.url}/${encodeURIComponent(id)}`).pipe(map(toProject));
  }

  override create(payload: ProjectCreate): Observable<ProjectSummary> {
    return this.http.post<ServerProject>(this.url, payload).pipe(map(toProject));
  }

  protected override toUpdateBody(m: ProjectSummary): unknown {
    return { name: m.name, description: m.description, startDate: m.startDate, endDate: m.endDate, ownerId: m.ownerId, code: m.code, statusId: m.statusId };
  }

  /** Workflow-checked status change; may require an approved request first. */
  transition(id: string, request: ProjectTransitionRequest): Observable<ProjectSummary> {
    return this.action<ProjectTransitionRequest, ServerProject>(id, 'transition', request).pipe(switchMap(() => this.getById(id)));
  }

  setArchived(id: string, archived: boolean, version: number): Observable<ProjectSummary> {
    return this.action<{ version: number }, ServerProject>(id, archived ? 'archive' : 'unarchive', { version }).pipe(switchMap(() => this.getById(id)));
  }

  /** Replaces the whole member list; the answer carries warnings (e.g. a removed member who still holds assigned items). */
  setMembers(id: string, members: readonly ProjectMember[], version: number): Observable<ProjectMembersResult> {
    return this.http
      .put<{ readonly project: ServerProject; readonly warnings?: readonly MemberWarning[] }>(`${this.url}/${encodeURIComponent(id)}/members`, { members: members.map(toMemberWrite) }, { headers: ifMatch(version) })
      .pipe(switchMap((r) => this.getById(id).pipe(map((project) => ({ ...project, warnings: r.warnings })))));
  }

  setWorkflowOverrides(id: string, overrides: Readonly<Record<string, string>>, version: number): Observable<ProjectSummary> {
    return this.http
      .put<ServerProject>(`${this.url}/${encodeURIComponent(id)}/workflow-overrides`, { overrides }, { headers: ifMatch(version) })
      .pipe(switchMap(() => this.getById(id)));
  }

  configureTypes(id: string, allowedTypeIds: readonly string[], defaultTypeId: string, version: number): Observable<ProjectSummary> {
    return this.http
      .put<ServerProject>(`${this.url}/${encodeURIComponent(id)}/work-item-types`, { allowedTypeIds, defaultTypeId }, { headers: ifMatch(version) })
      .pipe(switchMap(() => this.getById(id)));
  }

  /** The pattern that finds work item refs in commit messages; `null` goes back to the default. */
  setRefPattern(id: string, refPattern: string | null, version?: number): Observable<ProjectSummary> {
    const put = (v: number) =>
      this.http.put<ServerProject>(`${this.url}/${encodeURIComponent(id)}/ref-pattern`, { refPattern }, { headers: ifMatch(v) });
    return (version === undefined ? this.getById(id).pipe(switchMap((p) => put(p.version))) : put(version)).pipe(switchMap(() => this.getById(id)));
  }

  /** The direct children of a project the caller can see (`GET /projects?parentId=`), for the list tree. */
  children(parentId: string): Observable<readonly ProjectSummary[]> {
    return this.http
      .get<PagedResult<ServerProject> | readonly ServerProject[]>(this.url, { params: new HttpParams().set('parentId', parentId).set('page', 1).set('pageSize', 200) })
      .pipe(map((r) => asPage(r).items.map(toProject)));
  }

  /** Moves the project under another one (`null` makes it top-level). The server refuses cycles and archived parents. */
  setParent(id: string, parentId: string | null, version?: number): Observable<ProjectSummary> {
    return this.putThenRead(id, 'parent', { parentId }, version);
  }

  /** Replaces the whole set of project field values. */
  setFields(id: string, fields: Readonly<Record<string, ProjectFieldValue>>, version: number): Observable<ProjectSummary> {
    return this.putThenRead(id, 'fields', { fields }, version);
  }

  setHealth(id: string, update: ProjectHealthUpdate, version: number): Observable<ProjectSummary> {
    return this.putThenRead(id, 'health', update, version);
  }

  /** Replaces the whole list of member departments; the server adds or removes the members that came through them (R9). */
  setDepartments(id: string, departments: readonly ProjectDepartment[], version: number): Observable<ProjectSummary> {
    return this.putThenRead(id, 'departments', { departments: departments.map((d) => ({ departmentId: d.departmentId, roleId: d.roleId })) }, version);
  }

  /** Stars or unstars the project for the caller (R10: starring twice is fine). No version: it is the caller's own list. */
  setFavorite(id: string, favorite: boolean): Observable<void> {
    const url = `${this.url}/${encodeURIComponent(id)}/favorite`;
    return favorite ? this.http.put<void>(url, null) : this.http.delete<void>(url);
  }

  /** PUT to a sub-resource with If-Match (the fresh version when none is known), then the project as the screens read it. */
  private putThenRead(id: string, path: string, body: unknown, version?: number): Observable<ProjectSummary> {
    const put = (v: number) => this.http.put<ServerProject>(`${this.url}/${encodeURIComponent(id)}/${path}`, body, { headers: ifMatch(v) });
    return (version === undefined ? this.getById(id).pipe(switchMap((p) => put(p.version))) : put(version)).pipe(switchMap(() => this.getById(id)));
  }

  // ---- Git repositories: a resource of the project; each change answers with the project as the screens expect it ----

  connectRepository(id: string, payload: RepositoryConnect): Observable<ProjectSummary> {
    return this.http.post<Repository>(`${this.url}/${encodeURIComponent(id)}/repositories`, payload).pipe(switchMap(() => this.getById(id)));
  }

  disconnectRepository(id: string, repositoryId: string): Observable<ProjectSummary> {
    return this.http
      .post<Repository>(`${this.url}/${encodeURIComponent(id)}/repositories/${encodeURIComponent(repositoryId)}/disconnect`, {})
      .pipe(switchMap(() => this.getById(id)));
  }

  syncRepository(id: string, repositoryId: string): Observable<ProjectSummary> {
    return this.http.post<unknown>(`${this.url}/${encodeURIComponent(id)}/git-sync`, { repositoryId }).pipe(switchMap(() => this.getById(id)));
  }

  rotateSecret(id: string, repositoryId: string): Observable<RotatedSecret> {
    return this.http.post<RotatedSecret>(`${this.url}/${encodeURIComponent(id)}/repositories/${encodeURIComponent(repositoryId)}/rotate-secret`, {});
  }

}

@Injectable({ providedIn: 'root' })
export class ProjectLookup extends LookupStore<ProjectSummary> {
  protected readonly api = inject(ProjectsApi);
  /** Progress, item counts and overdue counts come from work items; repositories from Git; the progress rule from settings. */
  protected override readonly alsoDependsOn = ['work-items', 'relations', 'git', 'settings'];
}
