import { describe, expect, it } from 'vitest';
import { MyTaskItem, TaskBucket } from '@domain/work-items/work-item.models';
import { groupByBucket, parsePriorities, toggle } from './my-tasks-groups';

const task = (id: string, bucket?: TaskBucket | null) => ({ id, bucket }) as MyTaskItem;

describe('my tasks grouping', () => {
  it('orders sections overdue, today, week, later, none and keeps the incoming order inside each', () => {
    const groups = groupByBucket([task('a', 'later'), task('b', 'overdue'), task('c', 'later'), task('d', 'none'), task('e', 'today')]);

    expect(groups.map((g) => g.bucket)).toEqual(['overdue', 'today', 'later', 'none']);
    expect(groups.map((g) => g.label)).toEqual(['متأخرة', 'اليوم', 'لاحقاً', 'بلا موعد']);
    expect(groups[2].items.map((i) => i.id)).toEqual(['a', 'c']);
  });

  it('leaves empty sections out and treats a missing bucket as no due date', () => {
    expect(groupByBucket([])).toEqual([]);
    expect(groupByBucket([task('x'), task('y', null)]).map((g) => g.bucket)).toEqual(['none']);
  });

  it('reads only known priorities from the URL', () => {
    expect(parsePriorities('high,bogus,critical')).toEqual(['high', 'critical']);
    expect(parsePriorities(null)).toEqual([]);
  });

  it('toggles a value in a list', () => {
    expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggle(['a', 'b'], 'a')).toEqual(['b']);
  });
});
