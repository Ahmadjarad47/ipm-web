/** A meeting is open until someone closes it; a closed one keeps only its outcomes and attendance editable (R5). */
export type MeetingState = 'open' | 'closed';

export const MEETING_STATE_LABELS: Readonly<Record<MeetingState, string>> = {
  open: 'مفتوح',
  closed: 'مغلق',
};

/** A row of `GET /meetings` («الاجتماعات»): nearest first. */
export interface MeetingSummary {
  readonly id: string;
  readonly projectId: string;
  readonly projectCode: string;
  readonly title: string;
  readonly location: string;
  /** ISO instant (UTC); shown in the organisation time zone. */
  readonly startsAt: string;
  /** 1–1440. */
  readonly durationMinutes: number;
  readonly state: MeetingState;
  readonly authorId: string;
  readonly authorName: string;
  readonly participantCount: number;
  readonly agendaCount: number;
  /** The caller is invited: they see the meeting even without `meetings.view` (R3). */
  readonly isInvited: boolean;
  readonly version: number;
}

/** A project member on the meeting: `invited` sends the `meeting.invited` notification; `attended` is `null` until recorded. */
export interface MeetingParticipant {
  readonly userId: string;
  readonly userName: string;
  readonly invited: boolean;
  readonly attended: boolean | null;
}

/** One item of the agenda («جدول الأعمال»): a title, a linked work item of the same project, or both (R4). */
export interface AgendaItem {
  readonly id: string;
  readonly title: string;
  readonly notes: string;
  readonly durationMinutes: number | null;
  readonly presenterId: string | null;
  readonly presenterName: string | null;
  readonly workItemId: string | null;
  readonly workItemRef: string | null;
  readonly workItemTitle: string | null;
  readonly position: number;
  /** Parked for a later meeting («مؤجل»). */
  readonly inBacklog: boolean;
  /** What was decided; still editable after the meeting is closed. */
  readonly outcome: string;
}

/** `GET /meetings/{id}`. */
export interface Meeting extends MeetingSummary {
  readonly participants: readonly MeetingParticipant[];
  /** In `position` order. */
  readonly agenda: readonly AgendaItem[];
  readonly watcherIds: readonly string[];
}

/** `PUT /meetings/{id}`. */
export interface MeetingSave {
  readonly title: string;
  readonly location?: string | null;
  readonly startsAt: string;
  readonly durationMinutes: number;
}

/** `POST /projects/{id}/meetings`: the invited members can be named at once. */
export interface MeetingCreate extends MeetingSave {
  readonly participantIds?: readonly string[];
}

/** One entry of `PUT /meetings/{id}/participants` (the whole list is sent). */
export interface ParticipantWrite {
  readonly userId: string;
  readonly invited: boolean;
  readonly attended?: boolean | null;
}

/** Body of `POST` / `PUT /meetings/{id}/agenda-items[/{itemId}]`; `outcome` only on the edit. */
export interface AgendaItemSave {
  readonly title?: string | null;
  readonly notes?: string | null;
  readonly durationMinutes?: number | null;
  readonly presenterId?: string | null;
  readonly workItemId?: string | null;
  readonly inBacklog?: boolean;
  readonly outcome?: string | null;
}

/** Filters of `GET /meetings`; `from` / `to` are calendar days (`yyyy-MM-dd`) in the organisation time zone, both inclusive. */
export interface MeetingQuery {
  readonly projectId?: string | null;
  readonly state?: MeetingState | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly page: number;
  readonly pageSize: number;
}

export const MAX_MEETING_MINUTES = 1440;
export const MAX_MEETING_TITLE = 200;
export const MAX_AGENDA_TITLE = 300;
export const MAX_MEETING_TEXT = 50000;

/** The query string of `GET /meetings`: only the filters that hold a value. */
export function meetingParams(query: MeetingQuery): Readonly<Record<string, string>> {
  const out: Record<string, string> = { page: String(query.page), pageSize: String(query.pageSize) };
  for (const key of ['projectId', 'state', 'from', 'to'] as const) {
    const value = query[key]?.trim();
    if (value) out[key] = value;
  }
  return out;
}

/** Client checks of a meeting before it is sent (the server re-checks R1); messages keyed like the API's field names. */
export function meetingProblems(save: { readonly title: string; readonly startsAt: string | null; readonly durationMinutes: number | null }): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const title = save.title.trim();
  if (!title) out['title'] = 'العنوان مطلوب';
  else if (title.length > MAX_MEETING_TITLE) out['title'] = `العنوان حتى ${MAX_MEETING_TITLE} حرف`;
  if (!save.startsAt) out['startsAt'] = 'الموعد مطلوب';
  const d = save.durationMinutes;
  if (d === null || Number.isNaN(d)) out['durationMinutes'] = 'المدة مطلوبة';
  else if (!Number.isInteger(d) || d < 1 || d > MAX_MEETING_MINUTES) out['durationMinutes'] = `المدة من 1 إلى ${MAX_MEETING_MINUTES} دقيقة`;
  return out;
}

/** R4: an item needs a title or a linked work item; its duration, when given, is 1–1440 minutes. */
export function agendaItemProblems(save: { readonly title: string; readonly workItemId: string | null; readonly durationMinutes: number | null }): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const title = save.title.trim();
  if (!title && !save.workItemId) out['title'] = 'اكتب عنوانًا أو اربط عملًا';
  else if (title.length > MAX_AGENDA_TITLE) out['title'] = `العنوان حتى ${MAX_AGENDA_TITLE} حرف`;
  const d = save.durationMinutes;
  if (d !== null && (Number.isNaN(d) || !Number.isInteger(d) || d < 1 || d > MAX_MEETING_MINUTES)) out['durationMinutes'] = `المدة من 1 إلى ${MAX_MEETING_MINUTES} دقيقة`;
  return out;
}

/** «ساعة و30 دقيقة», «45 دقيقة», «ساعتان». */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  const mins = m === 0 ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتان' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  return hours && mins ? `${hours} و${mins}` : hours || mins;
}

/** Minutes the agenda plans for (items without a duration count as nothing; parked items are left out). */
export function agendaMinutes(agenda: readonly Pick<AgendaItem, 'durationMinutes' | 'inBacklog'>[]): number {
  return agenda.reduce((sum, a) => sum + (a.inBacklog ? 0 : (a.durationMinutes ?? 0)), 0);
}

/** The instant the meeting ends. */
export function meetingEnd(m: Pick<MeetingSummary, 'startsAt' | 'durationMinutes'>): Date {
  return new Date(Date.parse(m.startsAt) + m.durationMinutes * 60_000);
}

/** What a member who may manage meetings can change (R5): a closed meeting keeps only its outcomes and attendance open. */
export interface MeetingRights {
  /** Title, place, time, duration, invitations, agenda items, order, delete. */
  readonly edit: boolean;
  readonly outcome: boolean;
  readonly attendance: boolean;
  readonly closeOrReopen: boolean;
}

export function meetingRights(meeting: Pick<MeetingSummary, 'state'>, canManage: boolean): MeetingRights {
  const open = meeting.state === 'open';
  return { edit: canManage && open, outcome: canManage, attendance: canManage, closeOrReopen: canManage };
}

/** The agenda ids with one item moved up (`-1`) or down (`+1`); the same list when it cannot move. */
export function moveInOrder(ids: readonly string[], id: string, delta: -1 | 1): readonly string[] {
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** The participants as `PUT /meetings/{id}/participants` takes them. */
export function participantsWrite(list: readonly MeetingParticipant[]): readonly ParticipantWrite[] {
  return list.map((p) => ({ userId: p.userId, invited: p.invited, attended: p.attended }));
}
