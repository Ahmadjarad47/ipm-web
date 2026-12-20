import { describe, expect, it } from 'vitest';
import { documentProblems, sortDocuments, DocumentSummary } from './document.models';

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
