/** Kind of project document («نوع المستند»), managed by `settings.manage` like the time activities: deactivated, never deleted (R8). */
export interface DocumentType {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  /** At most one; a document saved without a type takes it (R6). */
  readonly isDefault: boolean;
  readonly version: number;
}

export interface DocumentTypeSave {
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  readonly isDefault: boolean;
}

/** A row of `GET /projects/{id}/documents` («المستندات»). */
export interface DocumentSummary {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly typeId: string | null;
  readonly typeName: string | null;
  readonly authorId: string;
  readonly authorName: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly attachmentCount: number;
  readonly version: number;
}

/** A file of a document (metadata only; the bytes come through a permission-checked, audited download). */
export interface DocumentAttachment {
  readonly id: string;
  readonly fileName: string;
  readonly contentType: string;
  /** Bytes (the API names it `sizeBytes`). */
  readonly size: number;
  readonly description: string;
  readonly uploadedBy: string;
  readonly uploadedByName: string;
  readonly createdAt: string;
}

/** `GET /documents/{id}`. */
export interface ProjectDocument extends DocumentSummary {
  /** Plain text, up to 50000 characters. */
  readonly body: string;
  readonly attachments: readonly DocumentAttachment[];
}

/** Body of `POST /projects/{id}/documents` and `PUT /documents/{id}`; no type means the default one. */
export interface DocumentSave {
  readonly title: string;
  readonly typeId?: string | null;
  readonly body?: string | null;
}

export const MAX_DOCUMENT_TITLE = 200;
export const MAX_DOCUMENT_BODY = 50000;

/** Client checks of a document before it is sent (the server re-checks R6); messages keyed like the API's field names. */
export function documentProblems(save: { readonly title: string; readonly body: string }): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const title = save.title.trim();
  if (!title) out['title'] = 'العنوان مطلوب';
  else if (title.length > MAX_DOCUMENT_TITLE) out['title'] = `العنوان حتى ${MAX_DOCUMENT_TITLE} حرف`;
  if (save.body.length > MAX_DOCUMENT_BODY) out['body'] = `النص حتى ${MAX_DOCUMENT_BODY} حرف`;
  return out;
}

/** Newest change first. */
export function sortDocuments(list: readonly DocumentSummary[]): readonly DocumentSummary[] {
  return [...list].sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

/** Active types in their order; the type a document already has stays selectable even when it was deactivated since. */
export function selectableTypes(types: readonly DocumentType[], currentId: string | null = null): readonly DocumentType[] {
  return types
    .filter((t) => t.active || t.id === currentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ar'));
}
