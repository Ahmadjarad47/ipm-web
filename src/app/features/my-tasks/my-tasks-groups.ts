import { MyTaskItem, Priority, TaskBucket } from '@domain/work-items/work-item.models';

/** Display order of the due-date sections of the open tab. */
export const BUCKET_ORDER: readonly TaskBucket[] = ['overdue', 'today', 'week', 'later', 'none'];

export const BUCKET_LABELS: Readonly<Record<TaskBucket, string>> = {
  overdue: 'متأخرة',
  today: 'اليوم',
  week: 'هذا الأسبوع',
  later: 'لاحقاً',
  none: 'بلا موعد',
};

export interface BucketGroup {
  readonly bucket: TaskBucket;
  readonly label: string;
  readonly items: readonly MyTaskItem[];
}

/** Groups open tasks by bucket in display order; empty sections are left out and the server's order is kept inside each. */
export function groupByBucket(items: readonly MyTaskItem[]): readonly BucketGroup[] {
  return BUCKET_ORDER.map((bucket) => ({
    bucket,
    label: BUCKET_LABELS[bucket],
    items: items.filter((i) => (i.bucket ?? 'none') === bucket),
  })).filter((g) => g.items.length > 0);
}

/** Comma list from the URL -> known priorities only. */
export function parsePriorities(value: string | null): readonly Priority[] {
  const known: readonly Priority[] = ['low', 'medium', 'high', 'critical'];
  return (value ?? '').split(',').filter((p): p is Priority => (known as readonly string[]).includes(p));
}

export function toggle<T>(list: readonly T[], value: T): readonly T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}
