import { describe, expect, it } from 'vitest';
import { workingDurationText } from './work-item.models';

describe('working-day duration of a work item (R13)', () => {
  it('reads the number of working days in Arabic', () => {
    expect(workingDurationText(5)).toBe('5 أيام عمل');
    expect(workingDurationText(1)).toBe('يوم عمل واحد');
    expect(workingDurationText(2)).toBe('يوما عمل');
    expect(workingDurationText(12)).toBe('12 يوم عمل');
    expect(workingDurationText(0)).toBe('لا أيام عمل');
  });

  it('shows nothing while a date is missing', () => {
    expect(workingDurationText(null)).toBeNull();
    expect(workingDurationText(undefined)).toBeNull();
  });
});
