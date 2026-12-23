import { inject, Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { catchError, EMPTY, finalize, Observable, switchMap, timer } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';

/** Wait until the first page has its data before using the network for other pages. */
const DELAY_MS = 1000;
/** Then one page at a time: all at once would hold up a page the user opens meanwhile. */
const STEP_MS = 100;

/** Loads the code of the other pages in the background once someone is signed in. */
@Injectable({ providedIn: 'root' })
export class IdlePreloading implements PreloadingStrategy {
  private readonly auth = inject(AuthService);
  private waiting = 0;
  /** End of the first delay; nested routes arrive after it and only wait their turn. */
  private readyAt: number | undefined;

  preload(_route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (!this.auth.user()) {
      this.readyAt = undefined;
      return EMPTY;
    }
    const now = Date.now();
    this.readyAt ??= now + DELAY_MS;
    return timer(Math.max(0, this.readyAt - now) + this.waiting++ * STEP_MS).pipe(
      switchMap(() => (this.auth.user() ? load().pipe(catchError(() => EMPTY)) : EMPTY)),
      finalize(() => this.waiting--),
    );
  }
}
