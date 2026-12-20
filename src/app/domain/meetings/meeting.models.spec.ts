import { describe, expect, it } from 'vitest';
import { agendaItemProblems, agendaMinutes, formatMinutes, meetingEnd, meetingParams, meetingProblems, meetingRights, moveInOrder, participantsWrite } from './meeting.models';

describe('meeting rules', () => {
  it('checks a meeting before it is sent (R1)', () => {
    expect(meetingProblems({ title: ' ', startsAt: null, durationMinutes: null })).toEqual({ title: 'العنوان مطلوب', startsAt: 'الموعد مطلوب', durationMinutes: 'المدة مطلوبة' });
    expect(meetingProblems({ title: 'x', startsAt: '2026-12-21T07:30:00Z', durationMinutes: 0 })['durationMinutes']).toContain('1440');
    expect(meetingProblems({ title: 'x', startsAt: '2026-12-21T07:30:00Z', durationMinutes: 1441 })['durationMinutes']).toBeDefined();
    expect(meetingProblems({ title: 'x'.repeat(201), startsAt: 'x', durationMinutes: 60 })['title']).toContain('200');
    expect(meetingProblems({ title: 'مراجعة', startsAt: '2026-12-21T07:30:00Z', durationMinutes: 90 })).toEqual({});
  });

  it('needs a title or a linked work item on an agenda item (R4)', () => {
    expect(agendaItemProblems({ title: '', workItemId: null, durationMinutes: null })['title']).toBe('اكتب عنوانًا أو اربط عملًا');
    expect(agendaItemProblems({ title: '', workItemId: 'w1', durationMinutes: null })).toEqual({});
    expect(agendaItemProblems({ title: 'بند', workItemId: null, durationMinutes: 0 })['durationMinutes']).toBeDefined();
  });

  it('leaves only outcomes and attendance open once the meeting is closed (R5)', () => {
    expect(meetingRights({ state: 'open' }, true)).toEqual({ edit: true, outcome: true, attendance: true, closeOrReopen: true });
    expect(meetingRights({ state: 'closed' }, true)).toEqual({ edit: false, outcome: true, attendance: true, closeOrReopen: true });
    expect(meetingRights({ state: 'open' }, false)).toEqual({ edit: false, outcome: false, attendance: false, closeOrReopen: false });
  });

  it('moves an agenda item up or down and keeps the list when it cannot move', () => {
    expect(moveInOrder(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveInOrder(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    const same = ['a', 'b'];
    expect(moveInOrder(same, 'a', -1)).toBe(same);
    expect(moveInOrder(same, 'x', 1)).toBe(same);
  });

  it('adds up the planned minutes and writes durations in Arabic', () => {
    expect(agendaMinutes([{ durationMinutes: 15, inBacklog: false }, { durationMinutes: null, inBacklog: false }, { durationMinutes: 30, inBacklog: true }])).toBe(15);
    expect(formatMinutes(45)).toBe('45 دقيقة');
    expect(formatMinutes(60)).toBe('ساعة');
    expect(formatMinutes(90)).toBe('ساعة و30 دقيقة');
    expect(formatMinutes(120)).toBe('ساعتان');
    expect(formatMinutes(185)).toBe('3 ساعات و5 دقائق');
    expect(formatMinutes(null)).toBe('—');
  });

  it('computes the end, the query string and the participants body', () => {
    expect(meetingEnd({ startsAt: '2026-12-21T07:30:00Z', durationMinutes: 90 }).toISOString()).toBe('2026-12-21T09:00:00.000Z');
    expect(meetingParams({ projectId: 'p1', state: null, from: ' ', to: '2026-12-19', page: 2, pageSize: 20 })).toEqual({ page: '2', pageSize: '20', projectId: 'p1', to: '2026-12-19' });
    expect(participantsWrite([{ userId: 'u1', userName: 'A', invited: true, attended: null }])).toEqual([{ userId: 'u1', invited: true, attended: null }]);
  });
});
