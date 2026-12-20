import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, of, switchMap } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { asPage, ifMatch } from '@core/api/query-params';
import { PagedResult } from '@core/models/entity.model';
import {
  AgendaItem,
  AgendaItemSave,
  Meeting,
  MeetingCreate,
  MeetingParticipant,
  MeetingQuery,
  MeetingSave,
  MeetingSummary,
  meetingParams,
  ParticipantWrite,
} from './meeting.models';

/** The one place that knows the wire shape of a meeting row: optional texts become empty strings, counts 0. */
export function toMeetingSummary(m: Partial<MeetingSummary> & Pick<MeetingSummary, 'id'>): MeetingSummary {
  return {
    projectId: '',
    projectCode: '',
    title: '',
    startsAt: '',
    durationMinutes: 60,
    state: 'open',
    authorId: '',
    version: 0,
    ...m,
    location: m.location ?? '',
    authorName: m.authorName ?? '',
    participantCount: m.participantCount ?? 0,
    agendaCount: m.agendaCount ?? 0,
    isInvited: !!m.isInvited,
  };
}

const toParticipant = (p: Partial<MeetingParticipant> & Pick<MeetingParticipant, 'userId'>): MeetingParticipant => ({
  userName: '',
  ...p,
  invited: p.invited ?? true,
  attended: p.attended ?? null,
});

const toAgendaItem = (a: Partial<AgendaItem> & Pick<AgendaItem, 'id'>): AgendaItem => ({
  position: 0,
  ...a,
  title: a.title ?? '',
  notes: a.notes ?? '',
  durationMinutes: a.durationMinutes ?? null,
  presenterId: a.presenterId ?? null,
  presenterName: a.presenterName ?? null,
  workItemId: a.workItemId ?? null,
  workItemRef: a.workItemRef ?? null,
  workItemTitle: a.workItemTitle ?? null,
  inBacklog: !!a.inBacklog,
  outcome: a.outcome ?? '',
});

type ServerMeeting = Partial<Meeting> & Pick<Meeting, 'id'>;

/** A meeting as the screens read it: every list present, the agenda in its order. */
export function toMeeting(m: ServerMeeting): Meeting {
  const participants = (m.participants ?? []).map(toParticipant);
  const agenda = (m.agenda ?? []).map(toAgendaItem).sort((a, b) => a.position - b.position);
  return {
    ...toMeetingSummary({ participantCount: participants.length, agendaCount: agenda.length, ...m }),
    participants,
    agenda,
    watcherIds: m.watcherIds ?? [],
  };
}

/** Meetings (R1–R5): listed across projects, written under the project, every change with `If-Match` on the meeting. */
@Injectable({ providedIn: 'root' })
export class MeetingsApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  private url(id: string, path = ''): string {
    return `${this.base}/meetings/${encodeURIComponent(id)}${path}`;
  }

  /** The meetings the caller may see (R3), nearest first. */
  list(query: MeetingQuery): Observable<PagedResult<MeetingSummary>> {
    return this.http
      .get<PagedResult<MeetingSummary> | readonly MeetingSummary[]>(`${this.base}/meetings`, { params: new HttpParams({ fromObject: meetingParams(query) }) })
      .pipe(map((r) => asPage(r)), map((p) => ({ ...p, items: p.items.map(toMeetingSummary) })));
  }

  get(id: string): Observable<Meeting> {
    return this.http.get<ServerMeeting>(this.url(id)).pipe(map(toMeeting));
  }

  create(projectId: string, body: MeetingCreate): Observable<Meeting> {
    return this.http.post<ServerMeeting>(`${this.base}/projects/${encodeURIComponent(projectId)}/meetings`, body).pipe(map(toMeeting));
  }

  update(id: string, body: MeetingSave, version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.put<ServerMeeting | null>(this.url(id), body, { headers: ifMatch(version) }));
  }

  /** Replaces the whole list; newly invited members are notified (R2). */
  setParticipants(id: string, participants: readonly ParticipantWrite[], version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.put<ServerMeeting | null>(this.url(id, '/participants'), { participants }, { headers: ifMatch(version) }));
  }

  close(id: string, version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.post<ServerMeeting | null>(this.url(id, '/close'), {}, { headers: ifMatch(version) }));
  }

  reopen(id: string, version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.post<ServerMeeting | null>(this.url(id, '/reopen'), {}, { headers: ifMatch(version) }));
  }

  remove(id: string, version: number): Observable<void> {
    return this.http.delete<void>(this.url(id), { headers: ifMatch(version) });
  }

  addAgendaItem(id: string, body: AgendaItemSave, version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.post<ServerMeeting | null>(this.url(id, '/agenda-items'), body, { headers: ifMatch(version) }));
  }

  updateAgendaItem(id: string, itemId: string, body: AgendaItemSave, version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.put<ServerMeeting | null>(this.url(id, `/agenda-items/${encodeURIComponent(itemId)}`), body, { headers: ifMatch(version) }));
  }

  removeAgendaItem(id: string, itemId: string, version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.delete<ServerMeeting | null>(this.url(id, `/agenda-items/${encodeURIComponent(itemId)}`), { headers: ifMatch(version) }));
  }

  /** The whole agenda in its new order (R4). */
  reorderAgenda(id: string, ids: readonly string[], version: number): Observable<Meeting> {
    return this.readAfter(id, this.http.put<ServerMeeting | null>(this.url(id, '/agenda-items/order'), { ids }, { headers: ifMatch(version) }));
  }

  /** The meeting the write answered with, or a fresh read when it answered nothing (204) or something else. */
  private readAfter(id: string, write$: Observable<ServerMeeting | null>): Observable<Meeting> {
    return write$.pipe(switchMap((r) => (r && typeof r === 'object' && r.id === id && Array.isArray(r.participants) ? of(toMeeting(r)) : this.get(id))));
  }
}
