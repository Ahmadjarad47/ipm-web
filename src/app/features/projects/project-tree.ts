import { ProjectSummary } from '@domain/projects/project.models';

type TreeProject = Pick<ProjectSummary, 'id' | 'parentId' | 'childCount'>;

/** One row of the projects list drawn as a tree. */
export interface TreeRow<T extends TreeProject = ProjectSummary> {
  readonly project: T;
  /** 0 for a root of the shown set; children of a shown parent are one deeper. */
  readonly depth: number;
  /** The project has sub-projects (shown or not). */
  readonly hasChildren: boolean;
  /** Its children are drawn under it right now. */
  readonly expanded: boolean;
  /** Some of its sub-projects are not in the shown set (another page, or not loaded yet). */
  readonly missingChildren: boolean;
}

/** The page rows plus sub-projects loaded on demand; a project already on the page wins over a loaded copy. */
export function mergeRows<T extends TreeProject>(page: readonly T[], loaded: readonly T[]): readonly T[] {
  const seen = new Set(page.map((p) => p.id));
  const extra: T[] = [];
  for (const p of loaded) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    extra.push(p);
  }
  return [...page, ...extra];
}

/**
 * Orders `rows` as a tree: each project whose parent is in the set is drawn right under it (in the set's order), the rest
 * are roots in their original order. A parent listed in `collapsed` hides its children. Cycles in bad data are cut.
 */
export function arrangeTree<T extends TreeProject>(rows: readonly T[], collapsed: ReadonlySet<string>): readonly TreeRow<T>[] {
  const ids = new Set(rows.map((r) => r.id));
  const childrenOf = new Map<string, T[]>();
  for (const r of rows) {
    if (r.parentId && ids.has(r.parentId) && r.parentId !== r.id) {
      const list = childrenOf.get(r.parentId) ?? [];
      list.push(r);
      childrenOf.set(r.parentId, list);
    }
  }
  const out: TreeRow<T>[] = [];
  const visited = new Set<string>();
  const visit = (p: T, depth: number): void => {
    if (visited.has(p.id)) return;
    visited.add(p.id);
    const shown = childrenOf.get(p.id) ?? [];
    const hasChildren = shown.length > 0 || p.childCount > 0;
    const expanded = shown.length > 0 && !collapsed.has(p.id);
    out.push({ project: p, depth, hasChildren, expanded, missingChildren: p.childCount > shown.length });
    if (expanded) for (const c of shown) visit(c, depth + 1);
  };
  for (const r of rows) if (!r.parentId || !ids.has(r.parentId) || r.parentId === r.id) visit(r, 0);
  // Anything left belongs to a cycle in the data: show it flat rather than lose it.
  for (const r of rows) if (!visited.has(r.id) && !isHiddenByCollapse(r, rows, collapsed)) visit(r, 0);
  return out;
}

/** True when an ancestor of `p` inside the set is collapsed (its row is hidden on purpose, not lost). */
function isHiddenByCollapse<T extends TreeProject>(p: T, rows: readonly T[], collapsed: ReadonlySet<string>): boolean {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const seen = new Set<string>();
  let parentId = p.parentId;
  while (parentId && byId.has(parentId) && !seen.has(parentId)) {
    if (collapsed.has(parentId)) return true;
    seen.add(parentId);
    parentId = byId.get(parentId)!.parentId;
  }
  return false;
}

/** Ids of every project under `id` (children, grandchildren…), from a flat list. */
export function descendantIds(all: readonly Pick<ProjectSummary, 'id' | 'parentId'>[], id: string): ReadonlySet<string> {
  const childrenOf = new Map<string, string[]>();
  for (const p of all) {
    if (!p.parentId) continue;
    const list = childrenOf.get(p.parentId) ?? [];
    list.push(p.id);
    childrenOf.set(p.parentId, list);
  }
  const out = new Set<string>();
  const stack = [...(childrenOf.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (out.has(next) || next === id) continue;
    out.add(next);
    stack.push(...(childrenOf.get(next) ?? []));
  }
  return out;
}

/**
 * Projects that may become the parent of `selfId` (or of a new project when `selfId` is null): not archived, not itself or one
 * of its descendants (no cycles), and editable by the caller. Sorted by name.
 */
export function parentCandidates<T extends Pick<ProjectSummary, 'id' | 'parentId' | 'archived' | 'name'>>(
  all: readonly T[],
  selfId: string | null,
  canEdit: (projectId: string) => boolean,
): readonly T[] {
  const blocked = selfId ? descendantIds(all, selfId) : new Set<string>();
  return all
    .filter((p) => !p.archived && p.id !== selfId && !blocked.has(p.id) && canEdit(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}
