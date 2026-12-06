import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNativeDateAdapter } from '@angular/material/core';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { correlationIdInterceptor, errorInterceptor } from '@core/http/interceptors';
import { ProjectLookup } from '@domain/projects/project.api';
import { WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { BulkActionDialog } from './bulk-dialogs';
import { WorkItemDetail } from './work-item-detail';
import { WorkItemEditDialog } from './work-item-edit-dialog';
import { WorkItemForm } from './work-item-form';

const DEPARTMENTS = [{ id: 'it', name: 'IT', isActive: true, isDefault: false }];
const USERS = ['me', 'u1', 'u2'].map((id) => ({
  id,
  username: id,
  name: `User ${id}`,
  isActive: true,
  departmentId: 'it',
}));
const PROJECT = {
  id: 'p1',
  code: 'ERP',
  name: 'ERP',
  archived: false,
  members: [{ userId: 'u1' }, { userId: 'u2' }],
  allowedTypeIds: ['t1'],
  defaultTypeId: 't1',
};
const TYPE = { id: 't1', name: 'Task', active: true, fields: [], allowedChildTypeIds: [] };
const ITEM = {
  id: 'w1',
  ref: 'ERP-1',
  projectId: 'p1',
  typeId: 't1',
  title: 'Title',
  description: '',
  statusId: 's1',
  priority: 'medium',
  assigneeIds: ['u1'],
  startDate: null,
  dueDate: null,
  parentId: null,
  fields: {},
  archived: false,
  createdBy: 'me',
  createdAt: '2026-01-01T08:00:00Z',
  completedAt: '2026-01-05T08:00:00Z',
  version: 2,
};
const REFUSAL = {
  code: 'WorkItem.AssigneeNotInDepartment',
  detail: 'المكلَّف لا ينتمي إلى القسم المختار.',
};
const ADDED = [{ userId: 'u2', departmentId: 'it' }];

describe('Writes carry the departments of new assignees', () => {
  let http: HttpTestingController;
  const close = vi.fn();

  function setup(data: unknown): void {
    close.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([correlationIdInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNativeDateAdapter(),
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: { close } },
        { provide: ProjectLookup, useValue: { items: () => [PROJECT], get: () => PROJECT } },
        { provide: WorkItemTypeLookup, useValue: { items: () => [TYPE], get: () => TYPE } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'me', name: 'Me', email: 'me@x', title: '' },
      systemPermissions: ['tasks.create', 'tasks.edit', 'tasks.assign'],
      projectPermissions: {},
      denied: [],
    });
  }

  async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  const request = (method: string, path: string) =>
    http.expectOne((r) => r.method === method && r.url.endsWith(path));

  async function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(component);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    const el = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    return { fixture, el };
  }

  async function loadPeople(fixture: ComponentFixture<unknown>): Promise<void> {
    request('GET', '/users/directory').flush(USERS);
    request('GET', '/departments/lookup').flush(DEPARTMENTS);
    await settle(fixture);
  }

  function tick(el: HTMLElement, id: string): void {
    el.querySelector<HTMLInputElement>(`app-assignee-picker input[value="${id}"]`)!.click();
  }

  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  it('create: every assignee is new', async () => {
    setup({ projectId: 'p1' });
    const { fixture, el } = await render(WorkItemForm);
    await loadPeople(fixture);
    const title = el.querySelector<HTMLInputElement>('input[type="text"]')!;
    title.value = 'New work';
    title.dispatchEvent(new Event('input'));
    tick(el, 'u2');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));

    const post = request('POST', '/work-items');
    expect(post.request.body.assigneeIds).toEqual(['u2']);
    expect(post.request.body.assigneeDepartments).toEqual(ADDED);
    post.flush(REFUSAL, { status: 400, statusText: 'Bad Request' });
    await settle(fixture);

    expect(el.textContent).toContain(REFUSAL.detail);
    request('GET', '/users/directory').flush(USERS);
  });

  it('edit: only the added assignee, and a refusal reads the users again', async () => {
    setup({ item: ITEM });
    const { fixture, el } = await render(WorkItemEditDialog);
    await loadPeople(fixture);
    tick(el, 'u2');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));

    request('GET', '/work-items/w1').flush(ITEM);
    const put = request('PUT', '/work-items/w1');
    expect(put.request.body.assigneeIds).toEqual(['u1', 'u2']);
    expect(put.request.body.assigneeDepartments).toEqual(ADDED);
    put.flush(REFUSAL, { status: 400, statusText: 'Bad Request' });
    await settle(fixture);

    expect(el.textContent).toContain(REFUSAL.detail);
    expect(close).not.toHaveBeenCalled();
    request('GET', '/users/directory').flush(USERS);
  });

  it('edit: removing an assignee sends no departments', async () => {
    setup({ item: ITEM });
    const { fixture, el } = await render(WorkItemEditDialog);
    await loadPeople(fixture);
    tick(el, 'u1');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));

    request('GET', '/work-items/w1').flush(ITEM);
    const put = request('PUT', '/work-items/w1');
    expect(put.request.body.assigneeIds).toEqual([]);
    expect(put.request.body).not.toHaveProperty('assigneeDepartments');
  });

  const BULK = { kind: 'assign', count: 2, users: [{ id: 'u2', name: 'U' }], statuses: [] };

  it('bulk: the picked assignees with their departments', async () => {
    setup(BULK);
    const { fixture, el } = await render(BulkActionDialog);
    await loadPeople(fixture);
    tick(el, 'u2');
    button(el, 'تطبيق').click();

    expect(close).toHaveBeenCalledWith({
      kind: 'assign',
      assigneeIds: ['u2'],
      assigneeDepartments: ADDED,
    });
  });

  it('bulk: clearing everyone still needs a second click and sends no departments', async () => {
    setup(BULK);
    const { fixture, el } = await render(BulkActionDialog);
    await loadPeople(fixture);
    button(el, 'تطبيق').click();
    await settle(fixture);
    expect(close).not.toHaveBeenCalled();
    button(el, 'إزالة المكلّفين').click();

    expect(close).toHaveBeenCalledWith({ kind: 'assign', assigneeIds: [] });
  });

  it('inline: Enter on the department select saves nothing; saving sends the added one', async () => {
    setup(undefined);
    const { fixture, el } = await render(WorkItemDetail, { id: 'w1' });
    request('GET', '/work-items/w1').flush(ITEM);
    await settle(fixture);
    expect(el.textContent).toContain('تاريخ الإنجاز');

    el.querySelector<HTMLButtonElement>('button[aria-label="تعديل المكلّفين"]')!.click();
    await settle(fixture);
    http.match((r) => r.url.endsWith('/users/directory')).forEach((r) => r.flush(USERS));
    // The picker holds the focus, not the save button.
    expect(el.querySelector('app-assignee-picker')?.contains(document.activeElement)).toBe(true);
    request('GET', '/departments/lookup').flush(DEPARTMENTS);
    await settle(fixture);

    el.querySelector('app-assignee-picker mat-select')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    http.expectNone((r) => r.url.endsWith('/work-items/w1'));

    tick(el, 'u2');
    await settle(fixture);
    button(el, 'حفظ').click();

    request('GET', '/work-items/w1').flush(ITEM);
    const put = request('PUT', '/work-items/w1');
    expect(put.request.body.assigneeIds).toEqual(['u1', 'u2']);
    expect(put.request.body.assigneeDepartments).toEqual(ADDED);
    put.flush(REFUSAL, { status: 400, statusText: 'Bad Request' });
    await settle(fixture);

    expect(el.querySelector('app-assignee-picker')).not.toBeNull();
    expect(el.textContent).toContain(REFUSAL.detail);
    expect(
      el.querySelector('app-assignee-picker [role="group"]')?.getAttribute('aria-describedby'),
    ).toBe('detail-assignees-err');
    request('GET', '/users/directory').flush(USERS);
  });
});
