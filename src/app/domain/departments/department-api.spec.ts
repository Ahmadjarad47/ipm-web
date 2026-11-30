import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { User } from '@domain/users/user.models';
import { UsersApi } from '@domain/users/user.api';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { assigneeDepartmentsFor } from './assignee-departments';
import { DepartmentsApi } from './department.api';

describe('Departments in the domain services', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const request = (method: string, path: string) =>
    http.expectOne((r) => r.method === method && r.url.endsWith(path));

  it('reads every department from the lookup and names `isActive` as `active`', () => {
    let received: readonly unknown[] = [];
    TestBed.inject(DepartmentsApi)
      .all()
      .subscribe((all) => (received = all));

    request('GET', '/departments/lookup').flush([
      { id: 'd1', name: 'IT', isActive: false, isDefault: false },
    ]);
    expect(received).toEqual([
      expect.objectContaining({ id: 'd1', name: 'IT', active: false, description: '' }),
    ]);
  });

  it('lists with the search and the active filter', () => {
    TestBed.inject(DepartmentsApi)
      .list({ page: 2, pageSize: 10, search: 'qa', filters: { active: false } })
      .subscribe();

    const pending = request('GET', '/departments');
    const sent = pending.request;
    expect(sent.params.get('q')).toBe('qa');
    expect(sent.params.get('active')).toBe('false');
    expect(sent.params.get('page')).toBe('2');
    pending.flush({ items: [], total: 0, page: 2, pageSize: 10 });
  });

  it('updates with PUT and If-Match, sending only the name and description', () => {
    TestBed.inject(DepartmentsApi).update('d1', { name: 'New', version: 4 }).subscribe();

    request('GET', '/departments/d1').flush({
      id: 'd1',
      name: 'Old',
      description: 'x',
      isActive: true,
      isDefault: false,
      version: 9,
    });
    const put = request('PUT', '/departments/d1');
    expect(put.request.headers.get('If-Match')).toBe('"4"');
    expect(put.request.body).toEqual({ name: 'New', description: 'x' });
    put.flush({ id: 'd1', name: 'New', isActive: true, isDefault: false, version: 10 });
  });

  it('deactivates a list row with the version it reads first', () => {
    TestBed.inject(DepartmentsApi).deactivate('d1').subscribe();

    const record = { id: 'd1', name: 'IT', isActive: true, isDefault: false, version: 6 };
    request('GET', '/departments/d1').flush(record);
    const post = request('POST', '/departments/d1/deactivate');
    expect(post.request.headers.get('If-Match')).toBe('"6"');
    post.flush(null);
    request('GET', '/departments/d1').flush({ ...record, isActive: false, version: 7 });
  });

  it('activates with the given version', () => {
    TestBed.inject(DepartmentsApi).activate('d1', 3).subscribe();

    const post = request('POST', '/departments/d1/activate');
    expect(post.request.headers.get('If-Match')).toBe('"3"');
    post.flush(null);
    request('GET', '/departments/d1').flush({ id: 'd1', name: 'IT', isActive: true });
  });

  it('asks for the members and gives each row an identity', () => {
    let ids: readonly string[] = [];
    TestBed.inject(DepartmentsApi)
      .members('d1', { page: 1, pageSize: 20, includeFormer: true })
      .subscribe((page) => (ids = page.items.map((m) => m.id)));

    const pending = request('GET', '/departments/d1/members');
    const sent = pending.request;
    expect(sent.params.get('includeFormer')).toBe('true');
    expect(sent.params.get('pageSize')).toBe('20');
    pending.flush({
      items: [{ userId: 'u1', name: 'A', title: null, isActive: true, from: 'f', to: null }],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    expect(ids).toEqual(['u1:f']);
  });

  it('maps the archive query to the parameters of the API', () => {
    let ids: readonly string[] = [];
    TestBed.inject(DepartmentsApi)
      .archive('d1', {
        page: 1,
        pageSize: 50,
        search: 'ERP',
        sort: { field: 'completedAt', direction: 'desc' },
        projectId: 'p1',
        assigneeId: 'u1',
        statusCategory: ['active', 'done'],
        from: '2026-01-01',
        includeArchived: false,
      })
      .subscribe((page) => (ids = page.items.map((row) => row.id)));

    const pending = request('GET', '/departments/d1/archive');
    const sent = pending.request;
    expect(Object.fromEntries(sent.params.keys().map((k) => [k, sent.params.get(k)]))).toEqual({
      page: '1',
      pageSize: '50',
      q: 'ERP',
      sort: 'completedAt',
      desc: 'true',
      projectId: 'p1',
      assigneeId: 'u1',
      statusCategory: 'active,done',
      from: '2026-01-01',
      includeArchived: 'false',
    });
    pending.flush({ items: [{ workItemId: 'w1' }], total: 1, page: 1, pageSize: 50 });
    expect(ids).toEqual(['w1']);
  });

  it('leaves unchosen stats filters out', () => {
    TestBed.inject(DepartmentsApi)
      .stats('d1', { projectId: '', statusCategory: [], to: '2026-02-01' })
      .subscribe();

    const pending = request('GET', '/departments/d1/stats');
    const sent = pending.request;
    expect(sent.params.keys()).toEqual(['to']);
    pending.flush({});
  });

  it('sends the department of a user only when it changes', () => {
    const api = TestBed.inject(UsersApi);
    const current = {
      id: 'u1',
      username: 'x',
      name: 'o',
      email: 'e',
      isActive: true,
      departmentId: 'd1',
      version: 3,
    };

    api.update('u1', { departmentId: 'd2', version: 3 }).subscribe();
    request('GET', '/users/u1').flush(current);
    const transfer = request('PUT', '/users/u1');
    expect(transfer.request.body).toEqual({
      name: 'o',
      email: 'e',
      title: '',
      managerId: null,
      departmentId: 'd2',
    });
    transfer.flush({});
    request('GET', '/users/u1').flush(current);

    api.update('u1', { name: 'n', departmentId: 'd1', version: 3 }).subscribe();
    request('GET', '/users/u1').flush(current);
    expect(request('PUT', '/users/u1').request.body).not.toHaveProperty('departmentId');
  });

  it('reads the department history of a user', () => {
    TestBed.inject(UsersApi).departmentHistory('u1').subscribe();

    request('GET', '/users/u1/department-history').flush([]);
  });

  it('sends the assignee departments of a work item only when there are some', () => {
    const api = TestBed.inject(WorkItemsApi);
    const picked = [{ userId: 'u1', departmentId: 'd1' }];

    api.update('w1', { assigneeIds: ['u1'], assigneeDepartments: picked, version: 2 }).subscribe();
    request('GET', '/work-items/w1').flush({ id: 'w1', version: 2 });
    const put = request('PUT', '/work-items/w1');
    expect(put.request.body.assigneeDepartments).toEqual(picked);
    put.flush({});

    api.update('w1', { assigneeDepartments: [], version: 2 }).subscribe();
    request('GET', '/work-items/w1').flush({ id: 'w1', version: 2 });
    const plain = request('PUT', '/work-items/w1');
    expect(plain.request.body).not.toHaveProperty('assigneeDepartments');
    plain.flush({});
  });

  it('reads the assignment history of a work item', () => {
    TestBed.inject(WorkItemsApi).assignments('w1').subscribe();

    request('GET', '/work-items/w1/assignments').flush([]);
  });
});

describe('assigneeDepartmentsFor', () => {
  const users = new Map([
    ['u1', { departmentId: 'd1' }],
    ['u2', { departmentId: '' }],
  ]);
  const lookup = {
    get: (id: string | null | undefined) => users.get(id ?? '') as User | undefined,
  };

  it('pairs each added assignee once with their department', () => {
    expect(assigneeDepartmentsFor(['u1', 'u1'], lookup)).toEqual([
      { userId: 'u1', departmentId: 'd1' },
    ]);
  });

  it('leaves out people whose department is unknown', () => {
    expect(assigneeDepartmentsFor(['u2', 'ghost'], lookup)).toEqual([]);
  });
});
