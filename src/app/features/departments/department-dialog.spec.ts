import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorInterceptor } from '@core/http/interceptors';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DepartmentDialog } from './department-dialog';

describe('DepartmentDialog', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DepartmentDialog>;
  const close = vi.fn();

  function configure(id: string | null): void {
    close.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: DIALOG_DATA, useValue: { id } },
        { provide: DialogRef, useValue: { close } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DepartmentDialog);
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 2; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  const element = () => fixture.nativeElement as HTMLElement;

  async function submit(): Promise<void> {
    element().querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
  }

  it('shows a taken name under the field and stays open', async () => {
    configure(null);
    await settle();
    const name = element().querySelector<HTMLInputElement>('#dep-name')!;
    name.value = '  الجودة ';
    name.dispatchEvent(new Event('input'));
    await submit();

    const sent = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/departments'));
    expect(sent.request.body).toEqual({ name: 'الجودة', description: '' });
    sent.flush(
      { code: 'Department.NameTaken', detail: 'يوجد قسم بهذا الاسم.' },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();

    expect(element().querySelector('#dep-name-err')?.textContent).toContain('يوجد قسم بهذا الاسم.');
    expect(close).not.toHaveBeenCalled();
  });

  it('puts server field messages under their fields until the field changes', async () => {
    configure(null);
    await settle();
    const name = element().querySelector<HTMLInputElement>('#dep-name')!;
    name.value = 'IT';
    name.dispatchEvent(new Event('input'));
    await submit();
    http
      .expectOne((r) => r.method === 'POST')
      .flush(
        { errors: { Description: ['وصف غير صالح.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();

    const description = element().querySelector<HTMLTextAreaElement>('#dep-desc')!;
    expect(description.getAttribute('aria-describedby')).toBe('dep-desc-hint dep-desc-err');
    expect(element().querySelector('#dep-desc-err')?.textContent).toContain('وصف غير صالح.');
    expect(element().querySelector('#dep-name-hint')?.textContent).toContain('2 من 100');

    description.value = 'x';
    description.dispatchEvent(new Event('input'));
    await settle();
    expect(element().querySelector('#dep-desc-err')).toBeNull();
  });

  it('saves with the loaded version and reports a stale one to the caller', async () => {
    configure('d1');
    await settle();
    const record = { id: 'd1', name: 'IT', isActive: true, isDefault: false, version: 7 };
    http.expectOne((r) => r.url.endsWith('/departments/d1')).flush(record);
    await settle();
    await submit();

    // The API layer reads the record again before the PUT.
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/departments/d1')).flush(record);
    const put = http.expectOne((r) => r.method === 'PUT');
    expect(put.request.headers.get('If-Match')).toBe('"7"');
    put.flush({}, { status: 412, statusText: 'Precondition Failed' });
    await settle();

    expect(close).toHaveBeenCalledWith('stale');
  });
});
