import { concatMap, finalize, from, map, Observable, of, share, switchMap, toArray } from 'rxjs';
import { FilterValue, Sort } from '@core/models/entity.model';
import { SavedViewsApi } from '@domain/views/saved-view.api';
import { SavedView } from '@domain/views/saved-view.models';
import { WorkItem } from '@domain/work-items/work-item.models';
import { ViewMode } from './work-item-filters';

/** Everything a saved view restores: filters, view mode, sort and search text (the `state` JSON kept by the server). */
export interface ViewState {
  readonly filters: Readonly<Record<string, FilterValue>>;
  readonly view: ViewMode;
  readonly sort?: Sort<WorkItem>;
  readonly search?: string;
}

/** A view saved in this browser before views moved to the server (`ipm.views.<userId>`). */
export interface LocalView {
  readonly id: string;
  readonly name: string;
  readonly state: ViewState;
}

/** The user's default view: which one, and its state so the list can open with it before the server answers. Stays in the browser. */
export interface DefaultView {
  readonly id: string;
  readonly state: ViewState;
}

export const localViewsKey = (userId: string): string => `ipm.views.${userId}`;
export const defaultViewKey = (userId: string): string => `ipm.views.default.${userId}`;

export function readLocalViews(userId: string): readonly LocalView[] {
  try {
    const raw = localStorage.getItem(localViewsKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as LocalView[]).filter((v) => typeof v?.id === 'string' && typeof v?.name === 'string' && !!v.state) : [];
  } catch {
    return [];
  }
}

function clearLocalViews(userId: string): void {
  try {
    localStorage.removeItem(localViewsKey(userId));
  } catch {
    /* storage unavailable: nothing to clear */
  }
}

export function readDefaultView(userId: string): DefaultView | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(defaultViewKey(userId)) ?? 'null') as DefaultView | null;
    return parsed && typeof parsed.id === 'string' && parsed.state ? parsed : null;
  } catch {
    return null;
  }
}

export function writeDefaultView(userId: string, value: DefaultView | null): void {
  try {
    if (value) localStorage.setItem(defaultViewKey(userId), JSON.stringify(value));
    else localStorage.removeItem(defaultViewKey(userId));
  } catch {
    /* storage unavailable: the default is not persisted */
  }
}

/** The user's default saved view, applied when the list opens without URL parameters. */
export function loadDefaultView(userId: string): ViewState | null {
  return readDefaultView(userId)?.state ?? null;
}

/** Order-independent fingerprint of a state: the list is "dirty" when the current state no longer matches the applied view. */
export const canonicalState = (s: ViewState): string =>
  JSON.stringify({ f: Object.entries(s.filters).sort(([a], [b]) => a.localeCompare(b)), v: s.view, s: s.sort ?? null, q: s.search ?? '' });

/** The browser views to upload: those with no view of mine of the same name on the server yet. */
export function viewsToUpload(local: readonly LocalView[], server: readonly SavedView[]): readonly LocalView[] {
  const mine = new Set(server.filter((v) => v.isMine).map((v) => v.name.trim()));
  const seen = new Set<string>();
  return local.filter((v) => {
    const name = v.name.trim();
    if (!name || mine.has(name) || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/** Where the old default now lives: the uploaded copy, or my server view of the same name. */
export function remapDefault(old: DefaultView | null, local: readonly LocalView[], server: readonly SavedView[]): DefaultView | null {
  if (!old) return null;
  const was = local.find((v) => v.id === old.id);
  if (!was) return old;
  const now = server.find((v) => v.isMine && v.name.trim() === was.name.trim());
  return now ? { id: now.id, state: old.state } : old;
}

const running = new Map<string, Observable<void>>();

/**
 * One-time move of the views saved in this browser to the server (decision 16 §8.3): each becomes a private view unless I
 * already have one of that name; then the browser copy is cleared and the default view points at the server copy.
 * Nothing to move (or already moved) answers at once; a failure keeps the browser copy for the next try.
 */
export function migrateLocalViews(api: SavedViewsApi, userId: string): Observable<void> {
  const local = readLocalViews(userId);
  if (!local.length) return of(undefined);
  const pending = running.get(userId);
  if (pending) return pending;
  const run$ = api.list().pipe(
    switchMap((server) =>
      from(viewsToUpload(local, server)).pipe(
        concatMap((v) => api.create({ name: v.name.trim(), projectId: null, isPublic: false, state: v.state })),
        toArray(),
        map((created) => [...server, ...created.map((c) => ({ ...c, isMine: true }))]),
      ),
    ),
    map((all) => {
      writeDefaultView(userId, remapDefault(readDefaultView(userId), local, all));
      clearLocalViews(userId);
    }),
    finalize(() => running.delete(userId)),
    share(),
  );
  running.set(userId, run$);
  return run$;
}

/** Test hook: forget migrations in flight. */
export function resetViewMigrations(): void {
  running.clear();
}
