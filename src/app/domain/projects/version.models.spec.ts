import { describe, expect, it } from 'vitest';
import { assignableVersions, ProjectVersion, sortVersions } from './version.models';

const v = (id: string, status: ProjectVersion['status'], dueDate: string | null = null, name = id): ProjectVersion => ({
  id,
  projectId: 'p',
  name,
  description: '',
  startDate: null,
  dueDate,
  status,
  workItemCount: 0,
  doneCount: 0,
  percent: null,
  version: 1,
});

describe('versions', () => {
  it('offers only open versions, keeping the one already linked', () => {
    const list = [v('a', 'open'), v('b', 'locked'), v('c', 'closed')];
    expect(assignableVersions(list).map((x) => x.id)).toEqual(['a']);
    expect(assignableVersions(list, 'c').map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('sorts open first, then by due date (none last), then by name', () => {
    const list = [v('c', 'closed', '2026-01-01'), v('n', 'open'), v('x', 'open', '2026-03-01'), v('l', 'locked', '2026-02-01'), v('w', 'open', '2026-02-01')];
    expect(sortVersions(list).map((x) => x.id)).toEqual(['w', 'x', 'n', 'l', 'c']);
  });
});
