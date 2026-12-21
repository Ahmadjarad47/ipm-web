import { HttpClient, HttpEvent, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { map, Observable, tap } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { asPage, ifMatch } from '@core/api/query-params';
import { PagedResult } from '@core/models/entity.model';
import { AuthService } from '@core/auth/auth.service';
import { rxResource } from '@core/state/safe-resource';
import { DocumentAttachment, DocumentSave, DocumentSummary, DocumentType, DocumentTypeSave, ProjectDocument } from './document.models';

const toType = (t: DocumentType): DocumentType => ({ ...t, active: t.active ?? true, isDefault: !!t.isDefault, sortOrder: t.sortOrder ?? 0 });

type ServerAttachment = Partial<DocumentAttachment> & Pick<DocumentAttachment, 'id'> & { readonly sizeBytes?: number };

/** The API calls the size `sizeBytes`; the attachment UI reads `size` (as for work-item files). */
export function toDocumentAttachment(a: ServerAttachment): DocumentAttachment {
  return {
    fileName: '',
    contentType: '',
    uploadedBy: '',
    createdAt: '',
    ...a,
    size: a.sizeBytes ?? a.size ?? 0,
    description: a.description ?? '',
    uploadedByName: a.uploadedByName ?? '',
  };
}

type ServerDocument = Partial<ProjectDocument> & Pick<ProjectDocument, 'id'> & { readonly attachments?: readonly ServerAttachment[] };

/** The one place that knows the wire shape of a document: missing texts become empty, missing ids `null`. */
export function toDocument(d: ServerDocument): ProjectDocument {
  const attachments = (d.attachments ?? []).map(toDocumentAttachment);
  return {
    projectId: '',
    title: '',
    authorId: '',
    createdAt: '',
    version: 0,
    ...d,
    typeId: d.typeId ?? null,
    typeName: d.typeName ?? null,
    authorName: d.authorName ?? '',
    updatedAt: d.updatedAt ?? d.createdAt ?? '',
    attachmentCount: d.attachmentCount ?? attachments.length,
    body: d.body ?? '',
    attachments,
  };
}

/** Kinds of document: read by anyone signed in, written with `settings.manage` (R8). */
@Injectable({ providedIn: 'root' })
export class DocumentTypesApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  list(): Observable<readonly DocumentType[]> {
    return this.http.get<readonly DocumentType[]>(`${this.base}/document-types`).pipe(map((list) => (list ?? []).map(toType)));
  }

  create(body: DocumentTypeSave): Observable<DocumentType> {
    return this.http.post<DocumentType>(`${this.base}/document-types`, body);
  }

  update(id: string, body: DocumentTypeSave, version: number): Observable<DocumentType> {
    return this.http.put<DocumentType>(`${this.base}/document-types/${encodeURIComponent(id)}`, body, { headers: ifMatch(version) });
  }
}

/** The document types, read once per signed-in user and reloaded after an admin change. */
@Injectable({ providedIn: 'root' })
export class DocumentTypeStore {
  private readonly api = inject(DocumentTypesApi);
  private readonly auth = inject(AuthService);

  private readonly resource = rxResource<readonly DocumentType[], string | undefined>({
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

/** Project documents (R6, R7): listed and created under the project, changed by id with `If-Match`, deleted softly. */
@Injectable({ providedIn: 'root' })
export class DocumentsApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  private url(id: string, path = ''): string {
    return `${this.base}/documents/${encodeURIComponent(id)}${path}`;
  }

  forProject(projectId: string): Observable<readonly DocumentSummary[]> {
    return this.http
      .get<PagedResult<ServerDocument> | readonly ServerDocument[]>(`${this.base}/projects/${encodeURIComponent(projectId)}/documents`)
      .pipe(map((r) => asPage(r).items.map(toDocument)));
  }

  get(id: string): Observable<ProjectDocument> {
    return this.http.get<ServerDocument>(this.url(id)).pipe(map(toDocument));
  }

  create(projectId: string, body: DocumentSave): Observable<ProjectDocument> {
    return this.http.post<ServerDocument>(`${this.base}/projects/${encodeURIComponent(projectId)}/documents`, body).pipe(map(toDocument));
  }

  update(id: string, body: DocumentSave, version: number): Observable<unknown> {
    return this.http.put<unknown>(this.url(id), body, { headers: ifMatch(version) });
  }

  /** Soft delete: the document leaves the list; the audit log keeps the trace. */
  remove(id: string, version: number): Observable<void> {
    return this.http.delete<void>(this.url(id), { headers: ifMatch(version) });
  }

  attachments(id: string): Observable<readonly DocumentAttachment[]> {
    return this.get(id).pipe(map((d) => d.attachments));
  }

  /** One multipart request (`files` repeated) with upload progress, as for work-item files (R7). */
  uploadAttachments(id: string, files: readonly File[], description = ''): Observable<HttpEvent<readonly DocumentAttachment[]>> {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    if (description.trim()) form.append('description', description.trim());
    return this.http.post<readonly DocumentAttachment[]>(this.url(id, '/attachments'), form, { reportProgress: true, observe: 'events' });
  }

  /** The bytes of one file; `inline` asks for an image preview. Every download is audited. */
  downloadAttachment(id: string, attachmentId: string, inline = false): Observable<Blob> {
    const params = inline ? new HttpParams().set('inline', 'true') : undefined;
    return this.http.get(this.url(id, `/attachments/${encodeURIComponent(attachmentId)}`), { params, responseType: 'blob' });
  }

  deleteAttachment(id: string, attachmentId: string): Observable<void> {
    return this.http.delete<void>(this.url(id, `/attachments/${encodeURIComponent(attachmentId)}`));
  }
}
