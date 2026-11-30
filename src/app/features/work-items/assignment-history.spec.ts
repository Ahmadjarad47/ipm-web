import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { correlationIdInterceptor, errorInterceptor } from '@core/http/interceptors';
import { AssignmentHistory } from './assignment-history';

const row = (id: string, userId: string, assignedAt: string, unassignedAt: string | null) => ({
  id,
  userId,
  departmentId: 'it',
  assignedAt,
  assignedBy: null,
  unassignedAt,
  unassignedBy: null,
});

describe('AssignmentHistory', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AssignmentHistory>;
  let el: HTMLElement;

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
      user: { id: 'me', name: 'Me', email: 'me@x', title: '' },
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

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(AssignmentHistory);
    fixture.componentRef.setInput('itemId', 'w1');
    el = fixture.nativeElement as HTMLElement;
    await settle();
  }

  const history = () => http.expectOne((r) => r.url.endsWith('/work-items/w1/assignments'));

  it('lists the assignments newest first with the department and the open one marked', async () => {
    await render();
    history().flush([
      row('a1', 'u1', '2026-01-01T08:00:00Z', '2026-01-03T08:00:00Z'),
      row('a2', 'u2', '2026-02-01T08:00:00Z', null),
    ]);
    http
      .expectOne((r) => r.url.endsWith('/departments/lookup'))
      .flush([{ id: 'it', name: 'IT', isActive: true, isDefault: false }]);
    // The names are asked for once there are rows to name.
    await settle();
    http
      .expectOne((r) => r.url.endsWith('/users/directory'))
      .flush([
        { id: 'u1', username: 'a', name: 'Amal', isActive: true },
        { id: 'u2', username: 'b', name: 'Badr', isActive: true },
      ]);
    await settle();

    const rows = [...el.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Badr');
    expect(rows[0]).toContain('IT');
    expect(rows[0]).toContain('مستمر');
    expect(rows[1]).toContain('Amal');
    expect(rows[1]).not.toContain('مستمر');
  });

  it('says when nobody was ever assigned', async () => {
    await render();
    history().flush([]);
    await settle();

    expect(el.textContent).toContain('لا يوجد سجل تكليف');
  });

  it('shows the failure with its trace id and retries', async () => {
    await render();
    const failed = history();
    const traceId = failed.request.headers.get('X-Correlation-Id')!;
    failed.flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(el.textContent).toContain('تعذّر تحميل سجل التكليف.');
    expect(el.textContent).toContain(traceId);
    el.querySelector('button')!.click();
    await settle();
    history().flush([]);
    await settle();
    expect(el.textContent).toContain('لا يوجد سجل تكليف');
  });
});
