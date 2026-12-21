import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { Watcher, WorkItem } from '@domain/work-items/work-item.models';
import { RelativeTimePipe } from '@shared/pipes/pipes';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';

export interface WatchersDialogData {
  readonly item: WorkItem;
  /** `tasks.edit`: may replace the watcher list. */
  readonly canEdit: boolean;
  /** People who can be added: the project members. */
  readonly memberIds: readonly string[];
}

/** Who follows the work item (they are notified of status changes and new comments). Closes with `true` after a change. */
@Component({
  selector: 'app-watchers-dialog',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule, DialogShell, ErrorState, Icon, Skeleton, RelativeTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="المتابعون" subtitle="يصل المتابعين إشعار عند تغيّر الحالة وعند إضافة تعليق.">
      @if (watchers.error()) {
        <app-error-state title="تعذّر تحميل المتابعين" (retry)="watchers.reload()" />
      } @else if (watchers.isLoading() && !watchers.hasValue()) {
        <app-skeleton variant="lines" [count]="3" />
      } @else if (editing()) {
        <mat-form-field class="full">
          <mat-label>المتابعون</mat-label>
          <mat-select id="watchers-pick" multiple [value]="draft()" (selectionChange)="draft.set($event.value)" [disabled]="saving()">
            @for (u of candidates(); track u.id) { <mat-option [value]="u.id">{{ u.name }}</mat-option> }
          </mat-select>
          <mat-hint>أعضاء المشروع النشطون.</mat-hint>
        </mat-form-field>
        @if (error(); as e) { <p class="error-text" role="alert">{{ e }}</p> }
      } @else {
        <ul class="list">
          @for (w of watchers.value(); track w.userId) {
            <li><app-icon name="eye" [size]="14" /><span>{{ w.name }}</span><small class="muted">منذ {{ w.since | relativeTime }}</small></li>
          } @empty {
            <li class="muted">لا يتابع أحد هذا العمل.</li>
          }
        </ul>
      }
      <ng-container dialog-actions>
        @if (editing()) {
          <button type="button" mat-stroked-button [disabled]="saving()" (click)="editing.set(false)">إلغاء</button>
          <button type="button" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()" (click)="save()">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}</button>
        } @else {
          @if (data.canEdit && watchers.hasValue()) {
            <button type="button" mat-stroked-button (click)="startEdit()"><app-icon name="edit" [size]="14" /> تعديل المتابعين</button>
          }
          <button type="button" mat-flat-button (click)="ref.close(changed)">إغلاق</button>
        }
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .full { inline-size: 100%; }
    .list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
    .list li { display: flex; align-items: center; gap: var(--s-2); }
    .list small { margin-inline-start: auto; font-size: var(--fs-xs); }
  `,
})
export class WatchersDialog {
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as WatchersDialogData;
  private readonly api = inject(WorkItemsApi);
  private readonly users = inject(UserLookup);
  private readonly toast = inject(ToastService);

  protected readonly watchers = rxResource({
    params: () => this.data.item.id,
    stream: ({ params }) => this.api.watchers(params),
    defaultValue: [] as readonly Watcher[],
  });
  protected readonly editing = signal(false);
  protected readonly draft = signal<readonly string[]>([]);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected changed = false;

  /** Active project members, plus current watchers (a watcher who left the project is kept unless removed). */
  protected readonly candidates = computed(() => {
    const current = this.watchers.value().map((w) => w.userId);
    return [...new Set([...this.data.memberIds, ...current])]
      .map((id) => this.users.get(id) ?? (current.includes(id) ? { id, name: this.watchers.value().find((w) => w.userId === id)?.name ?? id, active: false } : undefined))
      .filter((u): u is NonNullable<typeof u> => !!u && (u.active || current.includes(u.id)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  });

  protected startEdit(): void {
    this.draft.set(this.watchers.value().map((w) => w.userId));
    this.error.set('');
    this.editing.set(true);
  }

  protected save(): void {
    this.saving.set(true);
    this.error.set('');
    this.api.setWatchers(this.data.item.id, this.draft()).subscribe({
      next: (list) => {
        this.saving.set(false);
        this.editing.set(false);
        this.changed = true;
        this.watchers.set(list ?? []);
        this.toast.success('تم حفظ المتابعين');
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (isApiError(e)) this.error.set(Object.values(e.details ?? {})[0] ?? e.message);
      },
    });
  }
}
