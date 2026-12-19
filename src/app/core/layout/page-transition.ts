import { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';
import { prefersReducedMotion } from '@shared/util/platform';

/** The primary-outlet path of a router state (no query params, no fragment), e.g. `projects/42`. */
function pathOf(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let r: ActivatedRouteSnapshot | null = root; r; r = r.firstChild) parts.push(...r.url.map((s) => s.path));
  return parts.join('/');
}

/**
 * Router view-transition hook: animate only real page changes. Filters, search, paging and tabs that write
 * query params keep the same path, so they skip the page animation (the list or tab animates on its own).
 */
export function skipSamePageTransition({ transition, from, to }: ViewTransitionInfo): void {
  if (prefersReducedMotion() || pathOf(from) === pathOf(to)) transition.skipTransition();
}
