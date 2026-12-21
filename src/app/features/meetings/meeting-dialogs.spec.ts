import { signal, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideArabicDateAdapter } from '@core/i18n/arabic-date-adapter';
import { MeetingsApi } from '@domain/meetings/meeting.api';
import { Meeting } from '@domain/meetings/meeting.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { DEFAULT_SETTINGS } from '@domain/settings/settings.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { AgendaItemDialog } from './agenda-item-dialog';
import { MeetingFormDialog } from './meeting-form-dialog';

const meeting: Meeting = {
  id: 'm1', projectId: 'p1', projectCode: 'ERP', title: 'مراجعة أسبوعية', location: '', startsAt: '2026-12-21T07:30:00Z', durationMinutes: 60, state: 'open',
  authorId: 'u1', authorName: 'A', participantCount: 0, agendaCount: 1, isInvited: false, version: 4, participants: [], watcherIds: [],
  agenda: [{ id: 'a1', title: 'التسليم', notes: 'ملاحظة', durationMinutes: 15, presenterId: null, presenterName: null, workItemId: null, workItemRef: null, workItemTitle: null, position: 1, inBacklog: false, outcome: '' }],
};

const users = [
  { id: 'u1', name: 'باسل', active: true },
  { id: 'u2', name: 'سارة', active: true },
];

function setup<T>(component: Type<T>, data: unknown, api: Partial<MeetingsApi>): { fixture: ComponentFixture<T>; close: ReturnType<typeof vi.fn> } {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideArabicDateAdapter(),
      { provide: DIALOG_DATA, useValue: data },
      { provide: DialogRef, useValue: { close } },
      { provide: MeetingsApi, useValue: api },
      { provide: WorkItemsApi, useValue: { list: () => of({ items: [], total: 0, page: 1, pageSize: 20 }) } },
      { provide: UserLookup, useValue: { get: (id: string) => users.find((u) => u.id === id), nameOf: (id: string) => users.find((u) => u.id === id)?.name ?? '—' } },
      { provide: SettingsStore, useValue: { value: signal(DEFAULT_SETTINGS) } },
    ],
  });
  return { fixture: TestBed.createComponent(component), close };
}

const root = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;

function type(f: ComponentFixture<unknown>, selector: string, value: string) {
  const input = root(f).querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

async function submit(f: ComponentFixture<unknown>) {
  root(f).querySelector('form')!.dispatchEvent(new Event('submit'));
  await f.whenStable();
}

describe('MeetingFormDialog', () => {
  it('creates a meeting at the typed time in the organisation zone, with the invited members', async () => {
    const create = vi.fn(() => of(meeting));
    const { fixture, close } = setup(MeetingFormDialog, { projectId: 'p1', meeting: null, memberIds: ['u1', 'u2'] }, { create });
    await fixture.whenStable();
    type(fixture, '#mf-title', ' مراجعة ');
    type(fixture, '#mf-time', '10:30');
    type(fixture, '#mf-duration', '90');
    (root(fixture).querySelectorAll('fieldset input[type=checkbox]')[1] as HTMLInputElement).click();
    await submit(fixture);
    expect(create).toHaveBeenCalledWith('p1', expect.objectContaining({ title: 'مراجعة', location: null, durationMinutes: 90, participantIds: ['u2'] }));
    const startsAt = (create.mock.calls[0] as unknown as [string, { startsAt: string }])[1].startsAt;
    expect(startsAt.slice(11, 16)).toBe('07:30');
    expect(close).toHaveBeenCalledWith(meeting);
  });

  it('refuses a duration outside 1–1440 minutes before sending (R1)', async () => {
    const create = vi.fn(() => of(meeting));
    const { fixture } = setup(MeetingFormDialog, { projectId: 'p1', meeting: null, memberIds: [] }, { create });
    await fixture.whenStable();
    type(fixture, '#mf-title', 'x');
    type(fixture, '#mf-duration', '0');
    await submit(fixture);
    expect(root(fixture).textContent).toContain('1440');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('AgendaItemDialog', () => {
  it('needs a title or a work item, then adds the item with the meeting version', async () => {
    const addAgendaItem = vi.fn(() => of(meeting));
    const { fixture, close } = setup(AgendaItemDialog, { meeting, item: null, presenters: [], outcomeOnly: false }, { addAgendaItem });
    await fixture.whenStable();
    await submit(fixture);
    expect(root(fixture).textContent).toContain('اكتب عنوانًا أو اربط عملًا');
    type(fixture, '#ag-title', 'المخاطر');
    type(fixture, '#ag-duration', '20');
    await submit(fixture);
    expect(addAgendaItem).toHaveBeenCalledWith('m1', { title: 'المخاطر', notes: null, durationMinutes: 20, presenterId: null, workItemId: null, inBacklog: false }, 4);
    expect(close).toHaveBeenCalledWith(meeting);
  });

  it('sends only the outcome when the meeting is closed (R5)', async () => {
    const updateAgendaItem = vi.fn(() => of(meeting));
    const closed = { ...meeting, state: 'closed' as const };
    const { fixture } = setup(AgendaItemDialog, { meeting: closed, item: meeting.agenda[0], presenters: [], outcomeOnly: true }, { updateAgendaItem });
    await fixture.whenStable();
    expect((root(fixture).querySelector('#ag-title') as HTMLInputElement).disabled).toBe(true);
    type(fixture, '#ag-outcome', ' تقرر التسليم يوم الخميس ');
    await submit(fixture);
    expect(updateAgendaItem).toHaveBeenCalledWith('m1', 'a1', { outcome: 'تقرر التسليم يوم الخميس' }, 4);
  });
});
