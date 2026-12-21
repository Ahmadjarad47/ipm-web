import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { isApiError } from '@core/models/api-error.model';
import { MeetingsApi } from '@domain/meetings/meeting.api';
import { MAX_MEETING_MINUTES, MAX_MEETING_TITLE, Meeting, MeetingCreate, meetingProblems } from '@domain/meetings/meeting.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { UserLookup } from '@domain/users/user.api';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { orgDateOf, orgTimeOf, orgToday, orgWallTimeToIso } from '@shared/util/org-date';

export interface MeetingFormData {
  readonly projectId: string;
  /** `null` creates a meeting. */
  readonly meeting: Meeting | null;
  /** Project members who can be invited at creation (R2); invitations of an existing meeting are edited on its page. */
  readonly memberIds: readonly string[];
}

const MEETING_FIELDS: readonly string[] = ['title', 'location', 'startsAt', 'durationMinutes', 'participantIds'];

/** Creates or edits a meeting: title, place, day and time (organisation time zone) and duration; the invited members on creation. */
@Component({
  selector: 'app-meeting-form-dialog',
  imports: [MatButtonModule, MatCheckbox, MatDatepickerModule, MatFormFieldModule, MatInputModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل الاجتماع' : 'اجتماع جديد'" [subtitle]="'الموعد بتوقيت المؤسسة (' + timeZone + ').'">
      <form id="meeting-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field class="span-2">
          <mat-label>العنوان</mat-label>
          <input matInput id="mf-title" required [attr.maxlength]="maxTitle" [value]="title()" (input)="title.set($any($event.target).value)" />
          @if (errors()['title']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>المكان</mat-label>
          <input matInput id="mf-location" maxlength="200" placeholder="قاعة الاجتماعات، أو رابط الاجتماع" [value]="location()" (input)="location.set($any($event.target).value)" />
          @if (errors()['location']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>اليوم</mat-label>
          <input matInput class="ltr" dir="ltr" id="mf-date" required [matDatepicker]="dp" [value]="date()" (dateInput)="date.set($event.value)" (dateChange)="date.set($event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="dp" />
          <mat-datepicker #dp />
          @if (errors()['startsAt']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الساعة</mat-label>
          <input matInput class="ltr" dir="ltr" id="mf-time" type="time" required [value]="time()" (input)="time.set($any($event.target).value)" />
        </mat-form-field>
        <mat-form-field>
          <mat-label>المدة (دقائق)</mat-label>
          <input matInput class="ltr" dir="ltr" id="mf-duration" type="number" min="1" [max]="maxMinutes" step="15" required [value]="duration()" (input)="duration.set($any($event.target).value)" />
          @if (errors()['durationMinutes']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else { <mat-hint>من 1 إلى {{ maxMinutes }} دقيقة</mat-hint> }
        </mat-form-field>

        @if (!editing) {
          <fieldset class="span-2 people">
            <legend>المدعوون</legend>
            @for (u of people(); track u.id) {
              <mat-checkbox [checked]="invited().has(u.id)" (change)="toggle(u.id, $event.checked)">{{ u.name }}</mat-checkbox>
            } @empty {
              <span class="muted">لا يوجد أعضاء في المشروع.</span>
            }
            <small class="muted">يصل كل مدعو إشعار بالدعوة.</small>
            @if (errors()['participantIds']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
          </fieldset>
        }
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="meeting-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الاجتماع' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
    fieldset { border: 1px solid var(--c-border); border-radius: var(--r-md); margin: 0; padding: var(--s-3); display: flex; flex-wrap: wrap; gap: var(--s-1) var(--s-4); }
    legend { padding-inline: var(--s-1); font-weight: 600; }
    fieldset small { flex-basis: 100%; font-size: var(--fs-xs); }
  `,
})
export class MeetingFormDialog {
  protected readonly ref = inject<DialogRef<Meeting>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as MeetingFormData;
  private readonly api = inject(MeetingsApi);
  private readonly users = inject(UserLookup);

  protected readonly editing = this.data.meeting;
  protected readonly timeZone = inject(SettingsStore).value().timeZone;
  protected readonly maxTitle = MAX_MEETING_TITLE;
  protected readonly maxMinutes = MAX_MEETING_MINUTES;

  protected readonly title = signal(this.editing?.title ?? '');
  protected readonly location = signal(this.editing?.location ?? '');
  protected readonly date = signal<Date | null>(isoToDate(this.editing ? orgDateOf(this.timeZone, this.editing.startsAt) : orgToday(this.timeZone)));
  protected readonly time = signal(this.editing ? orgTimeOf(this.timeZone, this.editing.startsAt) : '10:00');
  protected readonly duration = signal<string>(String(this.editing?.durationMinutes ?? 60));
  protected readonly invited = signal<ReadonlySet<string>>(new Set());
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected readonly people = computed(() =>
    this.data.memberIds
      .map((id) => this.users.get(id))
      .filter((u): u is NonNullable<typeof u> => !!u && u.active)
      .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  );

  protected toggle(id: string, checked: boolean): void {
    this.invited.update((s) => {
      const next = new Set(s);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected save(): void {
    const day = dateToIso(this.date());
    const startsAt = day ? orgWallTimeToIso(day, this.time(), this.timeZone) : null;
    const raw = this.duration().toString().trim();
    const durationMinutes = raw === '' ? null : Number(raw);
    const problems = meetingProblems({ title: this.title(), startsAt, durationMinutes });
    this.errors.set(problems);
    this.formError.set('');
    if (Object.keys(problems).length || !startsAt || durationMinutes === null) return;

    const base = { title: this.title().trim(), location: this.location().trim() || null, startsAt, durationMinutes };
    const request$ = this.editing
      ? this.api.update(this.editing.id, base, this.editing.version)
      : this.api.create(this.data.projectId, { ...base, participantIds: [...this.invited()] } satisfies MeetingCreate);
    this.saving.set(true);
    request$.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (this.editing && (e.status === 409 || e.status === 412)) {
          this.ref.close();
          return;
        }
        const mapped = Object.fromEntries(Object.entries(e.details ?? {}).filter(([k]) => MEETING_FIELDS.includes(k)));
        this.errors.set(mapped);
        if (!Object.keys(mapped).length) this.formError.set(e.message);
      },
    });
  }
}
