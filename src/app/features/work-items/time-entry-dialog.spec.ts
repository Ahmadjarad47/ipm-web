import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideArabicDateAdapter } from '@core/i18n/arabic-date-adapter';
import { SettingsStore } from '@domain/settings/settings.api';
import { DEFAULT_SETTINGS } from '@domain/settings/settings.models';
import { TimeActivityStore, TimeEntriesApi } from '@domain/time/time.api';
import { TimeEntry } from '@domain/time/time.models';
import { UserLookup } from '@domain/users/user.api';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { orgToday } from '@shared/util/org-date';
import { TimeEntryDialog, TimeEntryDialogData } from './time-entry-dialog';

describe('TimeEntryDialog', () => {
  let fixture: ComponentFixture<TimeEntryDialog>;
  let create: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  const close = vi.fn();
  const root = () => fixture.nativeElement as HTMLElement;
  const today = orgToday(DEFAULT_SETTINGS.timeZone);
  const users = [
    { id: 'me', name: 'أنا', active: true },
    { id: 'u2', name: 'سارة', active: true },
  ];

  async function render(data: Partial<TimeEntryDialogData> = {}) {
    close.mockReset();
    create = vi.fn(() => of({ id: 't1' }));
    update = vi.fn(() => of({ id: 't1' }));
    TestBed.configureTestingModule({
      providers: [
        provideArabicDateAdapter(),
        { provide: DIALOG_DATA, useValue: { workItemId: 'w1', subtitle: 'ERP-1', entry: null, canManage: false, memberIds: ['me', 'u2'], me: 'me', ...data } },
        { provide: DialogRef, useValue: { close } },
        { provide: TimeEntriesApi, useValue: { create, update } },
        { provide: TimeActivityStore, useValue: { items: signal([{ id: 'a1', name: 'تطوير', sortOrder: 1, active: true, isDefault: true, version: 1 }]) } },
        { provide: UserLookup, useValue: { get: (id: string) => users.find((u) => u.id === id), nameOf: (id: string) => users.find((u) => u.id === id)?.name ?? '—' } },
        { provide: SettingsStore, useValue: { value: signal(DEFAULT_SETTINGS) } },
      ],
    });
    fixture = TestBed.createComponent(TimeEntryDialog);
    await fixture.whenStable();
  }

  function type(selector: string, value: string) {
    const input = root().querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submit() {
    root().querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  it('logs my own time for today with the default activity, without naming the person', async () => {
    await render();
    expect(root().querySelector('#te-user')).toBeNull();
    type('#te-hours', '1.5');
    type('#te-comment', ' مراجعة ');
    await submit();
    expect(create).toHaveBeenCalledWith('w1', { spentOn: today, hours: 1.5, activityId: 'a1', comment: 'مراجعة' });
    expect(close).toHaveBeenCalled();
  });

  it('refuses empty or out of range hours before sending', async () => {
    await render();
    await submit();
    expect(root().textContent).toContain('عدد الساعات مطلوب');
    type('#te-hours', '1000');
    await submit();
    expect(root().textContent).toContain('999');
    expect(create).not.toHaveBeenCalled();
  });

  it('offers the person picker with time.manage and keeps the owner when editing', async () => {
    const entry: TimeEntry = {
      id: 't9', workItemId: 'w1', projectId: 'p1', userId: 'u2', userName: 'سارة', spentOn: '2026-01-05', hours: 2, activityId: null, activityName: null,
      comment: '', loggedBy: 'u2', createdAt: '2026-01-05T08:00:00Z', version: 3,
    };
    await render({ canManage: true, entry });
    expect(root().querySelector('#te-user')).not.toBeNull();
    await submit();
    expect(update).toHaveBeenCalledWith('t9', { spentOn: '2026-01-05', hours: 2, activityId: null, comment: null, userId: 'u2' }, 3);
  });
});
