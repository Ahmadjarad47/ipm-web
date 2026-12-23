import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';

const fakeConnection = {
  state: 'Disconnected',
  start: vi.fn().mockResolvedValue(undefined),
  stop: vi.fn().mockImplementation(async function (this: typeof fakeConnection) {
    this.state = 'Disconnected';
  }),
  on: vi.fn(),
  off: vi.fn(),
  onreconnected: vi.fn(),
  onreconnecting: vi.fn(),
  onclose: vi.fn(),
};

let builds = 0;
let capturedUrl: string | undefined;
let capturedOptions: { accessTokenFactory?: () => string } | undefined;

vi.mock('@microsoft/signalr', () => ({
  HubConnectionState: { Disconnected: 'Disconnected', Connected: 'Connected' },
  LogLevel: { Warning: 2 },
  HubConnectionBuilder: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this['withUrl'] = (url: string, options: typeof capturedOptions) => {
      capturedUrl = url;
      capturedOptions = options;
      return this;
    };
    this['withAutomaticReconnect'] = () => this;
    this['configureLogging'] = () => this;
    this['build'] = () => {
      builds++;
      return fakeConnection;
    };
    return this;
  }),
}));

describe('NotificationHubService', () => {
  beforeEach(() => {
    fakeConnection.state = 'Disconnected';
    fakeConnection.start.mockClear().mockImplementation(async () => {
      fakeConnection.state = 'Connected';
    });
    fakeConnection.stop.mockClear();
    builds = 0;
    capturedUrl = undefined;
    capturedOptions = undefined;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  function session(token: string) {
    return {
      token,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'u1', name: 'U', email: 'u@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    };
  }

  /** Spies on the library load; call before the service is created. */
  async function spyOnLoad() {
    const { NotificationHubService } = await import('./notification-hub.service');
    const proto = NotificationHubService.prototype as unknown as { loadSignalR: () => Promise<unknown> };
    const original = proto.loadSignalR; // read before spying, or it calls itself
    return { NotificationHubService, load: vi.spyOn(proto, 'loadSignalR'), original };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it('reads the live access token on every (re)connect attempt via accessTokenFactory, not a captured value', async () => {
    const auth = TestBed.inject(AuthService);
    const { NotificationHubService } = await import('./notification-hub.service');
    TestBed.inject(NotificationHubService);

    auth.establish({
      token: 'first-token',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'u1', name: 'U', email: 'u@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    });
    TestBed.tick();
    await vi.waitFor(() => expect(capturedOptions).toBeDefined());
    expect(capturedUrl).toContain('/hubs/notifications');
    expect(capturedOptions?.accessTokenFactory?.()).toBe('first-token');

    auth.establish({
      token: 'second-token',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'u1', name: 'U', email: 'u@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    });
    TestBed.tick();
    expect(capturedOptions?.accessTokenFactory?.()).toBe('second-token');
  });

  it('connects when signed in and stops the connection on logout', async () => {
    const auth = TestBed.inject(AuthService);
    const { NotificationHubService } = await import('./notification-hub.service');
    TestBed.inject(NotificationHubService);

    auth.establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'u1', name: 'U', email: 'u@x', title: '' },
      systemPermissions: [],
      projectPermissions: {},
      denied: [],
    });
    TestBed.tick();
    await vi.waitFor(() => expect(fakeConnection.start).toHaveBeenCalled());

    auth.logout(false);
    TestBed.tick();
    await Promise.resolve();
    expect(fakeConnection.stop).toHaveBeenCalled();
  });

  it('opens no connection when the user signs out while the library is loading', async () => {
    const { NotificationHubService, load, original } = await spyOnLoad();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    load.mockImplementation(async function (this: unknown) {
      await gate;
      return original.call(this);
    });
    const auth = TestBed.inject(AuthService);
    auth.establish(session('t'));
    TestBed.inject(NotificationHubService);
    TestBed.tick();

    auth.logout(false);
    TestBed.tick();
    release();
    await vi.waitFor(() => expect(builds).toBe(1));
    await settle();

    expect(fakeConnection.start).not.toHaveBeenCalled();
  });

  it('stays disconnected when the library fails to load, and retries on the next connect', async () => {
    const { NotificationHubService, load } = await spyOnLoad();
    load.mockRejectedValueOnce(new Error('chunk failed'));
    const auth = TestBed.inject(AuthService);
    auth.establish(session('t'));
    const hub = TestBed.inject(NotificationHubService);
    TestBed.tick();
    await settle();
    expect(hub.connected()).toBe(false);
    expect(builds).toBe(0);

    auth.logout(false);
    TestBed.tick();
    auth.establish(session('t2'));
    TestBed.tick();

    await vi.waitFor(() => expect(hub.connected()).toBe(true));
    expect(builds).toBe(1);
  });

  it('reconnects after signing out and in again while the connection is still stopping', async () => {
    const auth = TestBed.inject(AuthService);
    const { NotificationHubService } = await import('./notification-hub.service');
    auth.establish(session('t'));
    const hub = TestBed.inject(NotificationHubService);
    TestBed.tick();
    await vi.waitFor(() => expect(hub.connected()).toBe(true));
    let stopped!: () => void;
    fakeConnection.stop.mockImplementationOnce(() => {
      fakeConnection.state = 'Disconnecting';
      return new Promise<void>((resolve) => (stopped = () => ((fakeConnection.state = 'Disconnected'), resolve())));
    });

    auth.logout(false);
    TestBed.tick();
    auth.establish(session('t2'));
    TestBed.tick();
    await settle();
    expect(fakeConnection.start).toHaveBeenCalledTimes(1);

    stopped();
    await vi.waitFor(() => expect(hub.connected()).toBe(true));
    expect(fakeConnection.start).toHaveBeenCalledTimes(2);
  });

  it('builds and starts a single connection for two quick connects', async () => {
    const auth = TestBed.inject(AuthService);
    const { NotificationHubService } = await import('./notification-hub.service');
    auth.establish(session('t'));
    TestBed.inject(NotificationHubService);
    TestBed.tick();
    auth.logout(false);
    TestBed.tick();
    auth.establish(session('t2'));
    TestBed.tick();

    await vi.waitFor(() => expect(fakeConnection.start).toHaveBeenCalled());
    await settle();

    expect(builds).toBe(1);
    expect(fakeConnection.start).toHaveBeenCalledTimes(1);
  });
});
