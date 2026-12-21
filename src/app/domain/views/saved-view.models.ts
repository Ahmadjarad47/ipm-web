/**
 * A saved view of the work-item list kept on the server (R9). `state` is the screen's own JSON (filters, view mode, sort,
 * search); the server only stores it. Private views are their owner's; public ones are seen by the project (or by everyone
 * when `projectId` is `null`) and need `views.publish`.
 */
export interface SavedView<TState = unknown> {
  readonly id: string;
  readonly name: string;
  readonly projectId: string | null;
  readonly isPublic: boolean;
  readonly ownerId: string;
  readonly ownerName: string;
  readonly isMine: boolean;
  /** The caller may rename, overwrite and delete it (its owner, or `views.publish` on a public view). */
  readonly canEdit: boolean;
  readonly state: TState;
  readonly version: number;
}

/** Body of `POST /views` and `PUT /views/{id}`. */
export interface SavedViewSave<TState = unknown> {
  readonly name: string;
  readonly projectId?: string | null;
  readonly isPublic: boolean;
  readonly state: TState;
}

export const MAX_VIEW_NAME = 120;
/** R9: the stored JSON is at most 16 KB. */
export const MAX_VIEW_STATE_BYTES = 16 * 1024;

/** Client checks before a view is sent (the server re-checks R9). */
export function savedViewProblem(name: string, state: unknown): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'اسم العرض مطلوب';
  if (trimmed.length > MAX_VIEW_NAME) return `الاسم حتى ${MAX_VIEW_NAME} حرف`;
  if (new TextEncoder().encode(JSON.stringify(state)).length > MAX_VIEW_STATE_BYTES) return 'العرض أكبر من المسموح؛ قلّل الفلاتر.';
  return null;
}
