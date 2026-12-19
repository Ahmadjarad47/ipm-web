import { describe, expect, it } from 'vitest';
import { arrangeTree, descendantIds, mergeRows, parentCandidates } from './project-tree';

interface P {
  readonly id: string;
  readonly parentId: string | null;
  readonly childCount: number;
  readonly archived: boolean;
  readonly name: string;
}

const p = (id: string, parentId: string | null = null, childCount = 0, archived = false): P => ({ id, parentId, childCount, archived, name: id });

describe('project tree', () => {
  it('draws children under their parent and keeps the order of roots', () => {
    const rows = [p('b'), p('a', null, 2), p('a2', 'a'), p('a1', 'a', 1), p('a1x', 'a1')];
    const tree = arrangeTree(rows, new Set());
    expect(tree.map((r) => `${r.project.id}:${r.depth}`)).toEqual(['b:0', 'a:0', 'a2:1', 'a1:1', 'a1x:2']);
    expect(tree.find((r) => r.project.id === 'a')).toEqual(expect.objectContaining({ hasChildren: true, expanded: true, missingChildren: false }));
  });

  it('treats a project whose parent is not shown as a root', () => {
    const tree = arrangeTree([p('c', 'hidden')], new Set());
    expect(tree).toEqual([expect.objectContaining({ depth: 0, hasChildren: false, expanded: false })]);
  });

  it('hides the children of a collapsed parent, at every depth', () => {
    const rows = [p('a', null, 1), p('a1', 'a', 1), p('a1x', 'a1')];
    const tree = arrangeTree(rows, new Set(['a']));
    expect(tree.map((r) => r.project.id)).toEqual(['a']);
    expect(tree[0]).toEqual(expect.objectContaining({ expanded: false, hasChildren: true }));
  });

  it('marks parents whose sub-projects are not all shown', () => {
    const tree = arrangeTree([p('a', null, 3), p('a1', 'a')], new Set());
    expect(tree[0].missingChildren).toBe(true);
    const folded = arrangeTree([p('z', null, 2)], new Set());
    expect(folded[0]).toEqual(expect.objectContaining({ hasChildren: true, expanded: false, missingChildren: true }));
  });

  it('never loses rows caught in a cycle', () => {
    const tree = arrangeTree([p('x', 'y'), p('y', 'x')], new Set());
    expect(tree.map((r) => r.project.id).sort()).toEqual(['x', 'y']);
  });

  it('merges loaded children without duplicating page rows', () => {
    const page = [p('a', null, 2), p('a1', 'a')];
    expect(mergeRows(page, [p('a1', 'a'), p('a2', 'a'), p('a2', 'a')]).map((r) => r.id)).toEqual(['a', 'a1', 'a2']);
  });

  it('finds descendants and offers only safe parents', () => {
    const all = [p('a'), p('a1', 'a'), p('a1x', 'a1'), p('b'), p('old', null, 0, true), p('locked')];
    expect([...descendantIds(all, 'a')].sort()).toEqual(['a1', 'a1x']);
    const ids = parentCandidates(all, 'a', (id) => id !== 'locked').map((x) => x.id);
    expect(ids).toEqual(['b']);
    expect(parentCandidates(all, null, () => true).map((x) => x.id)).toEqual(['a', 'a1', 'a1x', 'b', 'locked']);
  });
});
