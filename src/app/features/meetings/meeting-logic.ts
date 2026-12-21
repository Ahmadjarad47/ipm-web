import { MeetingParticipant, MeetingSummary, ParticipantWrite } from '@domain/meetings/meeting.models';
import { addDays } from '@shared/util/org-date';

/** One line of the «المدعوون والحضور» table: a participant, or a project member who can still be invited. */
export interface ParticipantRow {
  readonly userId: string;
  readonly name: string;
  readonly invited: boolean;
  readonly attended: boolean | null;
}

/**
 * The participants first (in their order), then the project members who are not on the meeting yet, by name.
 * `nameOf` names members; a participant keeps the name the server gave when it has one.
 */
export function participantRows(
  participants: readonly MeetingParticipant[],
  memberIds: readonly string[],
  nameOf: (id: string) => string,
): readonly ParticipantRow[] {
  const on = new Set(participants.map((p) => p.userId));
  const rows: ParticipantRow[] = participants.map((p) => ({ userId: p.userId, name: p.userName || nameOf(p.userId), invited: p.invited, attended: p.attended }));
  const others = [...new Set(memberIds)]
    .filter((id) => !on.has(id))
    .map((id) => ({ userId: id, name: nameOf(id), invited: false, attended: null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  return [...rows, ...others];
}

/** What `PUT /meetings/{id}/participants` gets: everyone invited or recorded as present; the rest are off the meeting. */
export function rowsToWrite(rows: readonly ParticipantRow[]): readonly ParticipantWrite[] {
  return rows.filter((r) => r.invited || r.attended === true).map((r) => ({ userId: r.userId, invited: r.invited, attended: r.attended }));
}

/** True when the table differs from what the server holds. */
export function participantsChanged(rows: readonly ParticipantRow[], saved: readonly MeetingParticipant[]): boolean {
  const write = rowsToWrite(rows);
  if (write.length !== saved.length) return true;
  const byId = new Map(saved.map((p) => [p.userId, p]));
  return write.some((w) => {
    const s = byId.get(w.userId);
    return !s || s.invited !== w.invited || (s.attended ?? null) !== (w.attended ?? null);
  });
}

export type MeetingPeriod = 'upcoming' | 'past';

/**
 * The day range of a period, from today in the organisation time zone: upcoming from today on, past up to yesterday
 * (today's meetings stay under «القادمة» for the whole day).
 */
export function periodRange(period: MeetingPeriod, today: string): { readonly from: string | null; readonly to: string | null } {
  return period === 'upcoming' ? { from: today, to: null } : { from: null, to: addDays(today, -1) };
}

/** True once the meeting's time is over. */
export function hasEnded(m: Pick<MeetingSummary, 'startsAt' | 'durationMinutes'>, now: Date = new Date()): boolean {
  return Date.parse(m.startsAt) + m.durationMinutes * 60_000 <= now.getTime();
}
