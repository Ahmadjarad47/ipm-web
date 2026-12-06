import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { correlationIdInterceptor, errorInterceptor } from '@core/http/interceptors';
import { AssigneePicker } from './assignee-picker';

const DEPARTMENTS = [
  { id: 'it', name: 'IT', isActive: true, isDefault: false },
  { id: 'qa', name: 'Quality', isActive: true, isDefault: false },
  { id: 'hr', name: 'People', isActive: true, isDefault: false },
  { id: 'old', name: 'Old', isActive: false, isDefault: false },
];

const user = (id: string, departmentId: string) => ({
  id,
  username: id,
  name: `User ${id}`,
  isActive: true,
  departmentId,
});
const USERS = [user('me', 'it'), user('u1', 'it'), user('u2', 'qa'), user('u3', 'qa')];

describe('AssigneePicker', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AssigneePicker>;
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

  async function render(inputs: Record<string, unknown> = {}): Promise<void> {
    fixture = TestBed.createComponent(AssigneePicker);
    for (const [name, value] of Object.entries({ userIds: ['u1', 'u2', 'u3'], ...inputs })) {
      fixture.componentRef.setInput(name, value);
    }
    el = fixture.nativeElement as HTMLElement;
    await settle();
    http.expectOne((r) => r.url.endsWith('/users/directory')).flush(USERS);
  }

  const lookup = () => http.expectOne((r) => r.url.endsWith('/departments/lookup'));

  async function load(answer: unknown[] = DEPARTMENTS): Promise<void> {
    lookup().flush(answer);
    await settle();
  }

  const ids = (selector: string) =>
    [...el.querySelectorAll<HTMLInputElement>(`${selector} input`)].map((i) => i.value);
  const main = () => ids(':scope > .list');
  const others = () => ids('.others');
  const select = () => el.querySelector('mat-select')!;
  const NAMES: Record<string, string> = { '': 'كل الأقسام', it: 'IT', qa: 'Quality', hr: 'People' };
  /** The department shown in the select, as its id. */
  const selected = (): string => {
    const text = el.querySelector('.mat-mdc-select-value-text')?.textContent?.trim() ?? '';
    return Object.entries(NAMES).find(([, name]) => name === text)?.[0] ?? text;
  };
  const panelOptions = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.mat-mdc-select-panel mat-option')];
  const openSelect = async (): Promise<void> => {
    el.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await settle();
  };

  async function chooseDepartment(id: string): Promise<void> {
    await openSelect();
    panelOptions().find((o) => o.textContent?.trim() === NAMES[id])!.click();
    await settle();
  }

  async function tick(id: string): Promise<void> {
    el.querySelector<HTMLInputElement>(`input[value="${id}"]`)!.click();
    await settle();
  }

  it("starts on the caller's department and names each member's department", async () => {
    await render();
    await load();

    expect(selected()).toBe('it');
    await openSelect();
    expect(panelOptions().map((o) => o.textContent?.trim())).toEqual(['IT', 'Quality', 'People']);
    expect(main()).toEqual(['u1']);
    expect(el.querySelector('.department')?.textContent?.trim()).toBe('IT');
    expect(el.querySelector('.others')).toBeNull();
  });

  it("starts on the first saved assignee's department", async () => {
    await render({ current: ['u2'], value: ['u2'] });
    await load();

    expect(selected()).toBe('qa');
    expect(main()).toEqual(['u2', 'u3']);
  });

  it('keeps picks from other departments listed when the department changes', async () => {
    await render();
    await load();
    await tick('u1');
    await chooseDepartment('qa');
    await tick('u3');

    expect(main()).toEqual(['u2', 'u3']);
    expect(others()).toEqual(['u1']);
    expect(el.textContent).toContain('مكلّفون من أقسام أخرى');
    expect(fixture.componentInstance.value()).toEqual(['u1', 'u3']);
  });

  it('keeps a saved assignee listed after unticking, and the department stays put', async () => {
    await render({ current: ['u2', 'u1'], value: ['u2', 'u1'] });
    await load();
    await tick('u2');
    await tick('u1');

    expect(selected()).toBe('qa');
    expect(others()).toEqual(['u1']);
    expect(fixture.componentInstance.value()).toEqual([]);
  });

  it('keeps an unticked pick from another department, and its focus, until the list changes', async () => {
    await render();
    await load();
    await tick('u1');
    await chooseDepartment('qa');
    const box = el.querySelector<HTMLInputElement>('.others input[value="u1"]')!;
    box.focus();
    await tick('u1');

    expect(fixture.componentInstance.value()).toEqual([]);
    expect(others()).toEqual(['u1']);
    expect(document.activeElement).toBe(box);
    await chooseDepartment('hr');
    expect(el.querySelector('.others')).toBeNull();
  });

  it('takes the focus when asked to, and keeps it inside while the list narrows', async () => {
    await render({ userIds: ['u2', 'u1'], focusOnOpen: true });
    expect((document.activeElement as HTMLInputElement).value).toBe('u2');

    // The focused row belongs to another department, so it goes when the departments arrive.
    await load();

    expect(document.activeElement).toBe(select());
  });

  it('says what the host says about an empty project, and points at its error', async () => {
    await render({ userIds: [], emptyText: 'اختر المشروع أولًا.', describedBy: 'err' });
    await load();

    expect(el.textContent).toContain('اختر المشروع أولًا.');
    expect(el.querySelector('[role="group"]')?.getAttribute('aria-describedby')).toBe('err');
  });

  it('says when the department has no member in the project', async () => {
    await render({ value: ['u1'] });
    await load();
    await chooseDepartment('hr');

    expect(main()).toEqual([]);
    expect(el.textContent).toContain('لا يوجد أعضاء من هذا القسم في المشروع.');
    expect(others()).toEqual(['u1']);
  });

  it('offers everyone when neither default department is known', async () => {
    await render({ userIds: ['u1', 'u2'] });
    await load([DEPARTMENTS[2]]);

    expect(selected()).toBe('');
    expect(main()).toEqual(['u1', 'u2']);
  });

  it('keeps a member of unknown department reachable', async () => {
    await render({ userIds: ['u1', 'u2', 'ghost'] });
    await load();

    expect(main()).toEqual(['u1', 'ghost']);
  });

  it('offers every member while the departments load', async () => {
    await render();

    expect(el.textContent).toContain('جارٍ تحميل الأقسام');
    expect(main()).toEqual(['u1', 'u2', 'u3']);
    await load();
    expect(main()).toEqual(['u1']);
  });

  it('stays usable when the departments fail, and filters after a retry', async () => {
    await render();
    const failed = lookup();
    const traceId = failed.request.headers.get('X-Correlation-Id')!;
    failed.flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(el.querySelector('mat-select')).toBeNull();
    expect(el.textContent).toContain('تعذّر تحميل الأقسام');
    expect(el.textContent).toContain(traceId);
    await tick('u2');
    expect(fixture.componentInstance.value()).toEqual(['u2']);

    el.querySelector('button')!.click();
    await settle();
    await load();
    expect(main()).toEqual(['u1']);
    expect(others()).toEqual(['u2']);
  });
});
