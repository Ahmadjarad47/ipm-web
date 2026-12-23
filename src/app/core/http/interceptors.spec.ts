import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { ListCache } from '@core/state/list-cache';
import { errorInterceptor, invalidationInterceptor } from './interceptors';

describe('errorInterceptor: a 404', () => {
  const toast = { error: vi.fn() };
  let client: HttpClient;
  let http: HttpTestingController;
  const failure: { code?: string } = {};
  const NOT_FOUND = { status: 404, statusText: 'Not Found' };

  beforeEach(() => {
    toast.error.mockClear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting(), { provide: ToastService, useValue: toast }],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
  });

  const error = (e: { code?: string }) => (failure.code = e.code);

  it('without code or text is a missing feature: quiet when reading, told when writing', () => {
    client.get('/views').subscribe({ error });
    http.expectOne('/views').flush({ title: 'غير موجود', status: 404 }, NOT_FOUND);
    expect(failure.code).toBe('not_available');
    expect(toast.error).not.toHaveBeenCalled();

    client.post('/views', {}).subscribe({ error });
    http.expectOne('/views').flush({ title: 'غير موجود', status: 404 }, NOT_FOUND);
    expect(toast.error).toHaveBeenCalledWith('هذه الميزة غير متوفّرة على الخادم حالياً.');
  });

  it('of a deleted file still tells the user, though the body is an unread Blob', () => {
    client.get('/file', { responseType: 'blob' }).subscribe({ error });
    http.expectOne('/file').flush(new Blob(['{"code":"File.NotFound"}']), NOT_FOUND);
    expect(failure.code).toBe('not_found');
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});

describe('invalidationInterceptor: cached lists', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  let cache: ListCache;
  const api = (path: string) => `${TestBed.inject(API_BASE_URL)}${path}`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([invalidationInterceptor])), provideHttpClientTesting(), provideRouter([])],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'a', name: 'a', email: 'a@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    });
    cache = TestBed.inject(ListCache);
    cache.through('k', of('rows')).subscribe();
  });

  it('drops them as soon as a write succeeds, before the caller sees the answer', () => {
    let seen: unknown = 'not called';
    client.post(api('/work-items'), {}).subscribe(() => (seen = cache.peek('k')));
    http.expectOne(api('/work-items')).flush({});
    expect(seen).toBeUndefined();
  });

  it('keeps them on reads, failed writes and notification writes', () => {
    client.get(api('/work-items')).subscribe();
    http.expectOne(api('/work-items')).flush([]);
    client.post(api('/work-items'), {}).subscribe({ error: () => undefined });
    http.expectOne(api('/work-items')).flush({}, { status: 409, statusText: 'Conflict' });
    client.post(api('/notifications/read-all'), {}).subscribe();
    http.expectOne(api('/notifications/read-all')).flush({});
    expect(cache.peek('k')).toBe('rows');
  });

  it('does not store a list asked for before a write that ended first', () => {
    const answer = new Subject<string>();
    cache.through('late', answer).subscribe();
    client.put(api('/projects/p1'), {}).subscribe();
    http.expectOne(api('/projects/p1')).flush({});
    answer.next('stale');
    expect(cache.peek('late')).toBeUndefined();
  });
});
