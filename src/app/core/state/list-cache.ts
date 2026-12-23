import { effect, inject, Injectable, untracked } from '@angular/core';
import { concat, defer, Observable, of, tap } from 'rxjs';
import { AuthSession } from '@core/auth/auth.models';
import { AuthService } from '@core/auth/auth.service';

const MAX_ENTRIES = 40;

/**
 * Memory-only stale-while-revalidate cache for lists: a revisited screen shows the last answer at once while the server is asked again.
 *
 * Entries belong to the exact session object that fetched them: any new one (login, logout, grants re-read, token renewal) drops
 * everything, and so does every successful write (`invalidationInterceptor`), a 403 (`errorInterceptor`) and a realtime push (`NotificationStore`).
 * Nothing is cached without a session.
 */
@Injectable({ providedIn: 'root' })
export class ListCache {
  private readonly auth = inject(AuthService);
  private readonly entries = new Map<string, unknown>();
  private owner: AuthSession | null = untracked(this.auth.session);
  /** Bumped by `clear()`, so an answer to a request sent before it is not stored. */
  private epoch = 0;

  constructor() {
    // Frees the old entries as soon as the session changes; `sync` also checks on every read and write.
    effect(() => {
      this.auth.session();
      this.sync();
    });
  }

  peek<T>(key: string): T | undefined {
    return this.sync() ? (this.entries.get(key) as T | undefined) : undefined;
  }

  /** `source` with the cached value (if any) emitted first. A failure evicts the key, so a refusal never leaves old data showing. */
  through<T>(key: string, source: Observable<T>, keep: (value: T) => boolean = () => true): Observable<T> {
    return defer(() => {
      const session = this.sync();
      if (!session) return source;
      const epoch = this.epoch;
      const fresh = source.pipe(
        tap({
          next: (value) => {
            if (this.sync() !== session || this.epoch !== epoch) return;
            if (keep(value)) this.store(key, value);
            else this.entries.delete(key);
          },
          error: () => this.entries.delete(key),
        }),
      );
      return this.entries.has(key) ? concat(of(this.entries.get(key) as T), fresh) : fresh;
    });
  }

  clear(): void {
    this.entries.clear();
    this.epoch++;
  }

  private sync(): AuthSession | null {
    const session = untracked(this.auth.session);
    if (session !== this.owner) {
      this.owner = session;
      this.clear();
    }
    return session;
  }

  private store(key: string, value: unknown): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
  }
}
