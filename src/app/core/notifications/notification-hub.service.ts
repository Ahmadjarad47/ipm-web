import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import type { HubConnection, HubConnectionState } from '@microsoft/signalr';
import { Observable, Subject } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { AuthService } from '@core/auth/auth.service';
import { ServerNotification } from '@domain/activity/activity.api';

const EVENT = 'notificationReceived';

/**
 * Owns the one SignalR connection to the notifications hub. Connects while signed in, disconnects on logout
 * (also stopped on the service's own teardown, defensively — it is root-provided so that normally only happens
 * at app shutdown/HMR). The access-token factory re-reads `AuthService.token()` on every (re)connect attempt, so
 * a background token renewal never needs to tear the connection down.
 *
 * The SignalR library is loaded on the first connect, to keep it out of the initial bundle. One handler per hub
 * event feeds `received$` / `reconnected$`, so subscribers may arrive before the connection exists and nothing
 * stacks up across subscribe/unsubscribe cycles. SignalR's automatic reconnect only replaces the transport,
 * never the registered handlers.
 */
@Injectable({ providedIn: 'root' })
export class NotificationHubService {
  private readonly auth = inject(AuthService);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly received = new Subject<ServerNotification>();
  private readonly reconnected = new Subject<void>();
  /** Shared by concurrent connects, so only one connection is ever built. */
  private building: Promise<void> | undefined;
  private hub: { connection: HubConnection; idle: HubConnectionState } | undefined;
  private destroyed = false;
  /** The last `stop()`, so a new sign-in waits for it instead of finding the connection still closing. */
  private stopping: Promise<void> | undefined;

  /** True once the connection is actually established (not merely "wanted"); gates the sound/poll fallback. */
  readonly connected = signal(false);

  /** Multicast: every subscriber shares the single underlying hub registration (see the class doc). */
  readonly received$: Observable<ServerNotification> = this.received.asObservable();
  /** Fires once per `(re)connected` — a cue to refetch, since SignalR never replays what was missed while down. */
  readonly reconnected$: Observable<void> = this.reconnected.asObservable();

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) void this.connect();
      else void this.disconnect();
    });

    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      void this.disconnect();
    });
  }

  protected loadSignalR(): Promise<typeof import('@microsoft/signalr')> {
    return import('@microsoft/signalr');
  }

  private async build(): Promise<void> {
    const { HubConnectionBuilder, HubConnectionState, LogLevel } = await this.loadSignalR();
    const connection = new HubConnectionBuilder()
      .withUrl(`${this.baseUrl}/hubs/notifications`, { accessTokenFactory: () => this.auth.token() ?? '' })
      .withAutomaticReconnect([0, 2_000, 5_000, 10_000, 30_000])
      .configureLogging(LogLevel.Warning)
      .build();

    connection.on(EVENT, (n: ServerNotification) => this.received.next(n));
    connection.onreconnected(() => {
      this.connected.set(true);
      this.reconnected.next();
    });
    connection.onreconnecting(() => this.connected.set(false));
    connection.onclose(() => this.connected.set(false));

    this.hub = { connection, idle: HubConnectionState.Disconnected };
  }

  private async connect(): Promise<void> {
    try {
      await (this.building ??= this.build().catch((error: unknown) => {
        this.building = undefined;
        throw error;
      }));
      await this.stopping;
      // Signed out (or torn down) while the library was loading: open nothing.
      if (this.destroyed || !this.auth.isAuthenticated()) return;
      const { connection, idle } = this.hub!;
      if (connection.state !== idle) return;
      await connection.start();
      this.connected.set(true);
    } catch {
      // withAutomaticReconnect only covers a drop after a successful start; a failed first attempt is retried
      // by NotificationStore's reduced-frequency poll fallback instead of hand-rolling a second retry loop here.
      this.connected.set(false);
    }
  }

  private async disconnect(): Promise<void> {
    this.connected.set(false);
    if (this.hub && this.hub.connection.state !== this.hub.idle) {
      this.stopping = this.hub.connection.stop().catch(() => undefined);
      await this.stopping;
    }
  }
}
