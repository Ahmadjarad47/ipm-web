import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButton, MatButtonModule } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { TimeActivitiesApi, TimeActivityStore } from '@domain/time/time.api';
import { TimeActivity, TimeActivitySave } from '@domain/time/time.models';
import { Badge } from '@shared/ui/badge/badge';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DIALOG_WIDTH, DialogRef, DialogService } from '@shared/ui/dialog/dialog.service';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { ActiveToggle } from '../shared/active-toggle';
import { AdminNotice } from '../shared/admin-notice';

export interface TimeActivityDialogData {
  readonly activity: TimeActivity | null;
  readonly nextOrder: number;
}

/** Create / rename a kind of activity. Activities are deactivated, never deleted; one at most is the default. */
@Component({
  selector: 'app-time-activity-dialog',
  imports: [MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل نوع النشاط' : 'نوع نشاط جديد'" subtitle="يُختار نوع النشاط عند تسجيل الوقت على الأعمال.">
      <form id="activity-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field class="span-2">
          <mat-label>الاسم</mat-label>
          <input matInput id="ta-name" maxlength="100" required [value]="name()" (input)="name.set($any($event.target).value)" />
          @if (errors()['name']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الترتيب</mat-label>
          <input matInput id="ta-order" class="ltr" dir="ltr" type="number" min="0" [value]="sortOrder()" (input)="sortOrder.set(+$any($event.target).value)" />
          @if (errors()['sortOrder']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <div class="checks">
          <mat-checkbox [checked]="active()" (change)="active.set($event.checked)">نشط</mat-checkbox>
          <mat-checkbox [checked]="isDefault()" (change)="isDefault.set($event.checked)">النوع الافتراضي</mat-checkbox>
        </div>
        @if (isDefault() && !active()) { <p class="error-text span-2">النوع الافتراضي يجب أن يكون نشطًا.</p> }
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="activity-form" mat-flat-button [disabled]="saving() || (isDefault() && !active())" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); align-items: center; }
    .form-grid .span-2 { grid-column: 1 / -1; }
    .checks { display: flex; flex-direction: column; gap: var(--s-1); }
  `,
})
export class TimeActivityDialog {
  protected readonly ref = inject<DialogRef<TimeActivity>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as TimeActivityDialogData;
  private readonly api = inject(TimeActivitiesApi);

  protected readonly editing = this.data.activity;
  protected readonly name = signal(this.editing?.name ?? '');
  protected readonly sortOrder = signal(this.editing?.sortOrder ?? this.data.nextOrder);
  protected readonly active = signal(this.editing?.active ?? true);
  protected readonly isDefault = signal(this.editing?.isDefault ?? false);
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected save(): void {
    const name = this.name().trim();
    if (!name) {
      this.errors.set({ name: 'الاسم مطلوب' });
      return;
    }
    const body: TimeActivitySave = { name, sortOrder: Number.isFinite(this.sortOrder()) ? this.sortOrder() : 0, active: this.active(), isDefault: this.isDefault() };
    const request$ = this.editing ? this.api.update(this.editing.id, body, this.editing.version) : this.api.create(body);
    this.saving.set(true);
    this.errors.set({});
    this.formError.set('');
    request$.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (this.editing && (e.status === 409 || e.status === 412) && !e.details?.['name']) return this.ref.close();
        // 409 on create: the name is taken (R5).
        if (e.status === 409 && !e.details) {
          this.errors.set({ name: e.message });
          return;
        }
        this.errors.set(e.details ?? {});
        if (!e.details?.['name'] && !e.details?.['sortOrder']) this.formError.set(e.message);
      },
    });
  }
}

/** «أنواع النشاط» (`settings.manage`): the kinds of activity time is logged against. Nothing is deleted: deactivate instead. */
@Component({
  selector: 'app-time-activities-page',
  imports: [MatButton, MatCard, MatCardContent, PageHeader, Icon, Badge, Skeleton, ErrorState, ActiveToggle, AdminNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../shared/admin-table.scss',
  template: `
    <app-page-header title="أنواع النشاط" subtitle="يختار الموظف نوع النشاط عند تسجيل الوقت على عمل (تطوير، اختبار، دعم…)." />

    <div class="stack">
      <app-admin-notice>لا يُحذف نوع نشاط مستخدم؛ عطّله ليختفي من الاختيار مع بقاء السجلات القديمة. النوع الافتراضي واحد فقط ويُختار تلقائيًا عند تسجيل وقت جديد.</app-admin-notice>

      @if (store.error() && !items().length) {
        <mat-card appearance="outlined"><app-error-state title="تعذّر تحميل أنواع النشاط" (retry)="store.reload()" /></mat-card>
      } @else if (store.loading() && !items().length) {
        <app-skeleton variant="table" [count]="4" />
      } @else {
        <mat-card appearance="outlined" aria-labelledby="ta-title">
          <mat-card-content class="row">
            <h2 class="section-title" id="ta-title">أنواع النشاط</h2>
            <span class="spacer"></span>
            <button type="button" mat-flat-button (click)="open(null)"><app-icon name="plus" [size]="14" /> نوع جديد</button>
          </mat-card-content>
          <div class="scroll">
            <table class="atable">
              <caption class="sr-only">أنواع النشاط</caption>
              <thead>
                <tr>
                  <th scope="col">النوع</th>
                  <th scope="col" class="num">الترتيب</th>
                  <th scope="col" class="num">نشط</th>
                  <th scope="col"><span class="sr-only">إجراءات</span></th>
                </tr>
              </thead>
              <tbody>
                @for (a of items(); track a.id) {
                  <tr [class.muted]="!a.active">
                    <td>
                      {{ a.name }}
                      @if (a.isDefault) { <app-badge tone="gold">افتراضي</app-badge> }
                    </td>
                    <td class="num">{{ a.sortOrder }}</td>
                    <td class="num">
                      <app-active-toggle [checked]="a.active" [disabled]="a.isDefault && a.active" [label]="'تفعيل ' + a.name" (toggled)="setActive(a, $event)" />
                    </td>
                    <td class="actions"><button type="button" mat-button (click)="open(a)" [attr.aria-label]="'تعديل ' + a.name"><app-icon name="edit" [size]="15" /> تعديل</button></td>
                  </tr>
                } @empty {
                  <tr><td colspan="4" class="muted">لا توجد أنواع نشاط بعد.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </mat-card>
      }
    </div>
  `,
})
export class TimeActivitiesPage {
  protected readonly store = inject(TimeActivityStore);
  private readonly api = inject(TimeActivitiesApi);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected readonly items = computed(() => [...this.store.items()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ar')));

  constructor() {
    // Admins see the latest list, not the copy cached at sign-in.
    this.store.reload();
  }

  protected open(activity: TimeActivity | null): void {
    const nextOrder = this.store.items().reduce((max, a) => Math.max(max, a.sortOrder), 0) + 1;
    this.dialog
      .open<TimeActivityDialog, TimeActivityDialogData, TimeActivity>(TimeActivityDialog, { data: { activity, nextOrder }, width: DIALOG_WIDTH.sm })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success(activity ? 'تم حفظ نوع النشاط' : 'تم إنشاء نوع النشاط');
        this.store.reload();
      });
  }

  protected setActive(a: TimeActivity, active: boolean): void {
    const body: TimeActivitySave = { name: a.name, sortOrder: a.sortOrder, active, isDefault: a.isDefault };
    this.store.afterWrite(this.api.update(a.id, body, a.version)).subscribe({
      next: () => this.toast.success(active ? 'تم تفعيل نوع النشاط' : 'تم تعطيل نوع النشاط'),
      error: () => this.store.reload(),
    });
  }
}
