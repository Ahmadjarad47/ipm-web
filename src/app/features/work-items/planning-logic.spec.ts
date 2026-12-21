import { describe, expect, it } from 'vitest';
import { formatHours, isPlayableVideo, isPreviewableImage, MAX_HOURS, parseHours, parsePercent, planningProblems } from './planning-logic';
import { WorkItemPlanning } from '@domain/work-items/work-item.models';

const EMPTY: WorkItemPlanning = { accountableId: null, versionId: null, estimateHours: null, remainingHours: null, progressPercent: null };

describe('planning logic', () => {
  it('parses hours and percents as typed', () => {
    expect(parseHours('')).toBeNull();
    expect(parseHours(null)).toBeNull();
    expect(parseHours('12.5')).toBe(12.5);
    expect(parseHours('1,5')).toBe(1.5);
    expect(parseHours('2.345')).toBe(2.35);
    expect(parseHours(3)).toBe(3);
    expect(parseHours('abc')).toBeNaN();
    expect(parsePercent(' 35 ')).toBe(35);
    expect(parsePercent('')).toBeNull();
    expect(parsePercent('x')).toBeNaN();
  });

  it('checks hours: not negative, not too large, remaining within the estimate', () => {
    expect(planningProblems({ ...EMPTY, estimateHours: -1 }, false)).toEqual({ estimateHours: expect.any(String) });
    expect(planningProblems({ ...EMPTY, estimateHours: MAX_HOURS + 1 }, false)).toEqual({ estimateHours: expect.any(String) });
    expect(planningProblems({ ...EMPTY, estimateHours: 4, remainingHours: 6 }, false)).toEqual({ remainingHours: 'المتبقي لا يتجاوز التقدير' });
    expect(planningProblems({ ...EMPTY, estimateHours: 4, remainingHours: 4 }, false)).toEqual({});
    expect(planningProblems({ ...EMPTY, remainingHours: Number.NaN }, false)).toEqual({ remainingHours: 'أدخل رقمًا' });
  });

  it('checks the percent only when it is typed by hand', () => {
    expect(planningProblems({ ...EMPTY, progressPercent: 120 }, false)).toEqual({ progressPercent: 'النسبة بين 0 و 100' });
    expect(planningProblems({ ...EMPTY, progressPercent: 120 }, true)).toEqual({});
  });

  it('formats hours', () => {
    expect(formatHours(null)).toBe('—');
    expect(formatHours(8)).toBe('8 س');
    expect(formatHours(12.5)).toBe('12.5 س');
    expect(formatHours(1.25)).toBe('1.25 س');
  });

  it('tells images and videos apart by name or type', () => {
    expect(isPreviewableImage('a.PNG')).toBe(true);
    expect(isPreviewableImage('scan', 'image/jpeg')).toBe(true);
    expect(isPreviewableImage('logo.svg', 'image/svg+xml')).toBe(false);
    expect(isPlayableVideo('demo.mp4')).toBe(true);
    expect(isPlayableVideo('clip', 'video/webm')).toBe(true);
    expect(isPlayableVideo('movie.avi')).toBe(false);
  });
});
