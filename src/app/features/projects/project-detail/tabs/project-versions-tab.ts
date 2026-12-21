import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { filter, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { ProjectSummary } from '@domain/projects/project.models';
import { VersionsApi } from '@domain/projects/version.api';
import { ProjectVersion, sortVersions, VERSION_STATUS_LABELS, VERSION_STATUSES, VersionSave, VersionStatus } from '@domain/projects/version.models';
import { AppDatePipe } from '@shared/pipes/pipes';
import { Badge, BadgeTone } from '@shared/ui/badge/badge';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DIALOG_WIDTH, DialogRef, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PercentBar } from '@shared/ui/percent-bar/percent-bar';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { dateToIso, isoToDate } from '@shared/util/date-field';

export const VERSION_TONES: Readonly<Record<VersionStatus, BadgeTone>> = { open: 'success', locked: 'warning', closed: 'neutral' };

export interface VersionDialogData {
  readonly projectId: string;
  /** `null` creates a version. */
  readonly version: ProjectVersion | null;
}

const VERSION_FIELDS: readonly string[] = ['name', 'description', 'startDate', 'dueDate', 'status'];

/** Create / edit a version («الإصدار»). Name 1–60, unique in the project; the due date may not precede the start. */
@Component({
  selector: 'app-version-dialog',
  imports: [MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل الإصدار' : 'إصدار جديد'" subtitle="الإصدار المقفل أو المغلق يحتفظ بأعماله ولا يقبل أعمالًا جديدة.">
      <form id="version-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field>
          <mat-label>الاسم</mat-label>
          <input matInput id="v-name" maxlength="60" required [value]="name()" (input)="name.set($any($event.target).value)" />
          @if (errors()['name']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الحالة</mat-label>
          <mat-select id="v-status" [value]="status()" (selectionChange)="status.set($event.value)">
            @for (s of statuses; track s) { <mat-option [value]="s">{{ labels[s] }}</mat-option> }
          </mat-select>
          @if (errors()['status']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>تاريخ البداية</mat-label>
          <input matInput class="ltr" dir="ltr" id="v-start" [matDatepicker]="sp" [value]="start()" (dateChange)="start.set($event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="sp" />
          <mat-datepicker #sp />
          @if (errors()['startDate']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>تاريخ الاستحقاق</mat-label>
          <input matInput class="ltr" dir="ltr" id="v-due" [matDatepicker]="dp" [value]="due()" (dateChange)="due.set($event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="dp" />
          <mat-datepicker #dp />
          @if (errors()['dueDate']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>الوصف</mat-label>
          <textarea matInput id="v-desc" rows="3" [value]="description()" (input)="description.set($any($event.target).value)"></textarea>
        </mat-form-field>
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="version-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الإصدار' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class VersionDialog {
  protected readonly ref = inject<DialogRef<ProjectVersion>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as VersionDialogData;
  private readonly api = inject(VersionsApi);

  protected readonly editing = this.data.version;
  protected readonly statuses = VERSION_STATUSES;
  protected readonly labels = VERSION_STATUS_LABELS;
  protected readonly name = signal(this.editing?.name ?? '');
  protected readonly description = signal(this.editing?.description ?? '');
  protected readonly status = signal<VersionStatus>(this.editing?.status ?? 'open');
  protected readonly start = signal<Date | null>(isoToDate(this.editing?.startDate));
  protected readonly due = signal<Date | null>(isoToDate(this.editing?.dueDate));
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected save(): void {
    const name = this.name().trim();
    const startDate = dateToIso(this.start());
    const dueDate = dateToIso(this.due());
    const errors: Record<string, string> = {};
    if (!name) errors['name'] = 'الاسم مطلوب';
    else if (name.length > 60) errors['name'] = 'الاسم حتى 60 حرفًا';
    if (startDate && dueDate && dueDate < startDate) errors['dueDate'] = 'تاريخ الاستحقاق يجب ألا يسبق تاريخ البداية';
    this.errors.set(errors);
    this.formError.set('');
    if (Object.keys(errors).length) return;

    const body: VersionSave = { name, description: this.description().trim(), startDate, dueDate, status: this.status() };
    const request$ = this.editing ? this.api.update(this.editing.id, body, this.editing.version) : this.api.create(this.data.projectId, body);
    this.saving.set(true);
    request$.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (this.editing && (e.status === 409 || e.status === 412) && !e.details?.['name']) {
          this.ref.close();
          return;
        }
        const details = e.details ?? {};
        const mapped = Object.fromEntries(Object.entries(details).filter(([k]) => VERSION_FIELDS.includes(k)));
        this.errors.set(mapped);
        if (!Object.keys(mapped).length) this.formError.set(e.message);
      },
    });
  }
}

/** «الإصدارات» tab: each version with its progress; create / edit / delete with `versions.manage`. */
@Component({
  selector: 'app-project-versions-tab',
  imports: [MatButtonModule, MatTooltip, RouterLink, Badge, EmptyState, ErrorState, Icon, PercentBar, Skeleton, AppDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <p class="muted">الإصدارات تجمع أعمال المشروع حسب موعد التسليم. يُحتسب التقدّم من الأعمال المنجزة.</p>
      <span class="spacer"></span>
      @if (canManage()) {
        <button type="button" mat-flat-button (click)="open(null)"><app-icon name="plus" [size]="16" /> إصدار جديد</button>
      }
    </div>

    @if (versions.error()) {
      <app-error-state title="تعذّر تحميل الإصدارات" (retry)="versions.reload()" />
    } @else if (versions.isLoading() && !versions.hasValue()) {
      <app-skeleton variant="lines" [count]="3" />
    } @else if (!list().length) {
      <app-empty-state icon="milestone" title="لا توجد إصدارات" text="أنشئ إصدارًا لتجميع الأعمال حسب موعد التسليم." />
    } @else {
      <ul class="versions">
        @for (v of list(); track v.id) {
          <li [class.closed]="v.status === 'closed'">
            <div class="top">
              <strong class="name" dir="auto">{{ v.name }}</strong>
              <app-badge [tone]="tones[v.status]" [dot]="true">{{ labels[v.status] }}</app-badge>
              <span class="spacer"></span>
              <a mat-button [routerLink]="['/work-items']" [queryParams]="{ projectId: projectId(), versionId: v.id }">
                <app-icon name="list" [size]="14" /> {{ v.workItemCount }} عمل
              </a>
              @if (canManage()) {
                <button type="button" mat-icon-button (click)="open(v)" [attr.aria-label]="'تعديل ' + v.name" matTooltip="تعديل"><app-icon name="edit" [size]="15" /></button>
                <button type="button" mat-icon-button (click)="remove(v)" [attr.aria-label]="'حذف ' + v.name"
                  [matTooltip]="v.workItemCount ? 'لا يمكن حذف إصدار عليه أعمال' : 'حذف'" [disabled]="v.workItemCount > 0">
                  <app-icon name="trash" [size]="15" />
                </button>
              }
            </div>
            @if (v.description) { <p class="desc" dir="auto">{{ v.description }}</p> }
            <div class="meta">
              <span class="muted dates">
                <app-icon name="calendar" [size]="13" />
                {{ v.startDate ? (v.startDate | appDate) : '—' }} ← {{ v.dueDate ? (v.dueDate | appDate) : '—' }}
              </span>
              <span class="muted">{{ v.doneCount }} من {{ v.workItemCount }} منجز</span>
            </div>
            <app-percent-bar [percent]="v.percent" [label]="'تقدّم ' + v.name" emptyText="لا توجد أعمال مرتبطة" />
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-4); }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); }
    .bar p { margin: 0; }
    .versions { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-3); }
    .versions li { display: grid; gap: var(--s-2); padding: var(--s-3) var(--s-4); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface); }
    .versions li.closed { opacity: .75; }
    .top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); }
    .name { font-size: var(--fs-md, 1rem); }
    .desc { margin: 0; white-space: pre-wrap; color: var(--c-text-2); }
    .meta { display: flex; flex-wrap: wrap; gap: var(--s-4); font-size: var(--fs-sm); }
    .dates { display: inline-flex; align-items: center; gap: 4px; }
  `,
})
export class ProjectVersionsTab {
  private readonly api = inject(VersionsApi);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  readonly project = input.required<ProjectSummary>();
  /** Versions changed (the page refreshes counts). */
  readonly changed = output<void>();

  protected readonly tones = VERSION_TONES;
  protected readonly labels = VERSION_STATUS_LABELS;
  protected readonly projectId = computed(() => this.project().id);
  protected readonly canManage = computed(() => !this.project().archived && this.auth.can('versions.manage', this.project().id));

  protected readonly versions = rxResource({
    params: () => this.projectId(),
    stream: ({ params }) => this.api.forProject(params),
    defaultValue: [] as readonly ProjectVersion[],
  });
  protected readonly list = computed(() => sortVersions(this.versions.value()));

  protected open(version: ProjectVersion | null): void {
    this.dialog
      .open<VersionDialog, VersionDialogData, ProjectVersion>(VersionDialog, { data: { projectId: this.projectId(), version }, width: DIALOG_WIDTH.md })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success(version ? 'تم حفظ الإصدار' : 'تم إنشاء الإصدار');
        this.versions.reload();
        this.changed.emit();
      });
  }

  protected remove(v: ProjectVersion): void {
    this.confirm
      .confirm({ title: 'حذف الإصدار', message: `سيُحذف الإصدار «${v.name}». لا يمكن حذف إصدار مرتبط بأعمال.`, confirmText: 'حذف', danger: true })
      .pipe(filter(Boolean), switchMap(() => this.api.remove(v.id, v.version)))
      .subscribe({
        next: () => {
          this.toast.success('تم حذف الإصدار');
          this.versions.reload();
          this.changed.emit();
        },
        error: () => this.versions.reload(),
      });
  }
}
