import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, Validators } from '@angular/forms';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { correlationIdInterceptor, errorInterceptor } from '@core/http/interceptors';
import { DepartmentLookup } from '@domain/departments/department.api';
import { DepartmentField } from './department-field';

const GENERAL = { id: 'general', name: 'General', isActive: true, isDefault: true };
const IT = { id: 'it', name: 'IT', isActive: true, isDefault: false };
const OLD = { id: 'old', name: 'Old', isActive: false, isDefault: false };
const DEPARTMENTS = [GENERAL, IT, OLD];

describe('DepartmentField', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([correlationIdInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
      ],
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

  afterEach(() => http.verify());

  async function settle(fixture: ComponentFixture<DepartmentField>): Promise<void> {
    for (let i = 0; i < 2; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  async function render(current = '', inputs: Record<string, unknown> = {}) {
    const control = new FormControl(current, {
      nonNullable: true,
      validators: Validators.required,
    });
    const fixture = TestBed.createComponent(DepartmentField);
    for (const [name, value] of Object.entries({ fieldId: 'f', control, current, ...inputs })) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    await Promise.resolve();
    return { fixture, control, el: fixture.nativeElement as HTMLElement };
  }

  const lookup = () => http.expectOne((r) => r.url.endsWith('/departments/lookup'));
  const offered = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLOptionElement>('option:not([value=""])')].map((o) => o.value);

  async function reload(fixture: ComponentFixture<DepartmentField>, answer: unknown[]) {
    TestBed.inject(DepartmentLookup).reload();
    await settle(fixture);
    lookup().flush(answer);
    await settle(fixture);
  }

  function choose(el: HTMLElement, id: string): void {
    const select = el.querySelector('select')!;
    select.value = id;
    select.dispatchEvent(new Event('change'));
  }

  it('offers the active departments and chooses none by itself, not even the default', async () => {
    const { fixture, control, el } = await render('', { autoSelectOnly: true });
    lookup().flush(DEPARTMENTS);
    await settle(fixture);

    expect(offered(el)).toEqual(['general', 'it']);
    expect(control.value).toBe('');
    expect(el.querySelector('select')?.value).toBe('');
  });

  it('takes the only active department of the first load, when asked to', async () => {
    const { fixture, control, el } = await render('', { autoSelectOnly: true });
    lookup().flush([IT, OLD]);
    await settle(fixture);

    expect(control.value).toBe('it');
    expect(el.querySelector('select')?.value).toBe('it');
  });

  it('does not take a department that becomes the only one later', async () => {
    const { fixture, control } = await render('', { autoSelectOnly: true });
    lookup().flush(DEPARTMENTS);
    await settle(fixture);
    await reload(fixture, [IT]);

    expect(control.value).toBe('');
  });

  it('clears a chosen department that a reload no longer offers, and asks again', async () => {
    const { fixture, control, el } = await render();
    lookup().flush(DEPARTMENTS);
    await settle(fixture);
    choose(el, 'it');

    await reload(fixture, [GENERAL, { ...IT, isActive: false }]);

    expect(control.value).toBe('');
    expect(el.textContent).toContain('لم يعد متاحًا');
    expect(el.querySelector('select')?.getAttribute('aria-invalid')).toBe('true');

    choose(el, 'general');
    await settle(fixture);
    expect(el.textContent).not.toContain('لم يعد متاحًا');
  });

  it('keeps an inactive current department selectable and says so', async () => {
    const { fixture, control, el } = await render('old');
    lookup().flush(DEPARTMENTS);
    await settle(fixture);

    expect(offered(el)).toEqual(['general', 'it', 'old']);
    expect(control.value).toBe('old');
    expect(el.querySelector('select')?.value).toBe('old');
    expect(el.textContent).toContain('القسم الحالي معطّل');
  });

  it('asks to wait, not for a department, while the list is loading', async () => {
    const { fixture, el } = await render('', { error: 'القسم مطلوب.' });

    expect(el.textContent).toContain('انتظر حتى يكتمل تحميل الأقسام');
    expect(el.textContent).not.toContain('القسم مطلوب');
    expect(el.querySelector('label')?.hasAttribute('for')).toBe(false);
    lookup().flush(DEPARTMENTS);
    await settle(fixture);
    expect(el.querySelector('label')?.getAttribute('for')).toBe('f');
  });

  it('shows the failure with its trace id and a retry that loads the list again', async () => {
    const { fixture, el } = await render();
    const failed = lookup();
    const traceId = failed.request.headers.get('X-Correlation-Id')!;
    failed.flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);

    expect(el.querySelector('select')).toBeNull();
    expect(el.querySelector('label')?.hasAttribute('for')).toBe(false);
    expect(el.textContent).toContain('تعذّر تحميل الأقسام');
    expect(el.textContent).toContain(traceId);

    el.querySelector('button')!.click();
    await settle(fixture);
    lookup().flush(DEPARTMENTS);
    await settle(fixture);
    expect(offered(el)).toEqual(['general', 'it']);
  });

  it('gives a next step and a retry when there is no active department', async () => {
    const { fixture, el } = await render();
    lookup().flush([]);
    await settle(fixture);

    expect(el.textContent).toContain('أنشئ قسمًا أو فعّل قسمًا أولًا.');
    el.querySelector('button')!.click();
    await settle(fixture);
    lookup().flush(DEPARTMENTS);
    await settle(fixture);
    expect(offered(el)).toEqual(['general', 'it']);
  });
});
