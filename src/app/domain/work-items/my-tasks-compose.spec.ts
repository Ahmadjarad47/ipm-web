import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { AuthService } from '@core/auth/auth.service';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { errorInterceptor } from '@core/http/interceptors';
import { ToastService } from '@core/notifications/toast.service';
import { bucketOf, composeMyTasks } from './my-tasks-compose';
import { MyTasks, MyTasksApi } from './my-tasks.api';
import { WorkItem } from './work-item.models';

const item = (id: string, over: Partial<WorkItem>): WorkItem =>
  ({ id, ref: `A-${id}`, title: `task ${id}`, projectId: 'p1', statusId: 'open', priority: 'medium', dueDate: null, ...over }) as WorkItem;
const PROJECTS = [{ id: 'p1', code: 'ERP', name: 'erp' }];
const STATUSES = [{ id: 'open', category: 'active' }, { id: 'done', category: 'done' }, { id: 'off', category: 'cancelled' }];

describe('my tasks composed from work items', () => {
  it('puts a due date in its section (2026-12-22 is a Tuesday; the week ends on Saturday the 26th)', () => {
    const today = '2026-12-22';
    expect(['2026-12-21', '2026-12-22', '2026-12-26', '2026-12-27', null].map((d) => bucketOf(d, today))).toEqual(['overdue', 'today', 'week', 'later', 'none']);
  });

  it('counts everything, filters the page, and leaves cancelled items out', () => {
    const items = [
      item('1', { dueDate: '2026-12-30', priority: 'high' }),
      item('2', { dueDate: '2026-12-01' }),
      item('3', { statusId: 'done', completedAt: '2026-12-02' } as Partial<WorkItem>),
      item('4', { statusId: 'off' }),
    ];
    const open = composeMyTasks({ state: 'open', page: 1, pageSize: 50 }, items, PROJECTS, STATUSES, '2026-12-22');
    expect(open.page.items.map((t) => t.id)).toEqual(['2', '1']);
    expect(open.summary).toEqual({ open: 2, overdue: 1, dueToday: 0, dueThisWeek: 0, done: 1, byProject: [{ projectId: 'p1', code: 'ERP', name: 'erp', open: 2 }] });
    const high = composeMyTasks({ state: 'open', priorities: ['high'], page: 1, pageSize: 50 }, items, PROJECTS, STATUSES, '2026-12-22');
    expect([high.page.total, high.summary.open]).toEqual([1, 2]);
  });

  it('is used, without a toast, when the server has no /me/tasks; a real failure still fails', () => {
    const toast = { error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting(), { provide: ToastService, useValue: toast }, { provide: AuthService, useValue: { user: () => ({ id: 'me' }) } }],
    });
    const http = TestBed.inject(HttpTestingController);
    const api = TestBed.inject(MyTasksApi);
    let failed: unknown;
    api.list({ state: 'open', page: 1, pageSize: 50 }).subscribe({ error: (e: unknown) => (failed = e) });
    http.expectOne((r) => r.url.endsWith('/me/tasks')).flush({ code: 'User.NotFound', detail: 'x' }, { status: 404, statusText: 'Not Found' });
    expect(failed).toEqual(expect.objectContaining({ code: 'not_found' }));
    expect(toast.error).toHaveBeenCalledTimes(1);

    let result: MyTasks | undefined;
    api.list({ state: 'open', page: 1, pageSize: 50 }).subscribe((r) => (result = r));
    http.expectOne((r) => r.url.endsWith('/me/tasks')).flush({ title: 'غير موجود', status: 404 }, { status: 404, statusText: 'Not Found' });
    http.expectOne((r) => r.url.endsWith('/work-items') && r.params.get('assigneeId') === 'me').flush({ items: [item('1', {})], total: 1, page: 1, pageSize: 200 });
    http.expectOne((r) => r.url.endsWith('/projects')).flush({ items: PROJECTS, total: 1, page: 1, pageSize: 200 });
    http.expectOne((r) => r.url.endsWith('/statuses')).flush({ items: STATUSES, total: 3, page: 1, pageSize: 200 });
    expect(result?.page.total).toBe(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});
