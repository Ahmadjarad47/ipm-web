import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { PermissionKey } from '@core/auth/permissions';
import { errorInterceptor } from '@core/http/interceptors';
import { DepartmentDetail } from './department-detail';

describe('DepartmentDetail', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DepartmentDetail>;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  function signIn(...permissions: PermissionKey[]): void {
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'me', name: 'Me', email: 'me@x', title: '' },
      systemPermissions: permissions,
      projectPermissions: {},
      denied: [],
    });
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  const matching = (suffix: string) => http.match((r) => r.url.endsWith(suffix));

  async function open(id: string, tab?: string): Promise<HTMLElement> {
    fixture = TestBed.createComponent(DepartmentDetail);
    fixture.componentRef.setInput('id', id);
    fixture.componentRef.setInput('tab', tab);
    fixture.detectChanges();
    await settle();
    matching('/users/directory').forEach((r) =>
      r.flush([{ id: 'me', username: 'me', name: 'Me', isActive: true, departmentId: 'mine' }]),
    );
    return fixture.nativeElement as HTMLElement;
  }

  const department = (id: string) => ({
    id,
    name: 'الجودة',
    isActive: true,
    isDefault: false,
    activeMemberCount: 1,
    version: 3,
  });

  const stats = {
    total: 0,
    pending: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    overdue: 0,
    byCategory: {},
    byProject: [],
    byEmployee: [],
  };

  it('loads the work of the caller’s own department with `departments.view` only', async () => {
    signIn('departments.view');
    const el = await open('mine');
    matching('/departments/mine')[0].flush(department('mine'));
    await settle();

    const sent = matching('/departments/mine/stats');
    expect(sent).toHaveLength(1);
    sent[0].flush(stats);
    await settle();
    expect(el.textContent).toContain('لا توجد أعمال حالية');
    expect(el.textContent).not.toContain('تعديل');
    expect(matching('/departments/mine/archive')).toHaveLength(0);
  });

  it('asks for no work of a department the caller may only manage', async () => {
    signIn('departments.view', 'departments.manage');
    const el = await open('other');
    matching('/departments/other')[0].flush(department('other'));
    await settle();

    expect(el.textContent).toContain('لا تملك صلاحية عرض أعمال هذا القسم');
    expect(http.match((r) => /\/departments\/other\//.test(r.url))).toHaveLength(0);
  });

  it('follows the query string, keeping the previous counts while it reloads', async () => {
    signIn('departments.view_all');
    const el = await open('d1');
    matching('/departments/d1')[0].flush(department('d1'));
    await settle();
    const count = { total: 1, completed: 0, overdue: 0 };
    matching('/departments/d1/stats')[0].flush({
      ...stats,
      total: 1,
      byProject: [{ projectId: 'p9', projectName: 'مشروع الأرشفة', ...count }],
    });
    await settle();
    expect(el.querySelector('app-data-table')?.textContent).toContain('مشروع الأرشفة');
    // The options of a Material select live in its overlay panel: open it to see them.
    el.querySelector<HTMLElement>('#df-project .mat-mdc-select-trigger')?.click();
    await settle();
    expect(document.body.querySelector('.mat-mdc-select-panel')?.textContent).toContain('مشروع الأرشفة');

    // `navigate` is stubbed, so this is a change made from outside the page.
    await TestBed.inject(Router).navigateByUrl('/?assignee=u9');
    await settle();

    const sent = matching('/departments/d1/stats');
    expect(sent.at(-1)?.request.params.get('assigneeId')).toBe('u9');
    expect(el.querySelector('app-skeleton')).toBeNull();
    expect(el.querySelector('app-data-table')?.textContent).toContain('مشروع الأرشفة');
    expect(matching('/departments/d1/archive')).toHaveLength(0);
  });

  it('sends a refused department to the «not allowed» page', async () => {
    signIn('departments.view');
    await open('other');
    matching('/departments/other')[0].flush(
      { detail: 'no' },
      { status: 403, statusText: 'Forbidden' },
    );
    await settle();

    expect(navigate).toHaveBeenCalledWith(['/forbidden'], { replaceUrl: true });
  });

  it('links an archive ref only when the caller can open the work item', async () => {
    signIn('departments.view_all');
    const el = await open('d1', 'archive');
    matching('/departments/d1')[0].flush(department('d1'));
    await settle();

    const row = (workItemId: string, ref: string, canOpen: boolean) => ({
      workItemId,
      ref,
      title: ref,
      projectId: 'p1',
      projectName: 'ERP',
      typeId: 't',
      statusId: 's',
      statusCategory: 'active',
      priority: 'low',
      dueDate: null,
      completedAt: null,
      isArchived: false,
      isOverdue: false,
      canOpen,
      assignees: [],
    });
    matching('/departments/d1/archive')[0].flush({
      items: [row('w1', 'ERP-1', true), row('w2', 'ERP-2', false)],
      total: 2,
      page: 1,
      pageSize: 10,
    });
    await settle();

    const links = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain('/work-items/w1');
    expect(links).not.toContain('/work-items/w2');
    expect(el.textContent).toContain('ERP-2');
  });
});
