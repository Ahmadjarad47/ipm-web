import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_URL } from '@core/api/api.config';
import { AuthSession } from '@core/auth/auth.models';
import { AuthService } from '@core/auth/auth.service';
import { errorInterceptor } from '@core/http/interceptors';
import { NotificationHubService } from '@core/notifications/notification-hub.service';
import { NotificationSoundService } from '@core/notifications/notification-sound.service';
import { NotificationStore } from '@core/notifications/notification.store';
import { ServerNotification } from '@domain/activity/activity.api';
import { ListCache } from './list-cache';

const session = (id: string): AuthSession => ({
  token: `t-${id}`,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  user: { id, name: id, email: `${id}@x`, title: '' },
  systemPermissions: [],
  projectPermissions: {},
  denied: [],
});

describe('ListCache', () => {
  let auth: AuthService;
  let cache: ListCache;
  let received: Subject<ServerNotification>;

  beforeEach(() => {
    received = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: NotificationHubService, useValue: { received$: received, reconnected$: new Subject(), connected: signal(true) } },
        { provide: NotificationSoundService, useValue: { notify: () => undefined } },
      ],
    });
    auth = TestBed.inject(AuthService);
    auth.establish(session('a'));
    cache = TestBed.inject(ListCache);
  });

  /** Runs one request through the cache and returns what it emitted. */
  function load(key: string, answer?: string, keep?: (v: string) => boolean) {
    const source = new Subject<string>();
    const seen: string[] = [];
    cache.through(key, source, keep).subscribe({ next: (v) => seen.push(v), error: () => seen.push('error') });
    if (answer !== undefined) source.next(answer);
    return { source, seen };
  }

  it('emits the cached value first, then the fresh one', () => {
    load('k', 'old');
    const second = load('k');
    expect(second.seen).toEqual(['old']);
    second.source.next('new');
    expect(second.seen).toEqual(['old', 'new']);
    expect(cache.peek('k')).toBe('new');
  });

  it('keeps nothing of user A for user B, also without an effect run in between', () => {
    load('k', 'rows of A');
    auth.logout(false, { code: 'session_expired', message: '' });
    expect(cache.peek('k')).toBeUndefined();
    auth.establish(session('b'));
    expect(cache.peek('k')).toBeUndefined();
    expect(load('k').seen).toEqual([]);
  });

  it('is emptied by a grants re-read (refreshSession)', () => {
    load('k', 'rows');
    auth.refreshSession().subscribe();
    const me = { user: session('a').user, systemPermissions: [], projectPermissions: {}, denied: [] };
    TestBed.inject(HttpTestingController).expectOne(`${TestBed.inject(API_BASE_URL)}/auth/me`).flush(me);
    expect(cache.peek('k')).toBeUndefined();
  });

  it('does not store an answer to a request sent before a clear or a session change', () => {
    const beforeWrite = load('k');
    cache.clear();
    beforeWrite.source.next('stale');
    expect(cache.peek('k')).toBeUndefined();

    const beforeSwitch = load('k');
    auth.establish(session('b'));
    beforeSwitch.source.next('rows of A');
    expect(cache.peek('k')).toBeUndefined();
  });

  it('evicts the key when the request fails', () => {
    load('k', 'rows');
    const failing = load('k');
    failing.source.error(new Error('403'));
    expect(failing.seen).toEqual(['rows', 'error']);
    expect(cache.peek('k')).toBeUndefined();
  });

  it('is emptied by a 403 response, not by other failures', () => {
    const http = TestBed.inject(HttpClient);
    const backend = TestBed.inject(HttpTestingController);
    const fail = (status: number) => {
      http.get('/x').subscribe({ error: () => undefined });
      backend.expectOne('/x').flush(null, { status, statusText: 'no' });
    };
    load('k', 'rows');
    fail(500);
    expect(cache.peek('k')).toBe('rows');
    fail(403);
    expect(cache.peek('k')).toBeUndefined();
  });

  it('is emptied by a realtime notification push', () => {
    TestBed.inject(NotificationStore);
    load('k', 'rows');
    received.next({ id: 'n1' } as ServerNotification);
    expect(cache.peek('k')).toBeUndefined();
  });

  it('forgets an entry whose new answer is not worth keeping, drops the oldest past 40, and caches nothing signed out', () => {
    load('k', 'rows', (v) => !!v);
    load('k', '', (v) => !!v);
    expect(cache.peek('k')).toBeUndefined();

    for (let i = 0; i <= 40; i++) load(`n${i}`, 'x');
    expect(cache.peek('n0')).toBeUndefined();
    expect(cache.peek('n1')).toBe('x');

    auth.establish(null);
    load('out', 'x');
    expect(cache.peek('out')).toBeUndefined();
  });
});
