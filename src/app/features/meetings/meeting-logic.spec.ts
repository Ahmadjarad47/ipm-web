import { describe, expect, it } from 'vitest';
import { hasEnded, participantRows, participantsChanged, periodRange, rowsToWrite } from './meeting-logic';

const names: Record<string, string> = { u1: 'باسل', u2: 'أحمد', u3: 'سارة' };
const nameOf = (id: string) => names[id] ?? '—';

describe('meeting participants', () => {
  const saved = [{ userId: 'u3', userName: 'سارة', invited: true, attended: null }];

  it('lists the participants first, then the other members by name', () => {
    const rows = participantRows(saved, ['u1', 'u2', 'u3'], nameOf);
    expect(rows.map((r) => r.userId)).toEqual(['u3', 'u2', 'u1']);
    expect(rows[1]).toEqual({ userId: 'u2', name: 'أحمد', invited: false, attended: null });
  });

  it('sends the invited and those who attended, and drops the rest', () => {
    const rows = [
      { userId: 'u1', name: 'باسل', invited: true, attended: true },
      { userId: 'u2', name: 'أحمد', invited: false, attended: true },
      { userId: 'u3', name: 'سارة', invited: false, attended: false },
    ];
    expect(rowsToWrite(rows)).toEqual([
      { userId: 'u1', invited: true, attended: true },
      { userId: 'u2', invited: false, attended: true },
    ]);
  });

  it('notices a change of invitation or attendance', () => {
    const rows = participantRows(saved, ['u1'], nameOf);
    expect(participantsChanged(rows, saved)).toBe(false);
    expect(participantsChanged(rows.map((r) => (r.userId === 'u3' ? { ...r, attended: true } : r)), saved)).toBe(true);
    expect(participantsChanged(rows.map((r) => (r.userId === 'u1' ? { ...r, invited: true } : r)), saved)).toBe(true);
  });
});

describe('meeting periods', () => {
  it('lists upcoming meetings from today and past ones up to yesterday', () => {
    expect(periodRange('upcoming', '2026-12-20')).toEqual({ from: '2026-12-20', to: null });
    expect(periodRange('past', '2026-12-01')).toEqual({ from: null, to: '2026-11-30' });
  });

  it('knows when a meeting is over', () => {
    const now = new Date('2026-12-20T10:00:00Z');
    expect(hasEnded({ startsAt: '2026-12-20T08:00:00Z', durationMinutes: 120 }, now)).toBe(true);
    expect(hasEnded({ startsAt: '2026-12-20T09:30:00Z', durationMinutes: 60 }, now)).toBe(false);
  });
});
