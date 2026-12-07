import { describe, expect, it } from 'vitest';
import { addToSelection, isImageName, MAX_COMMENT_FILES } from './comment-attachments';

const policy = { attachmentMaxMb: 1, attachmentExtensions: ['pdf', 'png', 'txt'] };
const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);

describe('comment attachment helpers', () => {
  it('previews only png/jpg/jpeg/gif, never svg', () => {
    expect(['a.PNG', 'b.jpg', 'c.jpeg', 'd.gif'].every(isImageName)).toBe(true);
    expect(['x.svg', 'y.pdf', 'z'].some(isImageName)).toBe(false);
  });

  it('accepts valid files and reports the rejected ones in Arabic', () => {
    const r = addToSelection([], [file('a.pdf'), file('b.exe'), file('c.txt', 2 * 1024 * 1024), file('d.png', 0)], policy);
    expect(r.files.map((f) => f.name)).toEqual(['a.pdf']);
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0]).toContain('b.exe');
  });

  it(`never goes past ${MAX_COMMENT_FILES} files`, () => {
    const current = [file('1.pdf'), file('2.pdf'), file('3.pdf'), file('4.pdf')];
    const r = addToSelection(current, [file('5.pdf'), file('6.pdf')], policy);
    expect(r.files).toHaveLength(MAX_COMMENT_FILES);
    expect(r.errors).toEqual([expect.stringContaining('6.pdf')]);
  });
});
