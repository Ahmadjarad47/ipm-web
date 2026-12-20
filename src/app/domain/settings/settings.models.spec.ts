import { describe, expect, it } from 'vitest';
import { sortWeekdays, workingDaysProblem } from './settings.models';

describe('working days (R13)', () => {
  it('needs at least one day from 1 to 7 without repeats', () => {
    expect(workingDaysProblem([])).toBe('اختر يوم عمل واحدًا على الأقل');
    expect(workingDaysProblem([0, 3])).toContain('1');
    expect(workingDaysProblem([8])).toBeDefined();
    expect(workingDaysProblem([1, 1])).toBe('يوم مكرر في أيام العمل');
    expect(workingDaysProblem([1, 2, 3, 4, 7])).toBeNull();
  });

  it('saves the days in ISO order', () => {
    expect(sortWeekdays([7, 1, 4, 2, 3])).toEqual([1, 2, 3, 4, 7]);
  });
});
