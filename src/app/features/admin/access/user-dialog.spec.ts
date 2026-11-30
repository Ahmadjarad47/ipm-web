import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { errorInterceptor } from '@core/http/interceptors';
import { PermissionKey } from '@core/auth/permissions';
import { User } from '@domain/users/user.models';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { UserDialog } from './user-dialog';

const DEPARTMENTS = [
  { id: 'general', name: 'General', isActive: true, isDefault: true },
  { id: 'it', name: 'IT', isActive: true, isDefault: false },
];

const USER: User = {
  id: 'u2',
  username: 'sara',
  name: 'Sara',
  email: 'sara@example.test',
  title: '',
  active: true,
  systemRoleIds: [],
  departmentId: 'general',
  version: 3,
  createdAt: '',
  updatedAt: '',
};

const SERVER_USER = { ...USER, isActive: true };

describe('UserDialog departments', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<UserDialog>;
  let el: HTMLElement;
  const close = vi.fn();

  async function settle(): Promise<void> {
    for (let i = 0; i < 2; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  const requests = (path: string) => http.match((r) => r.url.endsWith(path));
  const one = (method: string, path: string) =>
    http.expectOne((r) => r.method === method && r.url.endsWith(path));

  /** Opens the dialog and answers the department lookup (other lookups stay unanswered: not needed here). */
  async function open(
    user: User = USER,
    options: { permissions?: PermissionKey[]; lookupFails?: boolean } = {},
  ): Promise<void> {
    close.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: DIALOG_DATA, useValue: user },
        { provide: DialogRef, useValue: { close } },
        { provide: ConfirmService, useValue: { confirm: () => of(true) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'admin', name: 'A', email: 'a@x', title: '' },
      systemPermissions: options.permissions ?? ['permissions.assign'],
      projectPermissions: {},
      denied: [],
    });
    fixture = TestBed.createComponent(UserDialog);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await settle();
    const lookup = one('GET', '/departments/lookup');
    if (options.lookupFails) lookup.flush(null, { status: 500, statusText: 'Server Error' });
    else lookup.flush(DEPARTMENTS);
    await settle();
  }

  function choose(id: string): void {
    const select = el.querySelector<HTMLSelectElement>('#ud-department')!;
    select.value = id;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  /** Submits and answers the read the update starts with; returns the profile PUT. */
  async function save(user: User = USER) {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    one('GET', '/users/u2').flush({ ...SERVER_USER, departmentId: user.departmentId || undefined });
    return one('PUT', '/users/u2');
  }

  const fail = (status: number, code: string) =>
    [
      { code, detail: `detail ${code}` },
      { status, statusText: 'Error' },
    ] as const;

  beforeEach(() => TestBed.resetTestingModule());

  it('sends the department and warns when the user is moved', async () => {
    await open();
    expect(el.textContent).not.toContain('الأعمال المفتوحة تبقى مسجّلة على القسم السابق.');

    choose('it');
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain(
      'الأعمال المفتوحة تبقى مسجّلة على القسم السابق.',
    );
    expect((await save()).request.body.departmentId).toBe('it');
  });

  it('leaves the department out when it did not change', async () => {
    await open();

    expect((await save()).request.body).not.toHaveProperty('departmentId');
  });

  it('saves an account without a department, sending none', async () => {
    const user = { ...USER, departmentId: '' };
    await open(user);

    const select = el.querySelector<HTMLSelectElement>('#ud-department')!;
    expect(select.value).toBe('');
    expect(select.hasAttribute('aria-required')).toBe(false);
    expect((await save(user)).request.body).not.toHaveProperty('departmentId');
  });

  it('sends the department picked for an account that had none, without a transfer warning', async () => {
    const user = { ...USER, departmentId: '' };
    await open(user);
    choose('it');

    expect(el.textContent).not.toContain('الأعمال المفتوحة تبقى');
    expect((await save(user)).request.body.departmentId).toBe('it');
  });

  it('still saves the profile when the department list failed to load', async () => {
    await open(USER, { lookupFails: true });

    expect((await save()).request.body).not.toHaveProperty('departmentId');
  });

  it('stays open and refreshes the list when the chosen department is inactive', async () => {
    await open();
    choose('it');

    (await save()).flush(...fail(409, 'Department.Inactive'));
    await settle();

    expect(close).not.toHaveBeenCalled();
    expect(el.textContent).toContain('detail Department.Inactive');
    one('GET', '/departments/lookup').flush([DEPARTMENTS[0]]);
    await settle();
    expect(el.querySelector<HTMLSelectElement>('#ud-department')!.value).toBe('');
    expect(el.textContent).toContain('لم يعد متاحًا');
  });

  for (const [status, code] of [
    [409, 'Conflict.Duplicate'],
    [412, 'Concurrency.StaleVersion'],
  ] as const) {
    it(`closes to start fresh on ${status}, even during a transfer`, async () => {
      await open();
      choose('it');

      (await save()).flush(...fail(status, code));
      await settle();

      expect(close).toHaveBeenCalledOnce();
    });
  }

  it('shows the department history to those who may assign permissions', async () => {
    await open();

    expect(requests('/users/u2/department-history')).toHaveLength(1);
    expect(el.querySelector('#ud-history-title')?.tagName).toBe('H3');
  });

  it('neither reads nor shows the history without that permission', async () => {
    await open(USER, { permissions: ['roles.manage'] });

    expect(requests('/users/u2/department-history')).toHaveLength(0);
    expect(el.querySelector('#ud-history-title')).toBeNull();
  });
});
