import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UserLookup } from '@domain/users/user.api';
import { BulkAction, BulkResult } from '@domain/work-items/work-item.api';
import { Priority } from '@domain/work-items/work-item.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { Icon } from '@shared/ui/icon/icon';
import { pluralAr } from '@shared/util/plural-ar';
import { AssigneePicker } from './assignee-picker';
import { newAssigneeDepartments, PRIORITY_OPTIONS, WORK_ITEM_COUNT } from './work-item-utils';

export interface NamedOption {
  readonly id: string;
  readonly name: string;
}

export interface BulkActionData {
  readonly kind: BulkAction['kind'];
  readonly count: number;
  /** Candidate assignees (members of the selected items' projects). */
  readonly users: readonly NamedOption[];
  /** Statuses present in every selected item's workflow. */
  readonly statuses: readonly NamedOption[];
}

const TITLES: Readonly<Record<BulkAction['kind'], string>> = {
  assign: 'تكليف',
  priority: 'تغيير الأولوية',
  transition: 'نقل الحالة',
  dueDate: 'تغيير تاريخ الاستحقاق',
};

let nextId = 0;

/** Collects the parameters of one bulk action. Closes with the `BulkAction` to run. */
@Component({
  selector: 'app-bulk-action-dialog',
  imports: [FormsModule, DialogShell, Icon, AssigneePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="title" [subtitle]="subtitle">
      @switch (data.kind) {
        @case ('assign') {
          <fieldset class="opts">
            <legend>المكلّفون (يستبدلون المكلّفين الحاليين)</legend>
            <app-assignee-picker [userIds]="candidateIds" [value]="users()" (valueChange)="pickUsers($event)" />
          </fieldset>
          @if (confirmClear()) {
            <div class="alert alert--warning clear-warning" role="alert">
              <app-icon class="alert__icon" name="alert" [size]="18" />
              <div class="alert__text">لم تحدد أحدًا. سيُزال كل المكلّفين من الأعمال المحددة. اضغط «إزالة المكلّفين» للمتابعة.</div>
            </div>
          }
        }
        @case ('priority') {
          <div class="field">
            <label [attr.for]="uid + '-bk-priority'">الأولوية</label>
            <select [id]="uid + '-bk-priority'" class="select" [(ngModel)]="priority">
              @for (o of priorities; track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
          </div>
        }
        @case ('transition') {
          <div class="field">
            <label [attr.for]="uid + '-bk-status'">الحالة الجديدة</label>
            <select [id]="uid + '-bk-status'" class="select" [(ngModel)]="statusId">
              <option value="">اختر…</option>
              @for (s of data.statuses; track s.id) {
                <option [value]="s.id">{{ s.name }}</option>
              }
            </select>
            @if (!data.statuses.length) {
              <span class="muted">لا توجد حالة مشتركة بين سير عمل الأعمال المحددة.</span>
            }
          </div>
        }
        @case ('dueDate') {
          <div class="field">
            <label [attr.for]="uid + '-bk-due'">تاريخ الاستحقاق</label>
            <input [id]="uid + '-bk-due'" class="input" type="date" [(ngModel)]="dueDate" />
            <span class="muted">اتركه فارغًا لإزالة التاريخ.</span>
          </div>
        }
      }
      <ng-container dialog-actions>
        <button type="button" class="btn btn--outline" (click)="ref.close()">إلغاء</button>
        <button
          type="button"
          class="btn"
          [class.btn--primary]="!confirmClear()"
          [class.btn--danger]="confirmClear()"
          [disabled]="!valid()"
          (click)="confirm()"
        >
          {{ confirmClear() ? 'إزالة المكلّفين' : 'تطبيق' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .opts { border: 0; margin: 0; padding: 0; min-inline-size: 0; }
    .opts legend { margin-bottom: var(--s-2); font-weight: 600; }
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    .clear-warning { margin-block-start: var(--s-3); }
  `,
})
export class BulkActionDialog {
  protected readonly uid = `bulk${++nextId}`;
  protected readonly data = inject(DIALOG_DATA) as BulkActionData;
  protected readonly ref = inject(DialogRef<BulkAction>);
  protected readonly title = TITLES[this.data.kind];
  protected readonly subtitle = `سيُطبَّق على ${pluralAr(this.data.count, WORK_ITEM_COUNT)}`;
  protected readonly priorities = PRIORITY_OPTIONS;
  protected readonly candidateIds = this.data.users.map((u) => u.id);
  private readonly userLookup = inject(UserLookup);

  protected readonly users = signal<readonly string[]>([]);
  /** Set after the first «تطبيق» with nobody picked, so wiping every assignee needs a second, explicit click. */
  protected readonly confirmClear = signal(false);
  protected priority: Priority = 'medium';
  protected statusId = '';
  protected dueDate = '';

  protected valid(): boolean {
    return this.data.kind !== 'transition' || !!this.statusId;
  }

  protected pickUsers(ids: readonly string[]): void {
    this.confirmClear.set(false);
    this.users.set(ids);
  }

  protected confirm(): void {
    switch (this.data.kind) {
      case 'assign':
        if (!this.users().length && !this.confirmClear()) {
          this.confirmClear.set(true);
          break;
        }
        // Every pick is new to the dialog; the server checks only those new to each item.
        this.ref.close({ kind: 'assign', assigneeIds: this.users(), ...newAssigneeDepartments(this.users(), [], this.userLookup) });
        break;
      case 'priority':
        this.ref.close({ kind: 'priority', priority: this.priority });
        break;
      case 'transition':
        if (this.statusId) this.ref.close({ kind: 'transition', toStatusId: this.statusId });
        break;
      case 'dueDate':
        this.ref.close({ kind: 'dueDate', dueDate: this.dueDate || null });
        break;
    }
  }
}

/** Per-item outcome of a bulk action: successes and rejection reasons (never all-or-nothing silently). */
@Component({
  selector: 'app-bulk-result-dialog',
  imports: [DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="نتيجة الإجراء الجماعي" [subtitle]="'تمّ ' + okCount + ' · تعذّر ' + failed.length">
      <div aria-live="polite">
      @if (failed.length) {
        <h3 class="sub">تعذّرت</h3>
        <ul class="res">
          @for (r of failed; track r.id) {
            <li><span class="ltr">{{ r.ref }}</span> <span class="muted">{{ r.message || 'تعذّر التنفيذ' }}</span></li>
          }
        </ul>
      }
      @if (okCount) {
        <h3 class="sub">تمّت</h3>
        <p>
          @for (r of succeeded; track r.id) {
            <span class="ltr ok">{{ r.ref }}</span>{{ $last ? '' : ' ' }}
          }
        </p>
      }
      </div>
      <ng-container dialog-actions>
        <button type="button" class="btn btn--primary" (click)="ref.close()">إغلاق</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .sub { margin: 0 0 var(--s-2); font-size: var(--fs-md); }
    .res { margin: 0 0 var(--s-4); padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--s-1); }
    .ok { margin-inline-end: var(--s-2); color: var(--c-success); }
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    .res li { overflow-wrap: anywhere; }
  `,
})
export class BulkResultDialog {
  protected readonly results = inject(DIALOG_DATA) as readonly BulkResult[];
  protected readonly ref = inject(DialogRef);
  protected readonly succeeded = this.results.filter((r) => r.ok);
  protected readonly failed = this.results.filter((r) => !r.ok);
  protected readonly okCount = this.succeeded.length;
}
