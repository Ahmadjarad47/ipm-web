import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { rxResource } from '@core/state/safe-resource';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { DelegationsApi } from '@domain/approvals/approval.api';
import { Delegation } from '@domain/approvals/approval.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { UserLookup } from '@domain/users/user.api';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { HelpTip } from '@shared/ui/help-tip/help-tip';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { addDays, orgToday } from '@shared/util/org-date';
import { HELP } from '@shared/help/help-texts';
import { isInForce, MAX_DELEGATION_DAYS, toDelegationCreate, validateDelegation } from './approval-logic';

const DELEGATE_NEEDS_DECIDE = 'المفوَّض إليه يجب أن يملك صلاحية «اتخاذ قرارات الموافقة» ليتمكن من القرار؛ وإلا يُسجَّل التفويض دون أثر.';

/** FR-APR-11: my delegations (admins see everyone's). */
@Component({
  selector: 'app-delegations-page',
  imports: [ReactiveFormsModule, RouterLink, MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatTableModule, PageHeader, Badge, EmptyState, ErrorState, Skeleton, HelpTip, UserNamePipe, AppDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './delegations-page.scss',
  template: `
    <app-page-header title="تفويضاتي" subtitle="فوّض قرارات الموافقة لزميل خلال فترة غيابك">
      <a mat-stroked-button routerLink="/approvals">العودة إلى مركز الموافقات</a>
    </app-page-header>

    <div class="layout">
      <section class="card card-body" aria-labelledby="dg-new">
        <h2 class="section-title" id="dg-new">
          تفويض جديد
          <span class="tips">
            <app-help-tip [text]="help.delegation" />
            <app-help-tip [text]="delegateNeedsDecide" label="شرط المفوَّض إليه" />
          </span>
        </h2>
        <form class="stack" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          @if (isAdmin()) {
            <mat-form-field>
              <mat-label>المفوِّض (بصفتك مدير الموافقات)</mat-label>
              <mat-select id="dg-from" formControlName="fromUserId">
                @for (u of activeUsers(); track u.id) {
                  <mat-option [value]="u.id">{{ u.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }
          <mat-form-field>
            <mat-label>المفوَّض إليه</mat-label>
            <mat-select id="dg-to" formControlName="toUserId" required [errorStateMatcher]="matcher('toUserId')">
              <mat-option value="">— اختر مستخدمًا —</mat-option>
              @for (u of candidates(); track u.id) {
                <mat-option [value]="u.id">{{ u.name }}</mat-option>
              }
            </mat-select>
            <mat-error role="alert">{{ fieldError('toUserId') }}</mat-error>
          </mat-form-field>
          <div class="form-grid">
            <mat-form-field>
              <mat-label>من</mat-label>
              <input matInput id="dg-start" class="ltr" required [matDatepicker]="startPicker" [value]="fromDate()" [min]="minFrom()"
                [errorStateMatcher]="matcher('from')" (dateChange)="setDate('from', $event.value)" />
              <mat-datepicker-toggle matIconSuffix [for]="startPicker" />
              <mat-datepicker #startPicker />
              <mat-error role="alert">{{ fieldError('from') }}</mat-error>
            </mat-form-field>
            <mat-form-field>
              <mat-label>إلى</mat-label>
              <input matInput id="dg-end" class="ltr" required [matDatepicker]="endPicker" [value]="toDate()" [min]="minToDate()" [max]="maxToDate()"
                [errorStateMatcher]="matcher('to')" (dateChange)="setDate('to', $event.value)" />
              <mat-datepicker-toggle matIconSuffix [for]="endPicker" />
              <mat-datepicker #endPicker />
              <mat-hint>بحد أقصى {{ maxDays }} يومًا من تاريخ البداية.</mat-hint>
              <mat-error role="alert">{{ fieldError('to') }}</mat-error>
            </mat-form-field>
          </div>
          <mat-form-field>
            <mat-label>السبب</mat-label>
            <textarea matInput id="dg-reason" rows="2" required formControlName="reason" [errorStateMatcher]="matcher('reason')"></textarea>
            <mat-error role="alert">{{ fieldError('reason') }}</mat-error>
          </mat-form-field>
          @if (serverMessage(); as m) {
            <p class="error-text" role="alert">{{ m }}</p>
          }
          <div>
            <button type="submit" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'جارٍ الحفظ…' : 'إنشاء التفويض' }}</button>
          </div>
        </form>
      </section>

      <section class="card" aria-labelledby="dg-list">
        <h2 class="section-title pad" id="dg-list">{{ isAdmin() ? 'كل التفويضات' : 'تفويضاتي والمفوَّضة إليّ' }}</h2>
        @if (list.isLoading() && !list.hasValue()) {
          <app-skeleton variant="table" [count]="4" />
        } @else if (list.error()) {
          <app-error-state title="تعذّر تحميل التفويضات" (retry)="list.reload()" />
        } @else if (!list.value().length) {
          <app-empty-state icon="approval" title="لا توجد تفويضات" text="أنشئ تفويضًا من النموذج لتمرير قراراتك خلال غيابك." />
        } @else {
          <div class="scroll">
            <table mat-table class="dtable" [dataSource]="list.value()">
              <caption class="sr-only">التفويضات</caption>
              <ng-container matColumnDef="from">
                <th mat-header-cell *matHeaderCellDef scope="col">المفوِّض</th>
                <td mat-cell *matCellDef="let d" data-label="المفوِّض">{{ d.fromUserId | userName }}</td>
              </ng-container>
              <ng-container matColumnDef="to">
                <th mat-header-cell *matHeaderCellDef scope="col">المفوَّض إليه</th>
                <td mat-cell *matCellDef="let d" data-label="المفوَّض إليه">{{ d.toUserId | userName }}</td>
              </ng-container>
              <ng-container matColumnDef="period">
                <th mat-header-cell *matHeaderCellDef scope="col">الفترة</th>
                <td mat-cell *matCellDef="let d" data-label="الفترة" class="period">{{ d.from | appDate }} ← {{ d.to | appDate }}</td>
              </ng-container>
              <ng-container matColumnDef="reason">
                <th mat-header-cell *matHeaderCellDef scope="col">السبب</th>
                <td mat-cell *matCellDef="let d" data-label="السبب">{{ d.reason }}</td>
              </ng-container>
              <ng-container matColumnDef="status">
                <th mat-header-cell *matHeaderCellDef scope="col">الحالة</th>
                <td mat-cell *matCellDef="let d" data-label="الحالة">
                  @if (!d.active) {
                    <app-badge tone="neutral">ملغى</app-badge>
                  } @else if (inForce(d)) {
                    <app-badge tone="success">سارٍ</app-badge>
                  } @else if (d.from > today()) {
                    <app-badge tone="info">مجدول</app-badge>
                  } @else {
                    <app-badge tone="neutral">منتهٍ</app-badge>
                  }
                </td>
              </ng-container>
              <ng-container matColumnDef="actions">
                <th mat-header-cell *matHeaderCellDef scope="col"><span class="sr-only">إجراءات</span></th>
                <td mat-cell *matCellDef="let d" class="actions">
                  @if (d.active && canRevoke(d)) {
                    <button
                      type="button"
                      mat-button
                      [attr.aria-label]="'إلغاء التفويض إلى ' + users.nameOf(d.toUserId)"
                      [disabled]="revoking() === d.id"
                      [attr.aria-busy]="revoking() === d.id"
                      (click)="revoke(d)"
                    >
                      إلغاء التفويض
                    </button>
                  }
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns"></tr>
              <tr mat-row *matRowDef="let d; columns: columns"></tr>
            </table>
          </div>
        }
      </section>
    </div>
  `,
})
export class DelegationsPage {
  private readonly api = inject(DelegationsApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  protected readonly users = inject(UserLookup);
  private readonly settings = inject(SettingsStore);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly help = HELP;
  protected readonly delegateNeedsDecide = DELEGATE_NEEDS_DECIDE;
  protected readonly maxDays = MAX_DELEGATION_DAYS;
  /** Today in the organisation time zone (not the browser's, and never UTC); follows the settings once they load. */
  protected readonly today = computed(() => orgToday(this.settings.value().timeZone));
  protected readonly isAdmin = computed(() => this.auth.can('approvals.configure'));
  private readonly meId = computed(() => this.auth.user()?.id ?? '');

  protected readonly form = this.fb.group({
    // An approvals admin defaults to delegating their own decisions; picking someone else is explicit.
    fromUserId: this.fb.control(this.auth.user()?.id ?? ''),
    toUserId: this.fb.control(''),
    from: this.fb.control(this.today()),
    to: this.fb.control(''),
    reason: this.fb.control(''),
  });

  constructor() {
    // The settings (time zone) may arrive after the form was built: follow them until the user picks a start date.
    effect(() => {
      const today = this.today();
      untracked(() => {
        const from = this.form.controls.from;
        if (from.pristine && from.value !== today) from.setValue(today);
      });
    });
  }

  protected readonly saving = signal(false);
  protected readonly revoking = signal<string | null>(null);
  protected readonly submitted = signal(false);
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});
  protected readonly serverMessage = signal('');
  private readonly clientErrors = signal<Readonly<Record<string, string>>>({});

  protected readonly activeUsers = computed(() => this.users.items().filter((u) => u.active));
  private readonly pickedFrom = toSignal(this.form.controls.fromUserId.valueChanges, { initialValue: this.form.controls.fromUserId.value });
  private readonly pickedStart = toSignal(this.form.controls.from.valueChanges, { initialValue: this.form.controls.from.value });
  protected readonly columns = ['from', 'to', 'period', 'reason', 'status', 'actions'];
  protected readonly minTo = computed(() => this.pickedStart() || this.today());
  protected readonly maxTo = computed(() => addDays(this.minTo(), MAX_DELEGATION_DAYS - 1));
  private readonly pickedEnd = toSignal(this.form.controls.to.valueChanges, { initialValue: this.form.controls.to.value });
  // Stable Date instances (the controls keep ISO strings; the picker works with Dates).
  protected readonly fromDate = computed(() => isoToDate(this.pickedStart()));
  protected readonly toDate = computed(() => isoToDate(this.pickedEnd()));
  protected readonly minFrom = computed(() => isoToDate(this.today()));
  protected readonly minToDate = computed(() => isoToDate(this.minTo()));
  protected readonly maxToDate = computed(() => isoToDate(this.maxTo()));
  private readonly effectiveFrom = computed(() => (this.isAdmin() && this.pickedFrom()) || this.meId());
  protected readonly candidates = computed(() => this.activeUsers().filter((u) => u.id !== this.effectiveFrom() && u.id !== this.meId()));

  protected readonly list = rxResource<readonly Delegation[], true>({
    params: () => true,
    stream: () => this.api.list(),
    defaultValue: [],
  });

  protected fieldError(name: string): string {
    return this.serverErrors()[name] || this.clientErrors()[name] || '';
  }

  protected matcher(name: string): { isErrorState: () => boolean } {
    return { isErrorState: () => !!this.fieldError(name) };
  }

  protected setDate(name: 'from' | 'to', date: Date | null): void {
    const control = this.form.controls[name];
    control.setValue(dateToIso(date) ?? '');
    control.markAsDirty();
  }

  protected inForce(d: Delegation): boolean {
    return isInForce(d, this.today());
  }

  protected canRevoke(d: Delegation): boolean {
    return d.fromUserId === this.meId() || this.isAdmin();
  }

  protected submit(): void {
    this.serverErrors.set({});
    this.serverMessage.set('');
    const v = this.form.getRawValue();
    const fromUserId = (this.isAdmin() && v.fromUserId) || this.meId();
    const input = { fromUserId, toUserId: v.toUserId, from: v.from, to: v.to, reason: v.reason };
    const errors = validateDelegation(input);
    this.clientErrors.set(errors);
    if (Object.keys(errors).length) return;
    this.saving.set(true);
    this.api.create(toDelegationCreate(input, fromUserId !== this.meId())).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success('تم إنشاء التفويض');
        this.form.patchValue({ toUserId: '', to: '', reason: '' });
        this.clientErrors.set({});
        this.list.reload();
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (isApiError(e)) {
          this.serverErrors.set(e.details ?? {});
          this.serverMessage.set(e.message);
        }
      },
    });
  }

  protected revoke(d: Delegation): void {
    this.confirm
      .confirm({ title: 'إلغاء التفويض', message: 'ستعود صلاحية القرار إلى أصحابها فورًا. هل تريد المتابعة؟', confirmText: 'إلغاء التفويض', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        this.revoking.set(d.id);
        this.api.revoke(d.id).subscribe({
          next: () => {
            this.revoking.set(null);
            this.toast.success('أُلغي التفويض');
            this.list.reload();
          },
          error: () => this.revoking.set(null),
        });
      });
  }
}
