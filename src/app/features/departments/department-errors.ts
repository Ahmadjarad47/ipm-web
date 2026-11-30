import { effect, inject, Signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { ApiError, isApiError } from '@core/models/api-error.model';

/** The `ApiError` behind a resource failure (a resource wraps what is not an `Error` as `cause`). */
export function apiErrorOf(error: unknown): ApiError | null {
  const cause = (error as { cause?: unknown } | undefined)?.cause ?? error;
  return isApiError(cause) ? cause : null;
}

/**
 * A read the server refused (403) leaves nothing to show: the user is sent to the «not allowed» page.
 * Call in an injection context.
 */
export function redirectWhenForbidden(failure: Signal<ApiError | null>): void {
  const router = inject(Router);
  effect(() => {
    if (failure()?.status === 403) {
      untracked(() => void router.navigate(['/forbidden'], { replaceUrl: true }));
    }
  });
}
