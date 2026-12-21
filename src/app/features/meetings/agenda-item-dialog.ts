import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isApiError } from '@core/models/api-error.model';
import { MeetingsApi } from '@domain/meetings/meeting.api';
import { AgendaItem, AgendaItemSave, agendaItemProblems, MAX_AGENDA_TITLE, MAX_MEETING_MINUTES, MAX_MEETING_TEXT, Meeting } from '@domain/meetings/meeting.models';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { ItemFilterPicker, PickedItem } from '../work-items/filters-popover';

export interface AgendaItemDialogData {
  readonly meeting: Meeting;
  /** `null` adds an item at the end of the agenda. */
  readonly item: AgendaItem | null;
  /** Who may present: the participants and the project members (R4). */
  readonly presenters: readonly { readonly id: string; readonly name: string }[];
  /** R5: the meeting is closed, so only the outcome can change. */
  readonly outcomeOnly: boolean;
}

const AGENDA_FIELDS: readonly string[] = ['title', 'notes', 'durationMinutes', 'presenterId', 'workItemId', 'inBacklog', 'outcome'];

/** Adds or edits one agenda item; closes with the meeting as the server answered it. */
@Component({
  selector: 'app-agenda-item-dialog',
  imports: [MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell, ItemFilterPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل بند' : 'بند جديد في جدول الأعمال'" [subtitle]="data.meeting.title">
      <form id="agenda-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        @if (data.outcomeOnly) {
          <div class="alert alert--warning span-2" role="note"><div class="alert__text">الاجتماع مغلق: تُعدَّل النتيجة فقط. أعد فتحه لتعديل بقية البند.</div></div>
        }
        <mat-form-field class="span-2">
          <mat-label>العنوان</mat-label>
          <input matInput id="ag-title" [attr.maxlength]="maxTitle" [disabled]="data.outcomeOnly" [value]="title()" (input)="title.set($any($event.target).value)" />
          @if (errors()['title']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else { <mat-hint>اختياري إذا ربطت عملًا.</mat-hint> }
        </mat-form-field>
        @if (!data.outcomeOnly) {
          <div class="span-2">
            <app-item-filter-picker fieldId="ag-work-item" label="العمل المرتبط" [projectId]="data.meeting.projectId"
              [value]="workItemId() ?? ''" [valueLabel]="workItemLabel()" (picked)="pick($event)" />
            @if (errors()['workItemId']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
          </div>
        } @else if (workItemId()) {
          <p class="span-2 muted">العمل المرتبط: <span class="ltr">{{ workItemLabel() }}</span></p>
        }
        <mat-form-field>
          <mat-label>المقدّم</mat-label>
          <mat-select id="ag-presenter" [disabled]="data.outcomeOnly" [value]="presenterId()" (selectionChange)="presenterId.set($event.value)">
            <mat-option [value]="null">— بدون —</mat-option>
            @for (p of data.presenters; track p.id) { <mat-option [value]="p.id">{{ p.name }}</mat-option> }
          </mat-select>
          @if (errors()['presenterId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>المدة (دقائق)</mat-label>
          <input matInput id="ag-duration" class="ltr" dir="ltr" type="number" min="1" [max]="maxMinutes" step="5" [disabled]="data.outcomeOnly"
            [value]="duration()" (input)="duration.set($any($event.target).value)" />
          @if (errors()['durationMinutes']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-checkbox class="span-2" [disabled]="data.outcomeOnly" [checked]="inBacklog()" (change)="inBacklog.set($event.checked)">
          مؤجَّل (يبقى في قائمة البنود المؤجلة)
        </mat-checkbox>
        <mat-form-field class="span-2">
          <mat-label>ملاحظات</mat-label>
          <textarea matInput id="ag-notes" rows="3" [attr.maxlength]="maxText" [disabled]="data.outcomeOnly" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
          @if (errors()['notes']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        @if (editing) {
          <mat-form-field class="span-2">
            <mat-label>النتيجة</mat-label>
            <textarea matInput id="ag-outcome" rows="3" [attr.maxlength]="maxText" placeholder="ما تقرر في هذا البند" [value]="outcome()" (input)="outcome.set($any($event.target).value)"></textarea>
            @if (errors()['outcome']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          </mat-form-field>
        }
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="agenda-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إضافة البند' }}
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
export class AgendaItemDialog {
  protected readonly ref = inject<DialogRef<Meeting>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as AgendaItemDialogData;
  private readonly api = inject(MeetingsApi);

  protected readonly editing = this.data.item;
  protected readonly maxTitle = MAX_AGENDA_TITLE;
  protected readonly maxMinutes = MAX_MEETING_MINUTES;
  protected readonly maxText = MAX_MEETING_TEXT;

  protected readonly title = signal(this.editing?.title ?? '');
  protected readonly notes = signal(this.editing?.notes ?? '');
  protected readonly duration = signal<string>(this.editing?.durationMinutes?.toString() ?? '');
  protected readonly presenterId = signal<string | null>(this.editing?.presenterId ?? null);
  protected readonly workItemId = signal<string | null>(this.editing?.workItemId ?? null);
  protected readonly workItemLabel = signal(this.editing?.workItemRef ? `${this.editing.workItemRef}${this.editing.workItemTitle ? ' — ' + this.editing.workItemTitle : ''}` : '');
  protected readonly inBacklog = signal(this.editing?.inBacklog ?? false);
  protected readonly outcome = signal(this.editing?.outcome ?? '');
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected pick(item: PickedItem | null): void {
    this.workItemId.set(item?.id ?? null);
    this.workItemLabel.set(item?.ref ?? '');
  }

  protected save(): void {
    const meeting = this.data.meeting;
    let body: AgendaItemSave;
    if (this.data.outcomeOnly && this.editing) {
      body = { outcome: this.outcome().trim() || null };
    } else {
      const raw = this.duration().toString().trim();
      const durationMinutes = raw === '' ? null : Number(raw);
      const problems = agendaItemProblems({ title: this.title(), workItemId: this.workItemId(), durationMinutes });
      this.errors.set(problems);
      if (Object.keys(problems).length) return;
      body = {
        title: this.title().trim() || null,
        notes: this.notes().trim() || null,
        durationMinutes,
        presenterId: this.presenterId(),
        workItemId: this.workItemId(),
        inBacklog: this.inBacklog(),
        ...(this.editing ? { outcome: this.outcome().trim() || null } : {}),
      };
    }
    this.formError.set('');
    const request$ = this.editing
      ? this.api.updateAgendaItem(meeting.id, this.editing.id, body, meeting.version)
      : this.api.addAgendaItem(meeting.id, body, meeting.version);
    this.saving.set(true);
    request$.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (e.status === 409 || e.status === 412) {
          this.ref.close();
          return;
        }
        const mapped = Object.fromEntries(Object.entries(e.details ?? {}).filter(([k]) => AGENDA_FIELDS.includes(k)));
        this.errors.set(mapped);
        if (!Object.keys(mapped).length) this.formError.set(e.message);
      },
    });
  }
}
