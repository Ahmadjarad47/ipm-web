import { describe, expect, it } from 'vitest';
import { documentProblems, selectableTypes, sortDocuments, DocumentSummary } from './document.models';

describe('document rules', () => {
  it('needs a title of at most 200 characters and a body of at most 50000 (R6)', () => {
    expect(documentProblems({ title: ' ', body: '' })).toEqual({ title: 'العنوان مطلوب' });
    expect(documentProblems({ title: 'x'.repeat(201), body: '' })['title']).toContain('200');
    expect(documentProblems({ title: 'محضر', body: 'x'.repeat(50001) })['body']).toContain('50000');
    expect(documentProblems({ title: 'محضر', body: 'نص' })).toEqual({});
  });

  it('lists the latest change first', () => {
    const doc = (id: string, updatedAt: string) => ({ id, updatedAt, createdAt: '2026-01-01T00:00:00Z' }) as DocumentSummary;
    expect(sortDocuments([doc('a', '2026-02-01T00:00:00Z'), doc('b', '2026-03-01T00:00:00Z')]).map((d) => d.id)).toEqual(['b', 'a']);
  });
});

describe('document types', () => {
  it('offers the active types in order and keeps the current one even when deactivated', () => {
    const t = (id: string, sortOrder: number, active = true) => ({ id, name: id, sortOrder, active, isDefault: false, version: 1 });
    expect(selectableTypes([t('b', 2), t('a', 1), t('x', 0, false)]).map((x) => x.id)).toEqual(['a', 'b']);
    expect(selectableTypes([t('a', 1), t('x', 0, false)], 'x').map((x) => x.id)).toEqual(['x', 'a']);
  });
});
