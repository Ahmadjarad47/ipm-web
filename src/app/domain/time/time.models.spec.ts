import { describe, expect, it } from 'vitest';
import {
  canChangeEntry,
  defaultActivityId,
  MAX_ENTRY_HOURS,
  selectableActivities,
  sortEntries,
  sumHours,
  TimeActivity,
  TimeEntry,
  timeEntryParams,
  timeEntryProblems,
} from './time.models';

const activity = (id: string, over: Partial<TimeActivity> = {}): TimeActivity => ({ id, name: id, sortOrder: 0, active: true, isDefault: false, version: 1, ...over });
const entry = (id: string, spentOn: string, createdAt: string, hours = 1): TimeEntry => ({
  id, workItemId: 'w', projectId: 'p', userId: 'u', userName: '', spentOn, hours, activityId: null, activityName: null, comment: '', loggedBy: 'u', createdAt, version: 1,
});

describe('time logging logic', () => {
  it('keeps only the filters that hold a value in the query', () => {
    expect(timeEntryParams({ projectId: 'p1', userId: ' ', workItemId: null, from: '2026-12-01', page: 1, pageSize: 50 })).toEqual({
      page: '1', pageSize: '50', projectId: 'p1', from: '2026-12-01',
    });
  });

  it('checks the date and the hours of an entry', () => {
    const today = '2026-12-20';
    expect(timeEntryProblems({ spentOn: '2026-12-20', hours: 1.5 }, today)).toEqual({});
    expect(timeEntryProblems({ spentOn: '2026-12-21', hours: 1 }, today)).toEqual({ spentOn: 'لا يُسجَّل وقت لتاريخ بعد اليوم' });
    expect(timeEntryProblems({ spentOn: null, hours: null }, today)).toEqual({ spentOn: 'التاريخ مطلوب', hours: 'عدد الساعات مطلوب' });
    expect(timeEntryProblems({ spentOn: today, hours: 0 }, today)).toEqual({ hours: 'الساعات أكبر من صفر' });
    expect(timeEntryProblems({ spentOn: today, hours: MAX_ENTRY_HOURS + 1 }, today)).toEqual({ hours: expect.stringContaining('999') });
    expect(timeEntryProblems({ spentOn: today, hours: MAX_ENTRY_HOURS }, today)).toEqual({});
    expect(timeEntryProblems({ spentOn: today, hours: Number.NaN }, today)).toEqual({ hours: 'أدخل رقمًا' });
  });

  it('starts a new entry with the active default activity', () => {
    expect(defaultActivityId([activity('a'), activity('b', { isDefault: true })])).toBe('b');
    expect(defaultActivityId([activity('a', { isDefault: true, active: false })])).toBeNull();
    expect(defaultActivityId([])).toBeNull();
  });

  it('offers active activities in order, keeping the one an entry already uses', () => {
    const list = [activity('c', { sortOrder: 3 }), activity('a', { sortOrder: 1 }), activity('off', { active: false, sortOrder: 2 })];
    expect(selectableActivities(list).map((a) => a.id)).toEqual(['a', 'c']);
    expect(selectableActivities(list, 'off').map((a) => a.id)).toEqual(['a', 'off', 'c']);
  });

  it('sums hours without floating point noise', () => {
    expect(sumHours([{ hours: 0.1 }, { hours: 0.2 }])).toBe(0.3);
    expect(sumHours([])).toBe(0);
  });

  it('lets the owner change their entry with time.log, and anyone with time.manage', () => {
    expect(canChangeEntry({ userId: 'me' }, 'me', true, false)).toBe(true);
    expect(canChangeEntry({ userId: 'me' }, 'me', false, false)).toBe(false);
    expect(canChangeEntry({ userId: 'other' }, 'me', true, false)).toBe(false);
    expect(canChangeEntry({ userId: 'other' }, 'me', false, true)).toBe(true);
    expect(canChangeEntry({ userId: 'other' }, null, true, false)).toBe(false);
  });

  it('sorts entries newest day first, then the latest written', () => {
    const list = [entry('a', '2026-12-01', '2026-12-01T08:00:00Z'), entry('b', '2026-12-03', '2026-12-03T08:00:00Z'), entry('c', '2026-12-01', '2026-12-02T08:00:00Z')];
    expect(sortEntries(list).map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });
});
