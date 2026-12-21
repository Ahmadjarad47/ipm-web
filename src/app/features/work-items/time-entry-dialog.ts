import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isApiError } from '@core/models/api-error.model';
import { SettingsStore } from '@domain/settings/settings.api';
import { TimeActivityStore, TimeEntriesApi } from '@domain/time/time.api';
import { defaultActivityId, MAX_ENTRY_HOURS, selectableActivities, TimeEntry, TimeEntrySave, timeEntryProblems } from '@domain/time/time.models';
import { UserLookup } from '@domain/users/user.api';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { orgToday } from '@shared/util/org-date';
import { parseHours } from './planning-logic';

export interface TimeEntryDialogData {
  readonly workItemId: string;
  /** «ERP-12 — العنوان», shown under the title. */
  readonly subtitle: string;
  /** `null` logs a new entry. */
  readonly entry: TimeEntry | null;
  /** `time.manage`: may log or move time for another project member. */
  readonly canManage: boolean;
  /** Active project members the time may be logged for (with `canManage`). */
  readonly memberIds: readonly string[];
  readonly me: string;
}

const ENTRY_FIELDS: readonly string[] = ['spentOn', 'hours', 'activityId', 'comment', 'userId'];

/** Logs or edits one time entry: day, hours, activity, comment; the person only with `time.manage`. Closes with the saved entry. */
@Component({
  selector: 'app-time-entry-dialog',
  imports: [MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل الوقت المسجّل' : 'تسجيل وقت'" [subtitle]="data.subtitle">
      <form id="time-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        @if (data.canManage) {
          <mat-form-field class="span-2">
            <mat-label>الموظف</mat-label>
            <mat-select id="te-user" [value]="userId()" (selectionChange)="userId.set($event.value)">
              @for (u of people(); track u.id) { <mat-option [value]="u.id">{{ u.name }}@if (u.id === data.me) { (أنا) }</mat-option> }
            </mat-select>
            @if (errors()['userId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
            @else { <mat-hint>يمكنك تسجيل الوقت لأي عضو في المشروع.</mat-hint> }
          </mat-form-field>
        }
        <mat-form-field>
          <mat-label>التاريخ</mat-label>
          <input matInput class="ltr" dir="ltr" id="te-date" required [matDatepicker]="dp" [max]="maxDate" [value]="date()"
            (dateInput)="date.set($event.value)" (dateChange)="date.set($event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="dp" />
          <mat-datepicker #dp />
          @if (errors()['spentOn']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الساعات</mat-label>
          <input matInput id="te-hours" class="ltr" dir="ltr" type="number" min="0.01" [max]="maxHours" step="0.25" inputmode="decimal" required
            [value]="hours()" (input)="hours.set($any($event.target).value)" />
          @if (errors()['hours']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else { <mat-hint>مثال: 1.5 = ساعة ونصف</mat-hint> }
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>نوع النشاط</mat-label>
          <mat-select id="te-activity" [value]="activityId()" (selectionChange)="activityId.set($event.value)">
            <mat-option [value]="null">— بدون —</mat-option>
            @for (a of activities(); track a.id) { <mat-option [value]="a.id">{{ a.name }}@if (!a.active) { (معطّل) }</mat-option> }
          </mat-select>
          @if (errors()['activityId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>ملاحظة</mat-label>
          <textarea matInput id="te-comment" rows="3" maxlength="1000" [value]="comment()" (input)="comment.set($any($event.target).value)"></textarea>
          @if (errors()['comment']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else { <mat-hint align="end">{{ comment().length }} / 1000</mat-hint> }
        </mat-form-field>
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="time-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'تسجيل' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class TimeEntryDialog {
  protected readonly ref = inject<DialogRef<TimeEntry>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as TimeEntryDialogData;
  private readonly api = inject(TimeEntriesApi);
  private readonly activityStore = inject(TimeActivityStore);
  private readonly users = inject(UserLookup);
  private readonly settings = inject(SettingsStore);

  protected readonly editing = this.data.entry;
  protected readonly maxHours = MAX_ENTRY_HOURS;
  private readonly today = orgToday(this.settings.value().timeZone);
  protected readonly maxDate = isoToDate(this.today);

  protected readonly userId = signal(this.editing?.userId ?? this.data.me);
  protected readonly date = signal<Date | null>(isoToDate(this.editing?.spentOn ?? this.today));
  protected readonly hours = signal<string>(this.editing?.hours.toString() ?? '');
  protected readonly activityId = signal<string | null>(this.editing ? this.editing.activityId : defaultActivityId(this.activityStore.items()));
  protected readonly comment = signal(this.editing?.comment ?? '');
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected readonly activities = computed(() => selectableActivities(this.activityStore.items(), this.editing?.activityId ?? null));

  /** Active members, plus me and the entry's owner even if they are no longer members. */
  protected readonly people = computed(() =>
    [...new Set([this.data.me, ...this.data.memberIds, ...(this.editing ? [this.editing.userId] : [])])]
      .map((id) => this.users.get(id) ?? (id === this.editing?.userId ? { id, name: this.editing.userName || this.users.nameOf(id), active: false } : undefined))
      .filter((u): u is NonNullable<typeof u> => !!u && (u.active || u.id === this.data.me || u.id === this.editing?.userId))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  );

  protected save(): void {
    const spentOn = dateToIso(this.date());
    const hours = parseHours(this.hours());
    const problems = timeEntryProblems({ spentOn, hours }, this.today);
    this.errors.set(problems);
    this.formError.set('');
    if (Object.keys(problems).length || spentOn === null || hours === null) return;

    const userId = this.userId();
    const body: TimeEntrySave = {
      spentOn,
      hours,
      activityId: this.activityId(),
      comment: this.comment().trim() || null,
      // Only a manager names the person; when editing someone else's entry the owner is sent so it is never moved by accident.
      ...(this.data.canManage && (this.editing || userId !== this.data.me) ? { userId } : {}),
    };
    const request$ = this.editing ? this.api.update(this.editing.id, body, this.editing.version) : this.api.create(this.data.workItemId, body);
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
        const mapped = Object.fromEntries(Object.entries(e.details ?? {}).filter(([k]) => ENTRY_FIELDS.includes(k)));
        this.errors.set(mapped);
        if (!Object.keys(mapped).length) this.formError.set(e.message);
      },
    });
  }
}
