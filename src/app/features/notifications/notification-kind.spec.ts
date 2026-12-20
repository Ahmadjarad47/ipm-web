import { describe, expect, it } from 'vitest';
import { notificationKindLabel, notificationLink, notificationVisual } from './notification-kind';

describe('notification kinds', () => {
  it('shows a comment on a watched work item with the comment icon', () => {
    expect(notificationVisual('work-item.commented')).toEqual({ icon: 'comment', tone: 'info' });
  });

  it('falls back to a bell for unknown kinds', () => {
    expect(notificationVisual('something.new')).toEqual({ icon: 'bell', tone: 'neutral' });
    expect(notificationVisual(undefined)).toEqual({ icon: 'bell', tone: 'neutral' });
  });

  it('shows the accountable, watched and meeting kinds with their own icon and label', () => {
    expect(notificationVisual('work-item.accountable')).toEqual({ icon: 'user-check', tone: 'gold' });
    expect(notificationVisual('work-item.watched')).toEqual({ icon: 'eye', tone: 'info' });
    expect(notificationVisual('meeting.invited')).toEqual({ icon: 'calendar', tone: 'success' });
    expect(notificationKindLabel('work-item.accountable')).toBe('أصبحت المسؤول عن عمل');
    expect(notificationKindLabel('meeting.invited')).toBe('دعوة إلى اجتماع');
    expect(notificationKindLabel('x.y')).toBe('إشعار');
  });

  it('opens the meeting page from an invitation, whatever link shape the server built', () => {
    expect(notificationLink({ kind: 'meeting.invited', link: '/meetings/m1' })).toBe('/meetings/m1');
    expect(notificationLink({ kind: 'meeting.invited', link: '/projects/p1/meetings/m1?x=1' })).toBe('/meetings/m1');
    expect(notificationLink({ kind: 'work-item.accountable', link: '/work-items/w1' })).toBe('/work-items/w1');
  });
});
