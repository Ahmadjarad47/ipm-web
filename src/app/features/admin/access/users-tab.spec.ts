import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { DepartmentLookup } from '@domain/departments/department.api';
import { chooseOption, matSelectOf } from '../shared/select-test';
import { UsersTab } from './users-tab';

describe('UsersTab department filter', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<UsersTab>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'u', name: 'U', email: 'u@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    });
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 2; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  const lookup = () => http.expectOne((r) => r.url.endsWith('/departments/lookup'));
  const users = () => http.match((r) => r.url.endsWith('/users'));

  it('filters by department and keeps showing the filter when the names fail to reload', async () => {
    fixture = TestBed.createComponent(UsersTab);
    fixture.detectChanges();
    await settle();
    const departments = [{ id: 'it', name: 'IT', isActive: true, isDefault: false }];
    lookup().flush(departments);
    await settle();

    const el = fixture.nativeElement as HTMLElement;
    const dept = 'mat-select[aria-label="تصفية بالقسم"]';
    // The department filter is in the «فلاتر» panel.
    el.querySelector<HTMLButtonElement>('app-filters-panel button')!.click();
    await settle();
    chooseOption(fixture, 'it', dept);
    await settle();
    expect(users().at(-1)?.request.params.get('departmentId')).toBe('it');

    TestBed.inject(DepartmentLookup).reload();
    await settle();
    lookup().flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(matSelectOf(fixture, dept)!.value).toBe('it');
    expect(el.textContent).toContain('تعذّر تحميل الأقسام');

    el.querySelector<HTMLButtonElement>('app-department-load-error button')!.click();
    await settle();
    lookup().flush(departments);
    await settle();
    expect(matSelectOf(fixture, dept)!.value).toBe('it');
    expect(matSelectOf(fixture, dept)!.selected).toBeTruthy();
    expect(document.querySelector(dept)?.textContent).toContain('IT');
  });
});
