import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isApiError } from '@core/models/api-error.model';
import { ProjectVersion, assignableVersions } from '@domain/projects/version.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { WorkItem, WorkItemPlanning } from '@domain/work-items/work-item.models';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { parseHours, parsePercent, planningProblems } from './planning-logic';

export interface PlanningDialogData {
  readonly item: WorkItem;
  readonly versions: readonly ProjectVersion[];
  /** Project members (plus the current accountable) the accountable can be chosen from. */
  readonly memberIds: readonly string[];
  /** `tasks.assign`: may change the accountable. */
  readonly canAssign: boolean;
  /** `tasks.edit`: may change version, hours and progress. */
  readonly canEdit: boolean;
  /** System progress mode is `status`: the percent follows the status and is read-only. */
  readonly progressFromStatus: boolean;
}

const PLANNING_KEYS: readonly string[] = ['accountableId', 'versionId', 'estimateHours', 'remainingHours', 'progressPercent'];

/** Edits the planning set of a work item in one `PUT /work-items/{id}/planning`. */
@Component({
  selector: 'app-planning-dialog',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="تخطيط العمل" [subtitle]="data.item.ref + ' — ' + data.item.title">
      <form id="planning-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field>
          <mat-label>المسؤول</mat-label>
          <mat-select id="pl-accountable" [value]="accountableId()" [disabled]="!data.canAssign" (selectionChange)="accountableId.set($event.value)">
            <mat-option [value]="null">— بدون —</mat-option>
            @for (u of members(); track u.id) { <mat-option [value]="u.id">{{ u.name }}</mat-option> }
          </mat-select>
          @if (errors()['accountableId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else if (!data.canAssign) { <mat-hint>يتطلب صلاحية تكليف الأعضاء.</mat-hint> }
          @else { <mat-hint>عضو واحد يُسأل عن العمل، مستقل عن المكلّفين.</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الإصدار</mat-label>
          <mat-select id="pl-version" [value]="versionId()" [disabled]="!data.canEdit" (selectionChange)="versionId.set($event.value)">
            <mat-option [value]="null">— بدون —</mat-option>
            @for (v of versions(); track v.id) {
              <mat-option [value]="v.id">{{ v.name }}@if (v.status !== 'open') { (لا يقبل أعمالًا جديدة) }</mat-option>
            }
          </mat-select>
          @if (errors()['versionId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else if (!versions().length) { <mat-hint>لا توجد إصدارات مفتوحة في المشروع.</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الساعات المقدّرة</mat-label>
          <input matInput id="pl-estimate" class="ltr" dir="ltr" type="number" min="0" step="0.25" inputmode="decimal" [disabled]="!data.canEdit"
            [value]="estimate()" (input)="estimate.set($any($event.target).value)" />
          @if (errors()['estimateHours']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الساعات المتبقية</mat-label>
          <input matInput id="pl-remaining" class="ltr" dir="ltr" type="number" min="0" step="0.25" inputmode="decimal" [disabled]="!data.canEdit"
            [value]="remaining()" (input)="remaining.set($any($event.target).value)" />
          @if (errors()['remainingHours']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>نسبة الإنجاز %</mat-label>
          <input matInput id="pl-progress" class="ltr" dir="ltr" type="number" min="0" max="100" step="5" inputmode="numeric"
            [disabled]="!data.canEdit || data.progressFromStatus" [value]="progress()" (input)="progress.set($any($event.target).value)" />
          @if (errors()['progressPercent']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else if (data.progressFromStatus) { <mat-hint>تُحتسب من حالة العمل (إعدادات النظام).</mat-hint> }
        </mat-form-field>
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="planning-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class PlanningDialog {
  protected readonly ref = inject<DialogRef<WorkItem>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as PlanningDialogData;
  private readonly api = inject(WorkItemsApi);
  private readonly users = inject(UserLookup);

  private readonly item = this.data.item;
  protected readonly accountableId = signal<string | null>(this.item.accountableId);
  protected readonly versionId = signal<string | null>(this.item.versionId);
  protected readonly estimate = signal<string>(this.item.estimateHours?.toString() ?? '');
  protected readonly remaining = signal<string>(this.item.remainingHours?.toString() ?? '');
  protected readonly progress = signal<string>(this.item.progressPercent?.toString() ?? '');
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  /** Active members, plus the current accountable even if they left (their value is kept unless changed). */
  protected readonly members = computed(() =>
    [...new Set([...this.data.memberIds, ...(this.item.accountableId ? [this.item.accountableId] : [])])]
      .map((id) => this.users.get(id))
      .filter((u): u is NonNullable<typeof u> => !!u && (u.active || u.id === this.item.accountableId))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  );
  protected readonly versions = computed(() => assignableVersions(this.data.versions, this.item.versionId));

  protected save(): void {
    const planning: WorkItemPlanning = {
      accountableId: this.accountableId(),
      versionId: this.versionId(),
      estimateHours: parseHours(this.estimate()),
      remainingHours: parseHours(this.remaining()),
      // In status mode the stored value is sent back unchanged (the server owns it).
      progressPercent: this.data.progressFromStatus ? this.item.progressPercent : parsePercent(this.progress()),
    };
    const problems = planningProblems(planning, this.data.progressFromStatus);
    this.errors.set(problems);
    this.formError.set('');
    if (Object.keys(problems).length) return;

    this.saving.set(true);
    this.api.setPlanning(this.item.id, planning, this.item.version).subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (e.status === 409 || e.status === 412) {
          this.ref.close();
          return;
        }
        const mapped = Object.fromEntries(Object.entries(e.details ?? {}).filter(([k]) => PLANNING_KEYS.includes(k)));
        this.errors.set(mapped);
        if (!Object.keys(mapped).length) this.formError.set(e.message);
      },
    });
  }
}
