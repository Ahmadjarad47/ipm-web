import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { ifMatch } from '@core/api/query-params';
import {
  DeleteFolderResult,
  DepartmentFile,
  DepartmentFolder,
  FileLink,
  ImportResult,
} from './department-structure.models';

/** A department's folder tree and its files (module 13). The rules and limits are enforced by the server. */
@Injectable({ providedIn: 'root' })
export class DepartmentStructureApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  private department(id: string): string {
    return `${this.base}/departments/${encodeURIComponent(id)}`;
  }

  private folder(id: string): string {
    return `${this.base}/department-folders/${encodeURIComponent(id)}`;
  }

  /** Every folder of the department, flat. */
  folders(departmentId: string): Observable<readonly DepartmentFolder[]> {
    return this.http.get<readonly DepartmentFolder[]>(`${this.department(departmentId)}/folders`);
  }

  createFolder(
    departmentId: string,
    name: string,
    parentId?: string | null,
  ): Observable<DepartmentFolder> {
    return this.http.post<DepartmentFolder>(`${this.department(departmentId)}/folders`, {
      ...(parentId ? { parentId } : {}),
      name,
    });
  }

  /** Creates the folders named in a zip (names only) under `parentId`, merging with what exists. */
  importFolders(
    departmentId: string,
    file: File,
    parentId?: string | null,
  ): Observable<ImportResult> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (parentId) form.append('parentId', parentId);
    return this.http.post<ImportResult>(`${this.department(departmentId)}/folders/import`, form);
  }

  renameFolder(folderId: string, name: string, version: number): Observable<DepartmentFolder> {
    return this.http.put<DepartmentFolder>(this.folder(folderId), { name }, { headers: ifMatch(version) });
  }

  /** Soft-deletes the folder and everything under it. */
  deleteFolder(folderId: string, version: number): Observable<DeleteFolderResult> {
    return this.http.delete<DeleteFolderResult>(this.folder(folderId), { headers: ifMatch(version) });
  }

  files(folderId: string): Observable<readonly DepartmentFile[]> {
    return this.http.get<readonly DepartmentFile[]>(`${this.folder(folderId)}/files`);
  }

  /** 1–10 files in one request, with progress events. All or nothing. */
  upload(
    folderId: string,
    files: readonly File[],
  ): Observable<HttpEvent<readonly DepartmentFile[]>> {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    return this.http.post<readonly DepartmentFile[]>(`${this.folder(folderId)}/files`, form, {
      reportProgress: true,
      observe: 'events',
    });
  }

  /** A signed download link, valid for a few minutes; every request is audited by the server. */
  link(fileId: string): Observable<FileLink> {
    return this.http.get<FileLink>(`${this.base}/department-files/${encodeURIComponent(fileId)}/link`);
  }

  deleteFile(fileId: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/department-files/${encodeURIComponent(fileId)}`);
  }
}
