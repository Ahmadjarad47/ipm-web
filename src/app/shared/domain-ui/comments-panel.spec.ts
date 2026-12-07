import { HttpEventType } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { CommentsApi } from '@domain/activity/activity.api';
import { ProjectLookup } from '@domain/projects/project.api';
import { DEFAULT_SETTINGS } from '@domain/settings/settings.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { UserLookup } from '@domain/users/user.api';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DialogService } from '@shared/ui/dialog/dialog.service';
import { CommentsPanel } from './comments-panel';

describe('CommentsPanel composer with attachments', () => {
  let fixture: ComponentFixture<CommentsPanel>;
  let createWithFiles: ReturnType<typeof vi.fn>;
  let create: ReturnType<typeof vi.fn>;
  let upload$: Subject<unknown>;
  const root = () => fixture.nativeElement as HTMLElement;

  async function render(permissions: string[]) {
    upload$ = new Subject();
    createWithFiles = vi.fn(() => upload$);
    create = vi.fn(() => of({}));
    TestBed.configureTestingModule({
      providers: [
        { provide: CommentsApi, useValue: { forSubject: () => of([]), createWithFiles, create } },
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }), can: (p: string) => permissions.includes(p) } },
        { provide: SettingsStore, useValue: { value: signal({ ...DEFAULT_SETTINGS, attachmentMaxMb: 1 }) } },
        { provide: ProjectLookup, useValue: { get: () => undefined } },
        { provide: UserLookup, useValue: { items: signal([]), get: () => undefined, nameOf: () => '' } },
        { provide: ConfirmService, useValue: {} },
        { provide: DialogService, useValue: {} },
      ],
    });
    fixture = TestBed.createComponent(CommentsPanel);
    fixture.componentRef.setInput('subjectType', 'work-item');
    fixture.componentRef.setInput('subjectId', 'w1');
    fixture.componentRef.setInput('projectId', 'p1');
    await fixture.whenStable();
  }

  function pick(...files: File[]) {
    const input = root().querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  const submit = () => (root().querySelector('button[type=submit]') as HTMLButtonElement);

  it('offers attaching only with files.upload', async () => {
    await render(['comments.create']);
    expect(root().querySelector('input[type=file]')).toBeNull();
  });

  it('shows chosen files as chips, rejects bad ones, and allows sending without text', async () => {
    await render(['comments.create', 'files.upload']);
    expect(submit().disabled).toBe(true);

    pick(new File(['x'], 'a.pdf'), new File(['x'], 'virus.exe'));
    await fixture.whenStable();
    expect(root().querySelectorAll('.chosen li')).toHaveLength(1);
    expect(root().querySelector('.file-errors')?.textContent).toContain('virus.exe');
    expect(submit().disabled).toBe(false);

    submit().click();
    await fixture.whenStable();
    expect(createWithFiles).toHaveBeenCalledWith('work-item', 'w1', '', [expect.any(File)]);
    expect(create).not.toHaveBeenCalled();
    expect(root().querySelector('mat-progress-bar')).not.toBeNull();

    upload$.next({ type: HttpEventType.Response });
    await fixture.whenStable();
    expect(root().querySelectorAll('.chosen li')).toHaveLength(0);
    expect(root().querySelector('mat-progress-bar')).toBeNull();
  });

  it('removes a chosen file', async () => {
    await render(['comments.create', 'files.upload']);
    pick(new File(['x'], 'a.pdf'));
    await fixture.whenStable();
    (root().querySelector('.rm') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(root().querySelectorAll('.chosen li')).toHaveLength(0);
  });
});
