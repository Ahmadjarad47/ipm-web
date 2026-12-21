import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { ifMatch } from '@core/api/query-params';
import { ProjectVersion, VersionSave } from './version.models';

/** Versions of a project: read by anyone who sees the project, written with `versions.manage`. */
@Injectable({ providedIn: 'root' })
export class VersionsApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  forProject(projectId: string): Observable<readonly ProjectVersion[]> {
    return this.http
      .get<readonly ProjectVersion[]>(`${this.base}/projects/${encodeURIComponent(projectId)}/versions`)
      .pipe(map((list) => (list ?? []).map((v) => ({ ...v, description: v.description ?? '', percent: v.percent ?? null }))));
  }

  create(projectId: string, body: VersionSave): Observable<ProjectVersion> {
    return this.http.post<ProjectVersion>(`${this.base}/projects/${encodeURIComponent(projectId)}/versions`, body);
  }

  update(id: string, body: VersionSave, version: number): Observable<ProjectVersion> {
    return this.http.put<ProjectVersion>(`${this.base}/versions/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) });
  }

  /** Refused (422) while work is still linked to the version. */
  remove(id: string, version: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/versions/${encodeURIComponent(id)}`, { headers: ifMatch(version) });
  }
}
