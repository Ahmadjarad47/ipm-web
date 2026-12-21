import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { map, Observable, tap } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { ifMatch } from '@core/api/query-params';
import { AuthService } from '@core/auth/auth.service';
import { rxResource } from '@core/state/safe-resource';
import {
  EMPTY_CATALOG,
  ProjectFieldCatalog,
  ProjectFieldDefinition,
  ProjectFieldSave,
  ProjectFieldSection,
  ProjectFieldSectionSave,
} from './project-fields.models';

/** Definitions of the organisation-wide project fields and their sections (`settings.manage` writes). */
@Injectable({ providedIn: 'root' })
export class ProjectFieldsApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  catalog(): Observable<ProjectFieldCatalog> {
    return this.http.get<ProjectFieldCatalog>(`${this.base}/project-fields`).pipe(map(toCatalog));
  }

  createField(body: ProjectFieldSave): Observable<ProjectFieldDefinition> {
    return this.http.post<ProjectFieldDefinition>(`${this.base}/project-fields`, body);
  }

  /** `key` and `type` are sent as they are; the server refuses a change to either. */
  updateField(id: string, body: ProjectFieldSave, version: number): Observable<ProjectFieldDefinition> {
    return this.http.put<ProjectFieldDefinition>(`${this.base}/project-fields/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) });
  }

  createSection(body: ProjectFieldSectionSave): Observable<ProjectFieldSection> {
    return this.http.post<ProjectFieldSection>(`${this.base}/project-field-sections`, body);
  }

  updateSection(id: string, body: ProjectFieldSectionSave, version: number): Observable<ProjectFieldSection> {
    return this.http.put<ProjectFieldSection>(`${this.base}/project-field-sections/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) });
  }
}

/** The one place that knows the wire shape: missing lists and optional numbers default so screens never test for undefined. */
export function toCatalog(r: Partial<ProjectFieldCatalog> | null): ProjectFieldCatalog {
  return {
    sections: (r?.sections ?? []).map((s) => ({ ...s, active: s.active ?? true })),
    fields: (r?.fields ?? []).map((f) => ({
      ...f,
      multiple: !!f.multiple,
      required: !!f.required,
      sectionId: f.sectionId ?? null,
      options: f.options ?? [],
      hint: f.hint ?? null,
      min: f.min ?? null,
      max: f.max ?? null,
      active: f.active ?? true,
      grantsRoleId: f.grantsRoleId ?? null,
    })),
  };
}

/** The catalog, read once per signed-in user and reloaded after an admin change. */
@Injectable({ providedIn: 'root' })
export class ProjectFieldsStore {
  private readonly api = inject(ProjectFieldsApi);
  private readonly auth = inject(AuthService);

  private readonly resource = rxResource<ProjectFieldCatalog, string | undefined>({
    params: () => this.auth.user()?.id,
    stream: () => this.api.catalog(),
    defaultValue: EMPTY_CATALOG,
  });

  readonly catalog = computed(() => this.resource.value() ?? EMPTY_CATALOG);
  readonly loading = this.resource.isLoading;
  readonly error = computed(() => this.resource.error());

  reload(): void {
    this.resource.reload();
  }

  /** Runs a write and reloads the catalog when it succeeds. */
  afterWrite<T>(request$: Observable<T>): Observable<T> {
    return request$.pipe(tap(() => this.reload()));
  }
}
