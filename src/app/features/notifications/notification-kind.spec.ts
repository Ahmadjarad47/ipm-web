import { describe, expect, it } from 'vitest';
import { notificationVisual } from './notification-kind';

describe('notification kinds', () => {
  it('shows a comment on a watched work item with the comment icon', () => {
    expect(notificationVisual('work-item.commented')).toEqual({ icon: 'comment', tone: 'info' });
  });

  it('falls back to a bell for unknown kinds', () => {
    expect(notificationVisual('something.new')).toEqual({ icon: 'bell', tone: 'neutral' });
    expect(notificationVisual(undefined)).toEqual({ icon: 'bell', tone: 'neutral' });
  });
});
