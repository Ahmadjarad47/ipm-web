import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { createEnvironmentInjector, EnvironmentInjector, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { invalidationInterceptor } from '@core/http/interceptors';
import { ApprovalListStore } from '../../features/approvals/approval-list.store';
import { AuditListStore } from '../../features/audit/audit-list.store';

describe('EntityListStore with the list cache', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([invalidationInterceptor])), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'a', name: 'a', email: 'a@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    });
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  /** A store as a screen owns it: destroyed with the screen. */
  function visit<S>(type: Type<S>) {
    const injector = createEnvironmentInjector([type], TestBed.inject(EnvironmentInjector));
    return { store: injector.get(type), leave: () => injector.destroy() };
  }

  const gets = (): TestRequest[] => http.match((r) => r.method === 'GET');
  const rows = (...ids: string[]) => ({ items: ids.map((id) => ({ id })), total: ids.length, page: 1, pageSize: 20 });
  const ids = (store: { items(): readonly { id: string }[] }) => store.items().map((i) => i.id);

  async function answer(body: object, status = 200): Promise<void> {
    await settle();
    const requests = gets();
    expect(requests).toHaveLength(1);
    requests[0].flush(body, { status, statusText: String(status) });
    await settle();
  }

  it('shows the rows of the last visit before the response, and still asks once', async () => {
    const first = visit(AuditListStore);
    expect(first.store.loading()).toBe(true);
    await answer(rows('1'));
    first.leave();

    const second = visit(AuditListStore);
    await settle();
    expect(ids(second.store)).toEqual(['1']);
    expect(second.store.loading()).toBe(false);
    await answer(rows('2'));
    expect(ids(second.store)).toEqual(['2']);
  });

  it('keeps the old rows, marked loading, while another page loads', async () => {
    const { store } = visit(AuditListStore);
    await answer(rows('1'));
    // Read first, as the rendered table does: the store keeps what was last shown.
    expect(ids(store)).toEqual(['1']);
    store.setPage(2);
    expect(ids(store)).toEqual(['1']);
    expect(store.loading()).toBe(true);
    await settle();
    expect(ids(store)).toEqual(['1']);
    await answer(rows('2'));
    expect(ids(store)).toEqual(['2']);
    expect(store.loading()).toBe(false);
  });

  it('reloads rows already on screen quietly', async () => {
    const { store } = visit(AuditListStore);
    await answer(rows('1'));
    store.reload();
    await settle();
    expect(store.loading()).toBe(false);
    expect(ids(store)).toEqual(['1']);
    await answer(rows('2'));
    expect(ids(store)).toEqual(['2']);
  });

  it('never shows the rows of one approvals box under another', async () => {
    const { store } = visit(ApprovalListStore);
    await answer(rows('inbox-1'));
    expect(ids(store)).toEqual(['inbox-1']);
    store.setBox('sent');
    expect(ids(store)).toEqual([]);
    expect(store.loading()).toBe(true);
    await answer(rows('sent-1'));
    store.setBox('inbox');
    expect(ids(store)).toEqual(['inbox-1']);
    await answer(rows('inbox-2'));
    expect(ids(store)).toEqual(['inbox-2']);
  });

  it('shows the error, not the cached rows, when the refresh is refused', async () => {
    const first = visit(AuditListStore);
    await answer(rows('1'));
    first.leave();

    const second = visit(AuditListStore);
    await answer({}, 403);
    expect(second.store.error()).toBeTruthy();
    expect(ids(second.store)).toEqual([]);
    second.leave();

    const third = visit(AuditListStore);
    await settle();
    expect(ids(third.store)).toEqual([]);
    expect(third.store.loading()).toBe(true);
  });
});
