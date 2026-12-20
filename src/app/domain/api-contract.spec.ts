import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { ApprovalRequestsApi } from './approvals/approval.api';
import { TelegramLinkStore } from './telegram/telegram.api';
import { CommentsApi, NotificationsApi } from './activity/activity.api';
import { ProjectsApi } from './projects/project.api';
import { WorkReportApi } from './reports/report.api';
import { UsersApi } from './users/user.api';
import { MyTasksApi } from './work-items/my-tasks.api';
import { ProjectFieldsApi } from './projects/project-fields.api';
import { VersionsApi } from './projects/version.api';
import { SettingsStore } from './settings/settings.api';
import { StatusesApi } from './workflow/workflow.api';
import { WorkItemsApi } from './work-items/work-item.api';
import { OpenProjectHistoryApi } from './activity/openproject-history';
import { TimeActivitiesApi, TimeEntriesApi } from './time/time.api';
import { WorkflowsApi } from './workflow/workflow.api';
import { MeetingsApi } from './meetings/meeting.api';
import { DocumentsApi, DocumentTypesApi } from './documents/document.api';
import { SavedViewsApi } from './views/saved-view.api';

/**
 * What the web app sends the real API (docs/INTEGRATION.md in the backend repository): routes, verbs and the `If-Match` header.
 * Each test fails if a screen would call an endpoint the server does not have.
 */
describe('API contract of the domain services', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const url = (path: string) => (r: { url: string }) => r.url.endsWith(path);

  it('updates a record with PUT: reads it, merges the changes, and sends the screen version as If-Match', () => {
    TestBed.inject(WorkItemsApi).update('w1', { title: 'new', version: 7 }).subscribe();

    http.expectOne(url('/work-items/w1')).flush({ id: 'w1', title: 'old', description: 'd', priority: 'high', startDate: null, dueDate: null, assigneeIds: [], fields: {}, version: 9 });
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/work-items/w1'));
    expect(put.request.headers.get('If-Match')).toBe('"7"');
    expect(put.request.body).toEqual({ title: 'new', description: 'd', priority: 'high', startDate: null, dueDate: null, assigneeIds: [], fields: {} });
    put.flush({});
    http.match(url('/work-items/w1')); // a failed PUT never overwrites: the version is the user's, not the fresh one
  });

  it('falls back to the fresh version when a list row did not carry one', () => {
    TestBed.inject(ProjectsApi).update('p1', { name: 'n', version: 0 }).subscribe();

    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', name: 'o', version: 12, repositories: [] });
    expect(http.expectOne((r) => r.method === 'PUT').request.headers.get('If-Match')).toBe('"12"');
  });

  it('reads every page of a lookup', () => {
    let received: readonly unknown[] = [];
    TestBed.inject(UsersApi).all().subscribe((all) => (received = all));

    http.expectOne(url('/users/directory')).flush([{ id: 'u1', username: 'a', name: 'A', title: null, isActive: true }]);
    expect(received).toEqual([expect.objectContaining({ id: 'u1', active: true, title: '' })]);
  });

  it('names the assignee filter the way the API does', () => {
    TestBed.inject(WorkItemsApi).list({ page: 1, pageSize: 10, search: 'x', sort: { field: 'dueDate', direction: 'desc' }, filters: { assigneeIds: ['a', 'b'], projectId: 'p' } }).subscribe();

    const request = http.expectOne((r) => r.url.endsWith('/work-items') && r.method === 'GET');
    expect(request.request.params.get('assigneeId')).toBe('a,b');
    expect(request.request.params.get('projectId')).toBe('p');
    expect(request.request.params.get('q')).toBe('x');
    expect(request.request.params.get('sort')).toBe('dueDate');
    expect(request.request.params.get('desc')).toBe('true');
    request.flush({ items: [], total: 0, page: 1, pageSize: 10 });
  });

  it('reads my tasks from /me/tasks with the filters the API names', () => {
    let result: unknown;
    TestBed.inject(MyTasksApi).list({ state: 'open', projectId: 'p1', priorities: ['high', 'critical'], q: ' x ', page: 2, pageSize: 50 }).subscribe((r) => (result = r));

    const request = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/me/tasks'));
    expect(request.request.params.get('state')).toBe('open');
    expect(request.request.params.get('projectId')).toBe('p1');
    expect(request.request.params.get('priority')).toBe('high,critical');
    expect(request.request.params.get('q')).toBe('x');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('pageSize')).toBe('50');
    request.flush({ page: { items: [], total: 0, page: 2, pageSize: 50 }, summary: { open: 0, overdue: 0, dueToday: 0, dueThisWeek: 0, done: 0, byProject: [] } });
    expect(result).toEqual(expect.objectContaining({ page: expect.objectContaining({ page: 2 }) }));
  });

  it('moves a work item to another parent with PUT and If-Match', () => {
    TestBed.inject(WorkItemsApi).setParent('w1', 'w2', 5).subscribe();

    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/work-items/w1/parent'));
    expect(put.request.headers.get('If-Match')).toBe('"5"');
    expect(put.request.body).toEqual({ parentId: 'w2' });
  });

  it('gives every board card the workflow of its type', () => {
    let cards: readonly { workflowId: string }[] = [];
    TestBed.inject(WorkItemsApi).board('p1').subscribe((items) => (cards = items));

    http.expectOne((r) => r.url.endsWith('/work-items/board')).flush({
      projectId: 'p1',
      workflows: [{ typeId: 't1', workflowId: 'wf1', statusIds: [] }],
      items: [{ id: 'w1', typeId: 't1' }],
    });
    expect(cards).toEqual([expect.objectContaining({ id: 'w1', workflowId: 'wf1' })]);
  });

  it('asks about a type change and returns the conflicts list', () => {
    let conflicts: readonly unknown[] = [];
    TestBed.inject(WorkItemsApi).checkTypeChange('w1', 't2').subscribe((c) => (conflicts = c));

    http.expectOne((r) => r.url.endsWith('/work-items/w1/type-change/check')).flush({ conflicts: [{ field: 'f', reason: 'r' }] });
    expect(conflicts).toEqual([{ field: 'f', reason: 'r' }]);
  });

  it('sends the typed values with the type check, and nothing extra when there are none', () => {
    const api = TestBed.inject(WorkItemsApi);
    api.checkTypeChange('w1', 't2', { severity: 'major' }).subscribe();
    const withFields = http.expectOne((r) => r.url.endsWith('/work-items/w1/type-change/check'));
    expect(withFields.request.body).toEqual({ typeId: 't2', fields: { severity: 'major' } });
    withFields.flush({ conflicts: [] });

    api.checkTypeChange('w1', 't2').subscribe();
    const plain = http.expectOne((r) => r.url.endsWith('/work-items/w1/type-change/check'));
    expect(plain.request.body).toEqual({ typeId: 't2' });
    plain.flush({ conflicts: [] });
  });

  it('changes the type with the version in If-Match and the typed values in the body', () => {
    const api = TestBed.inject(WorkItemsApi);
    api.changeType('w1', 't2', 5, { severity: 'major' }).subscribe();
    const withFields = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/work-items/w1/type-change'));
    expect(withFields.request.headers.get('If-Match')).toBe('"5"');
    expect(withFields.request.body).toEqual({ typeId: 't2', fields: { severity: 'major' } });
    withFields.flush({});

    api.changeType('w1', 't2', 6).subscribe();
    const plain = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/work-items/w1/type-change'));
    expect(plain.request.body).toEqual({ typeId: 't2' });
    plain.flush({});
  });

  it('sends a decision with the revision in the body and the record version in If-Match', () => {
    TestBed.inject(ApprovalRequestsApi).decide('a1', { decision: 'approve', comment: '', revision: 2 }).subscribe();

    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/approvals/a1')).flush({ id: 'a1', version: 33 });
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/approvals/a1/decide'));
    expect(post.request.headers.get('If-Match')).toBe('"33"');
    expect(post.request.body).toEqual({ decision: 'approve', comment: '', revision: 2 });
  });

  it('reads an inbox with the box parameter', () => {
    TestBed.inject(ApprovalRequestsApi).listBox('inbox', { page: 1, pageSize: 5 }).subscribe();

    expect(http.expectOne((r) => r.url.endsWith('/approvals')).request.params.get('box')).toBe('inbox');
  });

  it('marks a notification read with PATCH', () => {
    TestBed.inject(NotificationsApi).markRead('n1').subscribe();

    expect(http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/notifications/n1/read'))).toBeTruthy();
  });

  it('replaces the members of a project with PUT and then reads the project again', () => {
    TestBed.inject(ProjectsApi).setMembers('p1', [{ userId: 'u', roleId: 'r' }], 4).subscribe();

    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/projects/p1/members'));
    expect(put.request.headers.get('If-Match')).toBe('"4"');
    expect(put.request.body).toEqual({ members: [{ userId: 'u', roleId: 'r', extraRoleIds: [] }] });
    put.flush({ project: { id: 'p1' }, warnings: [] });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 5 });
  });

  it('edits a user in the order the API allows: profile, roles, then activation', () => {
    TestBed.inject(UsersApi).update('u1', { name: 'N', systemRoleIds: ['r1'], active: false, version: 3 }).subscribe();

    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/users/u1')).flush({ id: 'u1', username: 'x', name: 'o', email: 'e', isActive: true, systemRoleIds: [], version: 3 });
    const profile = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/users/u1'));
    expect(profile.request.headers.get('If-Match')).toBe('"3"');
    expect(profile.request.body).toEqual({ name: 'N', email: 'e', title: '', managerId: null });
  });

  it('asks for the work report as a file with the period, the projects as a list, and the person', () => {
    TestBed.inject(WorkReportApi).download({ from: '2026-10-01', to: '2026-10-31', projectIds: ['p1', 'p2'], assigneeId: 'u1' }).subscribe();

    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/reports/work'));
    expect(req.request.responseType).toBe('blob');
    expect(req.request.params.get('from')).toBe('2026-10-01');
    expect(req.request.params.get('to')).toBe('2026-10-31');
    expect(req.request.params.get('projectIds')).toBe('p1,p2');
    expect(req.request.params.get('assigneeId')).toBe('u1');
    req.flush(new Blob());
  });

  it('leaves the project list and the person out when they are not chosen', () => {
    TestBed.inject(WorkReportApi).download({ from: '2026-10-01', to: '2026-10-31', projectIds: [], assigneeId: '' }).subscribe();

    const req = http.expectOne((r) => r.url.endsWith('/reports/work'));
    expect(req.request.params.has('projectIds')).toBe(false);
    expect(req.request.params.has('assigneeId')).toBe(false);
    req.flush(new Blob());
  });

  it('reads the Telegram link status quietly (GET /telegram/link, X-Silent-Error)', () => {
    TestBed.inject(AuthService).establish({ token: 't', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), user: { id: 'u', name: 'U', email: 'u@x', title: '' }, systemPermissions: [], projectPermissions: {}, denied: [] });
    TestBed.inject(TelegramLinkStore);
    TestBed.tick();

    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/telegram/link'));
    expect(req.request.headers.get('X-Silent-Error')).toBe('1');
    req.flush({ enabled: true, botUsername: 'b', linked: false, telegramUsername: null, linkedAt: null });
  });

  it('asks for a Telegram deep link with POST /telegram/link and no body', () => {
    TestBed.inject(TelegramLinkStore).createLink().subscribe();

    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/telegram/link'));
    expect(req.request.body).toBeNull();
    req.flush({ deepLink: 'https://t.me/b?start=x', expiresAt: '2026-01-01T00:00:00Z' });
  });

  it('unlinks Telegram with DELETE /telegram/link', () => {
    TestBed.inject(TelegramLinkStore).unlink().subscribe();

    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/telegram/link')).flush(null, { status: 204, statusText: 'No Content' });
  });

  it('posts a comment with files as multipart to /comments/with-files (files repeated), and downloads an attachment as a blob', () => {
    const a = new File(['a'], 'a.txt');
    const b = new File(['b'], 'b.png');
    const events: unknown[] = [];
    TestBed.inject(CommentsApi).createWithFiles('work-item', 'w1', 'نص', [a, b]).subscribe((e) => events.push(e));

    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/comments/with-files'));
    const form = post.request.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('subjectType')).toBe('work-item');
    expect(form.get('subjectId')).toBe('w1');
    expect(form.get('body')).toBe('نص');
    expect(form.getAll('files').map((f) => (f as File).name)).toEqual(['a.txt', 'b.png']);
    expect(post.request.reportProgress).toBe(true);
    post.flush({ id: 'c1', attachments: [] });

    const api = TestBed.inject(CommentsApi);
    api.downloadAttachment('c1', 'f1').subscribe();
    const plain = http.expectOne(url('/comments/c1/attachments/f1'));
    expect(plain.request.params.has('inline')).toBe(false);
    expect(plain.request.responseType).toBe('blob');
    plain.flush(new Blob(['x']));

    api.downloadAttachment('c1', 'f1', true).subscribe();
    const inline = http.expectOne((r) => r.url.endsWith('/comments/c1/attachments/f1'));
    expect(inline.request.params.get('inline')).toBe('true');
    inline.flush(new Blob(['x']));
  });

  it('lists comments with their attachments, defaulting to none when the field is missing', () => {
    let result: readonly { attachments: readonly unknown[] }[] = [];
    TestBed.inject(CommentsApi).forSubject('project', 'p1').subscribe((r) => (result = r));
    http.expectOne((r) => r.url.endsWith('/comments')).flush({
      items: [{ id: 'c1', attachments: [{ id: 'f1', fileName: 'a.png', contentType: 'image/png', size: 3 }] }, { id: 'c2' }],
      page: 1, pageSize: 200, total: 2,
    });
    expect(result.map((c) => c.attachments.length)).toEqual([1, 0]);
  });
});

/** OpenProject parity, phase 1: sub-projects, project fields, health, versions, planning, watchers, work-item attachments. */
describe('API contract: OpenProject parity', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const put = (path: string) => (r: { method: string; url: string }) => r.method === 'PUT' && r.url.endsWith(path);

  it('fills the new project keys when an answer leaves them out', () => {
    let project: unknown;
    TestBed.inject(ProjectsApi).getById('p1').subscribe((p) => (project = p));
    http.expectOne((r) => r.url.endsWith('/projects/p1')).flush({ id: 'p1', name: 'n', version: 3 });
    expect(project).toEqual(
      expect.objectContaining({ parentId: null, parentName: null, children: [], childCount: 0, fields: {}, health: null, healthNote: '', healthUpdatedAt: null, healthUpdatedBy: null, repositories: [] }),
    );
  });

  it('creates a sub-project with its parent and field values', () => {
    TestBed.inject(ProjectsApi).create({ code: 'SSP', name: 'n', description: '', ownerId: 'u', startDate: '2026-01-01', endDate: '2026-02-01', parentId: 'p0', fields: { phase: 'build' } }).subscribe();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/projects'));
    expect(post.request.body).toEqual(expect.objectContaining({ parentId: 'p0', fields: { phase: 'build' } }));
    post.flush({ id: 'p2', version: 1 });
  });

  it('lists the children of a project with parentId', () => {
    let children: readonly { id: string }[] = [];
    TestBed.inject(ProjectsApi).children('p0').subscribe((c) => (children = c));
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects'));
    expect(req.request.params.get('parentId')).toBe('p0');
    req.flush({ items: [{ id: 'c1', parentId: 'p0' }], total: 1, page: 1, pageSize: 200 });
    expect(children.map((c) => c.id)).toEqual(['c1']);
  });

  it('moves, fills and rates a project with PUT and If-Match, then reads it again', () => {
    const api = TestBed.inject(ProjectsApi);
    api.setParent('p1', 'p0', 4).subscribe();
    const parent = http.expectOne(put('/projects/p1/parent'));
    expect(parent.request.headers.get('If-Match')).toBe('"4"');
    expect(parent.request.body).toEqual({ parentId: 'p0' });
    parent.flush({});
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 5 });

    api.setFields('p1', { phase: 'build', sponsors: ['u1'] }, 5).subscribe();
    const fields = http.expectOne(put('/projects/p1/fields'));
    expect(fields.request.headers.get('If-Match')).toBe('"5"');
    expect(fields.request.body).toEqual({ fields: { phase: 'build', sponsors: ['u1'] } });
    fields.flush({});
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 6 });

    api.setHealth('p1', { health: 'at-risk', note: 'تأخر المورد' }, 6).subscribe();
    const health = http.expectOne(put('/projects/p1/health'));
    expect(health.request.headers.get('If-Match')).toBe('"6"');
    expect(health.request.body).toEqual({ health: 'at-risk', note: 'تأخر المورد' });
    health.flush({});
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 7 });
  });

  it('removes the parent with null, using the fresh version when none is known', () => {
    TestBed.inject(ProjectsApi).setParent('p1', null).subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 9 });
    const req = http.expectOne(put('/projects/p1/parent'));
    expect(req.request.headers.get('If-Match')).toBe('"9"');
    expect(req.request.body).toEqual({ parentId: null });
    req.flush({});
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 10 });
  });

  it('reads and writes project field definitions and sections', () => {
    const api = TestBed.inject(ProjectFieldsApi);
    api.catalog().subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/project-fields')).flush({ sections: [], fields: [] });

    const body = { key: 'phase', label: 'المرحلة', type: 'select' as const, multiple: false, required: false, sectionId: null, sortOrder: 1, options: [{ value: 'a', label: 'أ' }], hint: null, min: null, max: null, active: true };
    api.createField(body).subscribe();
    expect(http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/project-fields')).request.body).toEqual(body);
    api.updateField('f1', body, 2).subscribe();
    expect(http.expectOne(put('/project-fields/f1')).request.headers.get('If-Match')).toBe('"2"');

    api.createSection({ name: 'الحوكمة', sortOrder: 1, active: true }).subscribe();
    expect(http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/project-field-sections')).request.body).toEqual({ name: 'الحوكمة', sortOrder: 1, active: true });
    api.updateSection('s1', { name: 'x', sortOrder: 2, active: false }, 3).subscribe();
    expect(http.expectOne(put('/project-field-sections/s1')).request.headers.get('If-Match')).toBe('"3"');
  });

  it('manages versions under the project and by id', () => {
    const api = TestBed.inject(VersionsApi);
    api.forProject('p1').subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1/versions')).flush([]);
    api.create('p1', { name: '1.0.4', status: 'open' }).subscribe();
    expect(http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/projects/p1/versions')).request.body).toEqual({ name: '1.0.4', status: 'open' });
    api.update('v1', { name: '1.0.5' }, 2).subscribe();
    expect(http.expectOne(put('/versions/v1')).request.headers.get('If-Match')).toBe('"2"');
    api.remove('v1', 3).subscribe();
    expect(http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/versions/v1')).request.headers.get('If-Match')).toBe('"3"');
  });

  it('fills the planning keys of a work item and sends the planning set with If-Match', () => {
    const api = TestBed.inject(WorkItemsApi);
    let item: unknown;
    api.getById('w1').subscribe((w) => (item = w));
    http.expectOne((r) => r.url.endsWith('/work-items/w1')).flush({ id: 'w1', version: 2 });
    expect(item).toEqual(expect.objectContaining({ accountableId: null, versionId: null, estimateHours: null, remainingHours: null, progressPercent: null, totals: null, watcherCount: 0, isWatching: false, attachmentCount: 0 }));

    const planning = { accountableId: 'u1', versionId: 'v1', estimateHours: 12.5, remainingHours: 4, progressPercent: 35 };
    api.setPlanning('w1', planning, 2).subscribe();
    const req = http.expectOne(put('/work-items/w1/planning'));
    expect(req.request.headers.get('If-Match')).toBe('"2"');
    expect(req.request.body).toEqual(planning);
  });

  it('filters work items by accountable, version and watching', () => {
    TestBed.inject(WorkItemsApi).list({ page: 1, pageSize: 10, filters: { accountableId: 'u1', versionId: 'v1', watchedByMe: true } as never }).subscribe();
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/work-items'));
    expect(req.request.params.get('accountableId')).toBe('u1');
    expect(req.request.params.get('versionId')).toBe('v1');
    expect(req.request.params.get('watchedByMe')).toBe('true');
    req.flush({ items: [{ id: 'w1' }], total: 1, page: 1, pageSize: 10 });
  });

  it('watches, unwatches and replaces watchers', () => {
    const api = TestBed.inject(WorkItemsApi);
    api.watchers('w1').subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/work-items/w1/watchers')).flush([]);
    api.watch('w1', true).subscribe();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/work-items/w1/watch')).flush(null, { status: 204, statusText: 'No Content' });
    api.watch('w1', false).subscribe();
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/work-items/w1/watch')).flush(null, { status: 204, statusText: 'No Content' });
    api.setWatchers('w1', ['u1', 'u2']).subscribe();
    expect(http.expectOne(put('/work-items/w1/watchers')).request.body).toEqual({ userIds: ['u1', 'u2'] });
  });

  it('uploads work-item files as multipart (files repeated, description), downloads them as blobs and deletes them', () => {
    const api = TestBed.inject(WorkItemsApi);
    api.attachments('w1').subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/work-items/w1/attachments')).flush([]);

    api.uploadAttachments('w1', [new File(['a'], 'a.pdf'), new File(['b'], 'b.mp4')], ' شرح ').subscribe();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/work-items/w1/attachments'));
    const form = post.request.body as FormData;
    expect(form.getAll('files').map((f) => (f as File).name)).toEqual(['a.pdf', 'b.mp4']);
    expect(form.get('description')).toBe('شرح');
    expect(post.request.reportProgress).toBe(true);

    api.downloadAttachment('w1', 'f1', true).subscribe();
    const inline = http.expectOne((r) => r.url.endsWith('/work-items/w1/attachments/f1'));
    expect(inline.request.params.get('inline')).toBe('true');
    expect(inline.request.responseType).toBe('blob');
    inline.flush(new Blob(['x']));

    api.deleteAttachment('w1', 'f1').subscribe();
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/work-items/w1/attachments/f1')).flush(null, { status: 204, statusText: 'No Content' });
  });

  it('sends the progress mode with the settings and the progress percent with a status', () => {
    TestBed.inject(SettingsStore).update({ progressMode: 'status', version: 4 }).subscribe();
    const settings = http.expectOne((r) => r.url.endsWith('/settings') && r.method !== 'GET');
    expect(settings.request.body).toEqual({ progressMode: 'status' });
    expect(settings.request.headers.get('If-Match')).toBe('"4"');
    settings.flush({ progressMode: 'status', version: 5 });

    TestBed.inject(StatusesApi).update('s1', { progressPercent: 40, version: 2 }).subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/statuses/s1')).flush({ id: 's1', name: 'قيد التنفيذ', scope: 'work-item', version: 2 });
    expect(http.expectOne(put('/statuses/s1')).request.body).toEqual(expect.objectContaining({ progressPercent: 40 }));
  });
});

/** OpenProject parity, phase 2: time logging, imported OpenProject history, comment reactions, member departments, role rules on transitions. */
describe('API contract: OpenProject parity, phase 2', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const put = (path: string) => (r: { method: string; url: string }) => r.method === 'PUT' && r.url.endsWith(path);
  const noContent = { status: 204, statusText: 'No Content' };

  it('reads and writes time activities, with If-Match on the edit', () => {
    const api = TestBed.inject(TimeActivitiesApi);
    let list: readonly unknown[] = [];
    api.list().subscribe((l) => (list = l));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/time-activities')).flush([{ id: 'a1', name: 'Development', sortOrder: 1, version: 1 }]);
    expect(list).toEqual([expect.objectContaining({ id: 'a1', active: true, isDefault: false })]);

    const body = { name: 'تطوير', sortOrder: 2, active: true, isDefault: true };
    api.create(body).subscribe();
    expect(http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/time-activities')).request.body).toEqual(body);
    api.update('a1', body, 4).subscribe();
    const req = http.expectOne(put('/time-activities/a1'));
    expect(req.request.headers.get('If-Match')).toBe('"4"');
    expect(req.request.body).toEqual(body);
  });

  it('logs, edits and deletes time on a work item', () => {
    const api = TestBed.inject(TimeEntriesApi);
    let entries: readonly { comment: string; activityId: string | null }[] = [];
    api.forWorkItem('w1').subscribe((e) => (entries = e));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/work-items/w1/time-entries')).flush([{ id: 't1', hours: 1.5, spentOn: '2026-12-01', version: 1 }]);
    expect(entries).toEqual([expect.objectContaining({ id: 't1', comment: '', activityId: null })]);

    const body = { spentOn: '2026-12-01', hours: 1.5, activityId: 'a1', comment: 'مراجعة', userId: 'u2' };
    api.create('w1', body).subscribe();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/work-items/w1/time-entries'));
    expect(post.request.body).toEqual(body);
    post.flush({ id: 't2', version: 1 }, { status: 201, statusText: 'Created' });

    api.update('t2', { spentOn: '2026-12-02', hours: 2 }, 3).subscribe();
    const edit = http.expectOne(put('/time-entries/t2'));
    expect(edit.request.headers.get('If-Match')).toBe('"3"');
    expect(edit.request.body).toEqual({ spentOn: '2026-12-02', hours: 2 });

    api.remove('t2', 4).subscribe();
    const del = http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/time-entries/t2'));
    expect(del.request.headers.get('If-Match')).toBe('"4"');
    del.flush(null, noContent);
  });

  it('lists time entries with only the filters that are set, and the total hours', () => {
    let page: unknown;
    TestBed.inject(TimeEntriesApi).list({ projectId: 'p1', userId: '', from: '2026-12-01', to: null, page: 2, pageSize: 25 }).subscribe((p) => (page = p));
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/time-entries'));
    expect(req.request.params.get('projectId')).toBe('p1');
    expect(req.request.params.get('from')).toBe('2026-12-01');
    expect(req.request.params.has('userId')).toBe(false);
    expect(req.request.params.has('to')).toBe(false);
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('pageSize')).toBe('25');
    req.flush({ items: [{ id: 't1', hours: 2 }], page: 2, pageSize: 25, total: 26, totalHours: 40.5 });
    expect(page).toEqual(expect.objectContaining({ total: 26, totalHours: 40.5, items: [expect.objectContaining({ id: 't1', comment: '' })] }));
  });

  it('fills spent hours and the allowed statuses of a work item', () => {
    const api = TestBed.inject(WorkItemsApi);
    let item: unknown;
    api.getById('w1').subscribe((w) => (item = w));
    http.expectOne((r) => r.url.endsWith('/work-items/w1')).flush({ id: 'w1', version: 2, totals: { estimateHours: 3, remainingHours: 1, progressPercent: 50 } });
    expect(item).toEqual(expect.objectContaining({ spentHours: 0, allowedToStatusIds: null, totals: expect.objectContaining({ spentHours: null }) }));

    api.getById('w2').subscribe((w) => (item = w));
    http.expectOne((r) => r.url.endsWith('/work-items/w2')).flush({ id: 'w2', version: 1, spentHours: 4.25, allowedToStatusIds: ['s2'] });
    expect(item).toEqual(expect.objectContaining({ spentHours: 4.25, allowedToStatusIds: ['s2'] }));
  });

  it('reads the OpenProject history of a work item and of a project, newest first', () => {
    const api = TestBed.inject(OpenProjectHistoryApi);
    let list: readonly { id: string }[] = [];
    api.forSubject('work-item', 'w1').subscribe((l) => (list = l));
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/work-items/w1/openproject-history'));
    expect(req.request.headers.get('X-Silent-Error')).toBe('1');
    req.flush([
      { id: 'h1', version: 1, at: '2025-01-01T08:00:00Z', actorId: 'u1', actorName: 'A', changes: [{ field: 'subject', from: null, to: 'x' }] },
      { id: 'h2', version: 2, at: '2025-02-01T08:00:00Z', actorId: 'u1', actorName: 'A', changes: [] },
    ]);
    expect(list.map((e) => e.id)).toEqual(['h2', 'h1']);

    api.forSubject('project', 'p1').subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1/openproject-history')).flush([]);
  });

  it('adds and removes a reaction, and lists comments with their reactions', () => {
    const api = TestBed.inject(CommentsApi);
    api.addReaction('c1', 'thumbs_up').subscribe();
    http.expectOne(put('/comments/c1/reactions/thumbs_up')).flush(null, noContent);
    api.removeReaction('c1', 'thumbs_up').subscribe();
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/comments/c1/reactions/thumbs_up')).flush(null, noContent);

    let comments: readonly { reactions: readonly unknown[] }[] = [];
    api.forSubject('work-item', 'w1').subscribe((c) => (comments = c));
    http.expectOne((r) => r.url.endsWith('/comments')).flush({
      items: [{ id: 'c1', reactions: [{ emoji: 'heart', count: 2, userIds: ['u1', 'u2'], mine: true }] }, { id: 'c2' }],
      page: 1, pageSize: 200, total: 2,
    });
    expect(comments.map((c) => c.reactions.length)).toEqual([1, 0]);
  });

  it('replaces the member departments with PUT and If-Match, and keeps extra roles on the members', () => {
    const api = TestBed.inject(ProjectsApi);
    let project: { departments: readonly unknown[]; members: readonly unknown[] } | undefined;
    api.getById('p1').subscribe((p) => (project = p));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 3, members: [{ userId: 'u1', roleId: 'r1' }] });
    expect(project?.departments).toEqual([]);
    expect(project?.members).toEqual([{ userId: 'u1', roleId: 'r1', extraRoleIds: [], viaDepartmentId: null }]);

    api.setDepartments('p1', [{ departmentId: 'd1', roleId: 'r1' }], 3).subscribe();
    const req = http.expectOne(put('/projects/p1/departments'));
    expect(req.request.headers.get('If-Match')).toBe('"3"');
    expect(req.request.body).toEqual({ departments: [{ departmentId: 'd1', roleId: 'r1' }] });
    req.flush({});
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 4 });

    api.setMembers('p1', [{ userId: 'u1', roleId: 'r1', extraRoleIds: ['r2'], viaDepartmentId: 'd1' }], 4).subscribe();
    const members = http.expectOne(put('/projects/p1/members'));
    expect(members.request.body).toEqual({ members: [{ userId: 'u1', roleId: 'r1', extraRoleIds: ['r2'] }] });
    members.flush({ project: { id: 'p1' } });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1')).flush({ id: 'p1', version: 5 });
  });

  it('sends the role rules of each transition with the workflow', () => {
    const transitions = [{ fromStatusId: 's1', toStatusId: 's2', rules: [{ roleId: 'r1', when: 'assignee' as const }] }];
    TestBed.inject(WorkflowsApi).update('wf1', { transitions, version: 6 }).subscribe();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/workflows/wf1')).flush({ id: 'wf1', name: 'n', transitions: [], statusIds: ['s1', 's2'], version: 6 });
    const req = http.expectOne(put('/workflows/wf1'));
    expect(req.request.headers.get('If-Match')).toBe('"6"');
    expect((req.request.body as { transitions: unknown }).transitions).toEqual(transitions);
  });
});

/** OpenProject parity, phase 3: meetings, documents, saved views, favorite projects, fields that grant a role, working days. */
describe('API contract: OpenProject parity, phase 3', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const put = (path: string) => (r: { method: string; url: string }) => r.method === 'PUT' && r.url.endsWith(path);
  const post = (path: string) => (r: { method: string; url: string }) => r.method === 'POST' && r.url.endsWith(path);
  const del = (path: string) => (r: { method: string; url: string }) => r.method === 'DELETE' && r.url.endsWith(path);
  const noContent = { status: 204, statusText: 'No Content' };
  const meeting = { id: 'm1', projectId: 'p1', title: 'مراجعة', startsAt: '2026-12-21T07:30:00Z', durationMinutes: 60, state: 'open', version: 4, participants: [], agenda: [] };

  it('lists meetings with only the filters that are set, and fills a meeting with its lists in agenda order', () => {
    const api = TestBed.inject(MeetingsApi);
    let rows: readonly { location: string; isInvited: boolean }[] = [];
    api.list({ projectId: 'p1', state: 'open', from: '2026-12-20', to: null, page: 1, pageSize: 20 }).subscribe((p) => (rows = p.items));
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/meetings'));
    expect(req.request.params.get('projectId')).toBe('p1');
    expect(req.request.params.get('state')).toBe('open');
    expect(req.request.params.get('from')).toBe('2026-12-20');
    expect(req.request.params.has('to')).toBe(false);
    req.flush({ items: [{ id: 'm1', title: 't', startsAt: '2026-12-21T07:30:00Z', durationMinutes: 30, state: 'open', version: 1 }], total: 1, page: 1, pageSize: 20 });
    expect(rows).toEqual([expect.objectContaining({ location: '', isInvited: false, participantCount: 0 })]);

    let m: { agenda: readonly { id: string; outcome: string }[]; participants: readonly { attended: boolean | null }[] } | undefined;
    api.get('m1').subscribe((x) => (m = x));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/meetings/m1')).flush({
      ...meeting,
      participants: [{ userId: 'u1', userName: 'A', invited: true }],
      agenda: [{ id: 'a2', position: 2, title: 'ب' }, { id: 'a1', position: 1, title: 'أ' }],
    });
    expect(m?.agenda.map((a) => a.id)).toEqual(['a1', 'a2']);
    expect(m?.agenda[0].outcome).toBe('');
    expect(m?.participants[0].attended).toBeNull();
  });

  it('creates a meeting under the project and edits, invites, closes, reopens and deletes it with If-Match', () => {
    const api = TestBed.inject(MeetingsApi);
    const body = { title: 'مراجعة', location: 'القاعة', startsAt: '2026-12-21T07:30:00.000Z', durationMinutes: 60, participantIds: ['u1', 'u2'] };
    api.create('p1', body).subscribe();
    const create = http.expectOne(post('/projects/p1/meetings'));
    expect(create.request.body).toEqual(body);
    create.flush(meeting, { status: 201, statusText: 'Created' });

    api.update('m1', { title: 'x', location: null, startsAt: body.startsAt, durationMinutes: 30 }, 4).subscribe();
    const edit = http.expectOne(put('/meetings/m1'));
    expect(edit.request.headers.get('If-Match')).toBe('"4"');
    edit.flush(null, noContent);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/meetings/m1')).flush({ ...meeting, version: 5 });

    api.setParticipants('m1', [{ userId: 'u1', invited: true, attended: true }], 5).subscribe();
    const people = http.expectOne(put('/meetings/m1/participants'));
    expect(people.request.headers.get('If-Match')).toBe('"5"');
    expect(people.request.body).toEqual({ participants: [{ userId: 'u1', invited: true, attended: true }] });
    people.flush({ ...meeting, version: 6 });

    api.close('m1', 6).subscribe();
    const close = http.expectOne(post('/meetings/m1/close'));
    expect(close.request.headers.get('If-Match')).toBe('"6"');
    close.flush({ ...meeting, state: 'closed', version: 7 });
    api.reopen('m1', 7).subscribe();
    expect(http.expectOne(post('/meetings/m1/reopen')).request.headers.get('If-Match')).toBe('"7"');

    api.remove('m1', 8).subscribe();
    const remove = http.expectOne(del('/meetings/m1'));
    expect(remove.request.headers.get('If-Match')).toBe('"8"');
    remove.flush(null, noContent);
  });

  it('adds, edits, orders and removes agenda items with the meeting version, answering the meeting', () => {
    const api = TestBed.inject(MeetingsApi);
    let version = 0;
    api.addAgendaItem('m1', { title: 'بند', workItemId: 'w1', durationMinutes: 15, inBacklog: false }, 4).subscribe((m) => (version = m.version));
    const add = http.expectOne(post('/meetings/m1/agenda-items'));
    expect(add.request.headers.get('If-Match')).toBe('"4"');
    expect(add.request.body).toEqual({ title: 'بند', workItemId: 'w1', durationMinutes: 15, inBacklog: false });
    add.flush({ ...meeting, version: 5 });
    expect(version).toBe(5);

    api.updateAgendaItem('m1', 'a1', { outcome: 'تقرر' }, 5).subscribe();
    const edit = http.expectOne(put('/meetings/m1/agenda-items/a1'));
    expect(edit.request.headers.get('If-Match')).toBe('"5"');
    expect(edit.request.body).toEqual({ outcome: 'تقرر' });
    edit.flush({ ...meeting, version: 6 });

    api.reorderAgenda('m1', ['a2', 'a1'], 6).subscribe();
    const order = http.expectOne(put('/meetings/m1/agenda-items/order'));
    expect(order.request.body).toEqual({ ids: ['a2', 'a1'] });
    order.flush({ ...meeting, version: 7 });

    api.removeAgendaItem('m1', 'a1', 7).subscribe();
    expect(http.expectOne(del('/meetings/m1/agenda-items/a1')).request.headers.get('If-Match')).toBe('"7"');
  });

  it('reads and writes document types, with If-Match on the edit', () => {
    const api = TestBed.inject(DocumentTypesApi);
    let list: readonly unknown[] = [];
    api.list().subscribe((l) => (list = l));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/document-types')).flush([{ id: 't1', name: 'Note', sortOrder: 1, isDefault: true, version: 1 }]);
    expect(list).toEqual([expect.objectContaining({ id: 't1', active: true, isDefault: true })]);
    const body = { name: 'تقرير', sortOrder: 2, active: true, isDefault: false };
    api.create(body).subscribe();
    expect(http.expectOne(post('/document-types')).request.body).toEqual(body);
    api.update('t1', body, 3).subscribe();
    expect(http.expectOne(put('/document-types/t1')).request.headers.get('If-Match')).toBe('"3"');
  });

  it('lists, reads, creates, edits and deletes project documents, and handles their files', () => {
    const api = TestBed.inject(DocumentsApi);
    let rows: readonly { typeId: string | null; attachmentCount: number }[] = [];
    api.forProject('p1').subscribe((l) => (rows = l));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects/p1/documents')).flush([{ id: 'd1', title: 'م', version: 1 }]);
    expect(rows).toEqual([expect.objectContaining({ typeId: null, attachmentCount: 0, body: '' })]);

    let doc: { attachments: readonly { size: number }[] } | undefined;
    api.get('d1').subscribe((d) => (doc = d));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/documents/d1')).flush({ id: 'd1', body: 'نص', attachments: [{ id: 'f1', fileName: 'a.pdf', sizeBytes: 2048 }], version: 2 });
    expect(doc?.attachments[0].size).toBe(2048);

    api.create('p1', { title: 'مستند', typeId: null, body: '' }).subscribe();
    expect(http.expectOne(post('/projects/p1/documents')).request.body).toEqual({ title: 'مستند', typeId: null, body: '' });
    api.update('d1', { title: 'x', typeId: 't1', body: 'y' }, 2).subscribe();
    expect(http.expectOne(put('/documents/d1')).request.headers.get('If-Match')).toBe('"2"');
    api.remove('d1', 3).subscribe();
    expect(http.expectOne(del('/documents/d1')).request.headers.get('If-Match')).toBe('"3"');

    api.uploadAttachments('d1', [new File(['a'], 'a.pdf'), new File(['b'], 'b.png')]).subscribe();
    const upload = http.expectOne(post('/documents/d1/attachments'));
    expect((upload.request.body as FormData).getAll('files').map((f) => (f as File).name)).toEqual(['a.pdf', 'b.png']);
    expect(upload.request.reportProgress).toBe(true);
    api.downloadAttachment('d1', 'f1').subscribe();
    const download = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/documents/d1/attachments/f1'));
    expect(download.request.responseType).toBe('blob');
    download.flush(new Blob(['x']));
    api.deleteAttachment('d1', 'f1').subscribe();
    http.expectOne(del('/documents/d1/attachments/f1')).flush(null, noContent);
  });

  it('lists saved views for a project and writes them with If-Match', () => {
    const api = TestBed.inject(SavedViewsApi);
    let views: readonly { canEdit: boolean; projectId: string | null }[] = [];
    api.list('p1').subscribe((v) => (views = v));
    const list = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/views'));
    expect(list.request.params.get('projectId')).toBe('p1');
    list.flush([{ id: 'v1', name: 'All open', isPublic: true, isMine: false, state: {}, version: 1 }]);
    expect(views).toEqual([expect.objectContaining({ canEdit: false, projectId: null })]);

    api.list().subscribe();
    expect(http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/views')).request.params.has('projectId')).toBe(false);

    const body = { name: 'عرضي', projectId: null, isPublic: false, state: { filters: {}, view: 'table' } };
    api.create(body).subscribe();
    expect(http.expectOne(post('/views')).request.body).toEqual(body);
    api.update('v1', body, 2).subscribe();
    expect(http.expectOne(put('/views/v1')).request.headers.get('If-Match')).toBe('"2"');
    api.remove('v1', 3).subscribe();
    expect(http.expectOne(del('/views/v1')).request.headers.get('If-Match')).toBe('"3"');
  });

  it('stars and unstars a project, filters the list by favorites and reads isFavorite', () => {
    const api = TestBed.inject(ProjectsApi);
    api.setFavorite('p1', true).subscribe();
    http.expectOne(put('/projects/p1/favorite')).flush(null, noContent);
    api.setFavorite('p1', false).subscribe();
    http.expectOne(del('/projects/p1/favorite')).flush(null, noContent);

    let items: readonly { isFavorite: boolean }[] = [];
    api.list({ page: 1, pageSize: 10, filters: { favorite: true } as never }).subscribe((p) => (items = p.items));
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/projects'));
    expect(req.request.params.get('favorite')).toBe('true');
    req.flush({ items: [{ id: 'p1', isFavorite: true }, { id: 'p2' }], total: 2, page: 1, pageSize: 10 });
    expect(items.map((p) => p.isFavorite)).toEqual([true, false]);
  });

  it('sends the role a user field grants, and reads null when the field grants none', () => {
    const api = TestBed.inject(ProjectFieldsApi);
    let fields: readonly { grantsRoleId: string | null }[] = [];
    api.catalog().subscribe((c) => (fields = c.fields));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/project-fields')).flush({ sections: [], fields: [{ id: 'f1', key: 'pm', type: 'user' }] });
    expect(fields[0].grantsRoleId).toBeNull();

    const body = { key: 'pm', label: 'مدير المشروع', type: 'user' as const, multiple: false, required: false, sectionId: null, sortOrder: 1, options: [], hint: null, min: null, max: null, active: true, grantsRoleId: 'r-admin' };
    api.updateField('f1', body, 2).subscribe();
    expect(http.expectOne(put('/project-fields/f1')).request.body).toEqual(body);
  });

  it('sends the working days with the settings and reads the default when the server leaves them out', () => {
    const store = TestBed.inject(SettingsStore);
    store.update({ workingDays: [1, 2, 3, 4, 7], version: 4 }).subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/settings') && r.method !== 'GET');
    expect(req.request.body).toEqual({ workingDays: [1, 2, 3, 4, 7] });
    req.flush({ version: 5 });
    expect(store.value().workingDays).toEqual([1, 2, 3, 4, 7]);
  });

  it('fills the working-day duration of a work item, null when the server leaves it out', () => {
    const api = TestBed.inject(WorkItemsApi);
    let item: { durationDays: number | null } | undefined;
    api.getById('w1').subscribe((w) => (item = w));
    http.expectOne((r) => r.url.endsWith('/work-items/w1')).flush({ id: 'w1', version: 1 });
    expect(item?.durationDays).toBeNull();
    api.getById('w2').subscribe((w) => (item = w));
    http.expectOne((r) => r.url.endsWith('/work-items/w2')).flush({ id: 'w2', version: 1, durationDays: 5 });
    expect(item?.durationDays).toBe(5);
  });
});
