import { describe, expect, it } from 'vitest';
import { isLongChange, LONG_VALUE_CHARS, openProjectFieldLabel, openProjectValue, toOpenProjectHistory } from './openproject-history';

describe('OpenProject history', () => {
  it('labels known fields in Arabic, custom fields by their label, and leaves unknown keys as they are', () => {
    expect(openProjectFieldLabel('subject')).toBe('العنوان');
    expect(openProjectFieldLabel('done_ratio')).toBe('نسبة الإنجاز');
    expect(openProjectFieldLabel('status_explanation')).toBe('شرح حالة السير');
    expect(openProjectFieldLabel('cf:Customer')).toBe('Customer (حقل مخصص)');
    expect(openProjectFieldLabel('cf:')).toBe('حقل مخصص');
    expect(openProjectFieldLabel('story_points')).toBe('story_points');
  });

  it('collapses descriptions and long values', () => {
    expect(isLongChange({ field: 'description', from: 'a', to: 'b' })).toBe(true);
    expect(isLongChange({ field: 'subject', from: 'a', to: 'b' })).toBe(false);
    expect(isLongChange({ field: 'cf:Notes', from: null, to: 'x'.repeat(LONG_VALUE_CHARS + 1) })).toBe(true);
  });

  it('shows a dash for an empty side', () => {
    expect(openProjectValue(null)).toBe('—');
    expect(openProjectValue('  ')).toBe('—');
    expect(openProjectValue('New')).toBe('New');
  });

  it('orders the journal newest first and defaults missing changes', () => {
    const list = toOpenProjectHistory([
      { id: 'a', version: 1, at: '2025-01-01T00:00:00Z', actorId: null, actorName: 'X', changes: [] },
      { id: 'b', version: 3, at: '2025-03-01T00:00:00Z', actorId: null, actorName: 'X', changes: null as never },
      { id: 'c', version: 2, at: '2025-03-01T00:00:00Z', actorId: null, actorName: 'X', changes: [] },
    ]);
    expect(list.map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(list[0].changes).toEqual([]);
    expect(toOpenProjectHistory(null)).toEqual([]);
  });
});
