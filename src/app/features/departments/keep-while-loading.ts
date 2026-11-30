import { linkedSignal, ResourceRef, Signal } from '@angular/core';

/**
 * The resource's value or, while the next one loads, the previous one: the screen stays (dimmed) instead of being
 * swapped for a skeleton, so it keeps its layout and focus. `undefined` before the first answer and after a failure.
 */
export function keepWhileLoading<T>(resource: ResourceRef<T | undefined>): Signal<T | undefined> {
  return linkedSignal<{ value: T | undefined; loading: boolean }, T | undefined>({
    source: () => ({ value: resource.value(), loading: resource.isLoading() }),
    computation: ({ value, loading }, previous) => value ?? (loading ? previous?.value : undefined),
  });
}
