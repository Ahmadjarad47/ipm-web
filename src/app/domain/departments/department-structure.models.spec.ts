import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  DepartmentFolder,
  folderNameError,
  folderPath,
  precheckUpload,
  subtreeCounts,
} from './department-structure.models';

const f = (id: string, name: string, parentId: string | null = null, fileCount = 0): DepartmentFolder => ({
  id,
  name,
  parentId,
  fileCount,
  version: 1,
});

const flat = [
  f('fw', 'Firmware', null, 1),
  f('build', 'Build', 'fw', 2),
  f('src', 'Source Code', 'fw', 3),
  f('man', 'Manuals', null, 4),
  f('ar', 'ب فولدر', null),
  f('a2', 'أ فولدر', null),
];

describe('buildFolderTree', () => {
  it('nests folders under their parents with depths, siblings by Arabic-aware name', () => {
    const tree = buildFolderTree(flat);
    expect(tree.map((n) => n.folder.id)).toEqual(['a2', 'ar', 'fw', 'man']);
    const fw = tree.find((n) => n.folder.id === 'fw')!;
    expect(fw.depth).toBe(0);
    expect(fw.children.map((c) => [c.folder.id, c.depth])).toEqual([
      ['build', 1],
      ['src', 1],
    ]);
  });

  it('treats a folder whose parent is missing as a root', () => {
    const tree = buildFolderTree([f('x', 'Orphan', 'gone'), f('y', 'Child', 'x')]);
    expect(tree).toHaveLength(1);
    expect(tree[0].folder.id).toBe('x');
    expect(tree[0].children[0].folder.id).toBe('y');
  });

  it('does not loop on a cycle', () => {
    expect(() => buildFolderTree([f('a', 'A', 'b'), f('b', 'B', 'a')])).not.toThrow();
  });
});

describe('folderPath', () => {
  it('lists the folders from the root down', () => {
    expect(folderPath('src', flat).map((x) => x.id)).toEqual(['fw', 'src']);
  });

  it('is empty for no or an unknown folder', () => {
    expect(folderPath(null, flat)).toEqual([]);
    expect(folderPath('nope', flat)).toEqual([]);
  });
});

describe('subtreeCounts', () => {
  it('counts the folder itself, every folder below, and their direct files', () => {
    expect(subtreeCounts('fw', flat)).toEqual({ folders: 3, files: 6 });
    expect(subtreeCounts('man', flat)).toEqual({ folders: 1, files: 4 });
  });
});

describe('folderNameError', () => {
  it('accepts a normal name', () => {
    expect(folderNameError('  Circuit Design ')).toBeNull();
    expect(folderNameError('أ'.repeat(120))).toBeNull();
  });

  it.each(['', '   ', 'a/b', 'a\\b', '.', '..', 'x'.repeat(121), 'a\u0007b'])('refuses %j', (name) => {
    expect(folderNameError(name)).not.toBeNull();
  });
});

describe('precheckUpload', () => {
  const file = (name: string, size: number) => new File([new Uint8Array(Math.min(size, 4))], name);

  it('accepts any extension', () => {
    expect(precheckUpload([file('a.hex', 1), file('b.exe', 1)])).toBeNull();
  });

  it('refuses more than 10 files and an empty file', () => {
    expect(precheckUpload(Array.from({ length: 11 }, (_, i) => file(`${i}.bin`, 1)))).toContain('10');
    expect(precheckUpload([new File([], 'empty.bin')])).toContain('empty.bin');
  });

  it('refuses a file over 200 MB', () => {
    const big = file('big.bin', 1);
    Object.defineProperty(big, 'size', { value: 201 * 1024 * 1024 });
    expect(precheckUpload([big])).toContain('big.bin');
  });
});
