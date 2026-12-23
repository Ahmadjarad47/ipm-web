import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { filter, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { ProjectLookup } from '@domain/projects/project.api';
import { TimeEntriesApi } from '@domain/time/time.api';
import { canChangeEntry, sortEntries, sumHours, TimeEntry } from '@domain/time/time.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItem } from '@domain/work-items/work-item.models';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { formatHours } from './planning-logic';
import { TimeEntryDialog, TimeEntryDialogData } from './time-entry-dialog';

/** «الوقت» tab of a work item: the entries the caller may see, their total, and logging / editing / deleting (R1–R3). */
@Component({
  selector: 'app-work-item-time',
  imports: [MatButtonModule, MatTooltip, EmptyState, ErrorState, Icon, Skeleton, AppDatePipe, UserNamePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <div class="total" role="status">
        <app-icon name="clock" />
        <span>مجموع الوقت المسجّل هنا:</span>
        <strong class="num">{{ hours(entries.isLoading() || entries.error() ? null : total()) }}</strong>
        @if (!canViewAll()) { <small class="muted">(سجلاتك فقط)</small> }
      </div>
      <span class="spacer"></span>
      @if (canLog()) {
        <button type="button" mat-flat-button (click)="open(null)"><app-icon name="plus" /> تسجيل وقت</button>
      }
    </div>

    @if (entries.error()) {
      <app-error-state title="تعذّر تحميل الوقت المسجّل" [error]="entries.error()" (retry)="entries.reload()" />
    } @else if (entries.isLoading() && !entries.hasValue()) {
      <app-skeleton variant="lines" [count]="3" />
    } @else if (!list().length) {
      <app-empty-state icon="clock" title="لم يُسجَّل وقت بعد" [text]="canLog() ? 'سجّل الساعات التي صرفتها على هذا العمل.' : ''" />
    } @else {
      <ul class="entries">
        @for (e of list(); track e.id) {
          <li>
            <div class="main">
              <div class="line">
                <strong class="num hours">{{ hours(e.hours) }}</strong>
                <span>{{ e.userName || (e.userId | userName) }}</span>
                <span class="muted">· {{ e.spentOn | appDate }}</span>
                @if (e.activityName) { <span class="chip">{{ e.activityName }}</span> }
              </div>
              @if (e.comment) { <p class="comment" dir="auto">{{ e.comment }}</p> }
              @if (e.loggedBy && e.loggedBy !== e.userId) { <small class="muted">سجّله {{ e.loggedBy | userName }}</small> }
            </div>
            @if (canChange(e)) {
              <span class="actions">
                <button type="button" mat-icon-button (click)="open(e)" aria-label="تعديل الوقت المسجّل" matTooltip="تعديل"><app-icon name="edit" /></button>
                <button type="button" mat-icon-button (click)="remove(e)" aria-label="حذف الوقت المسجّل" matTooltip="حذف"><app-icon name="trash" /></button>
              </span>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-4); }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); }
    .total { display: inline-flex; align-items: center; gap: var(--s-2); }
    .entries { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
    .entries li { display: flex; align-items: flex-start; gap: var(--s-3); padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface); }
    .main { flex: 1; min-inline-size: 0; display: grid; gap: 4px; }
    .line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); }
    .hours { color: var(--c-primary-fg); }
    .chip { padding: 1px var(--s-2); border-radius: var(--r-pill); background: var(--c-surface-2); border: 1px solid var(--c-border); font-size: var(--fs-xs); }
    .comment { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--c-text-2); }
    .actions { display: inline-flex; flex-shrink: 0; }
    small { font-size: var(--fs-xs); }
  `,
})
export class WorkItemTime {
  private readonly api = inject(TimeEntriesApi);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly projects = inject(ProjectLookup);
  private readonly users = inject(UserLookup);

  readonly item = input.required<WorkItem>();
  /** Time was logged, changed or deleted (the page reloads the item for its spent hours). */
  readonly changed = output<void>();

  protected readonly hours = formatHours;
  private readonly appDate = new AppDatePipe();
  private readonly projectId = computed(() => this.item().projectId);
  private readonly me = computed(() => this.auth.user()?.id ?? null);
  private readonly canManage = computed(() => this.auth.can('time.manage', this.projectId()));
  private readonly canLogOwn = computed(() => this.auth.can('time.log', this.projectId()));
  protected readonly canLog = computed(() => !this.item().archived && (this.canLogOwn() || this.canManage()));
  protected readonly canViewAll = computed(() => this.auth.can('time.view', this.projectId()) || this.canManage());

  protected readonly entries = rxResource({
    params: () => this.item().id,
    stream: ({ params }) => this.api.forWorkItem(params),
    defaultValue: [] as readonly TimeEntry[],
  });
  protected readonly list = computed(() => sortEntries(this.entries.value()));
  protected readonly total = computed(() => sumHours(this.entries.value()));

  protected canChange(e: TimeEntry): boolean {
    return !this.item().archived && canChangeEntry(e, this.me(), this.canLogOwn(), this.canManage());
  }

  protected open(entry: TimeEntry | null): void {
    const item = this.item();
    const me = this.me();
    if (!me) return;
    const memberIds = (this.projects.get(item.projectId)?.members ?? []).map((m) => m.userId).filter((id) => this.users.get(id)?.active);
    this.dialog
      .open<TimeEntryDialog, TimeEntryDialogData, TimeEntry>(TimeEntryDialog, {
        data: { workItemId: item.id, subtitle: `${item.ref} — ${item.title}`, entry, canManage: this.canManage(), memberIds, me },
        width: DIALOG_WIDTH.md,
      })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success(entry ? 'تم حفظ الوقت المسجّل' : 'تم تسجيل الوقت');
        this.entries.reload();
        if (saved) this.changed.emit();
      });
  }

  protected remove(e: TimeEntry): void {
    this.confirm
      .confirm({
        title: 'حذف الوقت المسجّل',
        message: `سيُحذف تسجيل ${this.hours(e.hours)} بتاريخ ${this.appDate.transform(e.spentOn)} نهائيًا (يبقى أثره في سجل التدقيق). هل تريد المتابعة؟`,
        confirmText: 'حذف',
        danger: true,
      })
      .pipe(filter(Boolean), switchMap(() => this.api.remove(e.id, e.version)))
      .subscribe({
        next: () => {
          this.toast.success('تم حذف الوقت المسجّل');
          this.entries.reload();
          this.changed.emit();
        },
        error: () => this.entries.reload(),
      });
  }
}
