import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CreateDto } from '@core/models/entity.model';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { StatusesApi, StatusLookup } from '@domain/workflow/workflow.api';
import { Status, STATUS_CATEGORIES, STATUS_CATEGORY_LABELS, StatusCategory, StatusScope } from '@domain/workflow/workflow.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { HELP } from '@shared/help/help-texts';
import { HelpTip } from '@shared/ui/help-tip/help-tip';
import { fieldErrors, splitErrors } from '../shared/api-errors';
import { ColorField } from '../shared/color-field';
import { focusFirstInvalid } from '../shared/form-focus';

export interface StatusFormData {
  /** `null` creates a status; `scope` pre-selects the group it is created from. */
  readonly status: Status | null;
  readonly scope: StatusScope;
}

const STATUS_CONTROLS: readonly string[] = ['key', 'name', 'color', 'category', 'scope', 'progressPercent'];

export const SCOPE_LABELS: Record<StatusScope, string> = { project: 'حالات المشاريع', 'work-item': 'حالات الأعمال' };

@Component({
  selector: 'app-status-form-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell, ColorField, HelpTip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل حالة' : 'حالة جديدة'" subtitle="الحالات لا تُحذف نهائيًا؛ عطّلها بدلًا من ذلك.">
      <form id="status-form" [formGroup]="form" (ngSubmit)="save()" class="form-grid" novalidate>
        <mat-form-field>
          <mat-label>المفتاح الداخلي</mat-label>
          <input id="s-key" matInput class="ltr" formControlName="key" autocomplete="off" required [errorStateMatcher]="m.key" />
          <mat-hint>{{ editing ? 'ثابت ولا يتغير.' : 'لا يمكن تغيير المفتاح أبدًا بعد الإنشاء. حروف إنجليزية صغيرة وأرقام و_، تبدأ بحرف (2–31 حرفًا).' }}</mat-hint>
          <mat-error>{{ keyError() }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الاسم</mat-label>
          <input id="s-name" matInput formControlName="name" required [errorStateMatcher]="m.name" />
          <mat-error>{{ nameError() }}</mat-error>
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>الوصف</mat-label>
          <textarea id="s-desc" matInput rows="3" formControlName="description"></textarea>
        </mat-form-field>
        <mat-form-field>
          <mat-label>فئة الحالة (ثابتة)</mat-label>
          <mat-select id="s-cat" formControlName="category" required [errorStateMatcher]="m.category">
            @for (c of categories; track c) {
              <mat-option [value]="c">{{ categoryLabels[c] }}</mat-option>
            }
          </mat-select>
          <app-help-tip matSuffix [text]="categoryHelp" />
          <mat-hint>تعتمد عليه التقارير وإحصاءات الإنجاز.</mat-hint>
          <mat-error>{{ srv()['category'] }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>النطاق</mat-label>
          <mat-select id="s-scope" formControlName="scope" [errorStateMatcher]="m.scope">
            <mat-option value="project">{{ scopeLabels.project }}</mat-option>
            <mat-option value="work-item">{{ scopeLabels['work-item'] }}</mat-option>
          </mat-select>
          <app-help-tip matSuffix [text]="scopeHelp" />
          @if (editing) {
            <mat-hint>لا يتغير بعد الإنشاء.</mat-hint>
          }
          <mat-error>{{ srv()['scope'] }}</mat-error>
        </mat-form-field>
        <div class="fld">
          <span class="lbl">اللون</span>
          <app-color-field formControlName="color" />
          @if (srv()['color']; as msg) { <span class="error-text" role="alert">{{ msg }}</span> }
        </div>
        <mat-form-field>
          <mat-label>الترتيب</mat-label>
          <input id="s-order" matInput type="number" min="0" formControlName="order" />
        </mat-form-field>
        @if (isWorkItemScope()) {
          <mat-form-field>
            <mat-label>نسبة الإنجاز في هذه الحالة %</mat-label>
            <input id="s-progress" matInput class="ltr" type="number" min="0" max="100" step="5" formControlName="progressPercent" [errorStateMatcher]="m.progressPercent" />
            <mat-hint>تُستخدم عندما تُحتسب نسبة إنجاز العمل حسب الحالة (إعدادات النظام). فارغة = بدون نسبة.</mat-hint>
            <mat-error>{{ srv()['progressPercent'] || 'النسبة بين 0 و 100.' }}</mat-error>
          </mat-form-field>
        }
        @for (d of rest(); track d[0]) {
          <p class="error-text span-2" role="alert">{{ d[1] }}</p>
        }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="status-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving() ? 'true' : null">{{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الحالة' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { width: 100%; }
    .fld { display: flex; flex-direction: column; gap: var(--s-1); }
    .lbl { font-size: var(--fs-sm); font-weight: 600; color: var(--c-text-2); }
  `,
})
export class StatusFormDialog {
  protected readonly ref = inject<DialogRef<Status>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as StatusFormData;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(StatusesApi);
  private readonly lookup = inject(StatusLookup);
  private readonly toast = inject(ToastService);

  protected readonly editing = this.data.status;
  protected readonly categories = STATUS_CATEGORIES;
  protected readonly categoryLabels = STATUS_CATEGORY_LABELS;
  protected readonly scopeLabels = SCOPE_LABELS;
  protected readonly saving = signal(false);
  protected readonly categoryHelp = HELP.statusCategory;
  protected readonly scopeHelp = HELP.statusScope;
  private readonly serverDetails = signal<Readonly<Record<string, string>>>({});
  protected readonly srv = computed(() => splitErrors(this.serverDetails(), STATUS_CONTROLS).mapped);
  protected readonly rest = computed(() => splitErrors(this.serverDetails(), STATUS_CONTROLS).rest);

  protected readonly form = this.fb.group({
    key: this.fb.control({ value: this.editing?.key ?? '', disabled: !!this.editing }, [
      Validators.required,
      Validators.pattern(/^[a-z][a-z0-9_]{1,30}$/),
    ]),
    name: this.fb.control(this.editing?.name ?? '', Validators.required),
    description: this.fb.control(this.editing?.description ?? ''),
    color: this.fb.control(this.editing?.color ?? '#2f6fb5'),
    category: this.fb.control<StatusCategory>(this.editing?.category ?? 'active'),
    scope: this.fb.control<StatusScope>({ value: this.editing?.scope ?? this.data.scope, disabled: !!this.editing }),
    order: this.fb.control(this.editing?.order ?? this.lookup.items().length + 1),
    progressPercent: new FormControl<number | null>(this.editing?.progressPercent ?? null, [Validators.min(0), Validators.max(100)]),
  });

  /** Only work-item statuses carry a progress percent. */
  private readonly scope = toSignal(this.form.controls.scope.valueChanges, { initialValue: this.form.controls.scope.value });
  protected readonly isWorkItemScope = computed(() => this.scope() === 'work-item');

  protected readonly m = {
    key: { isErrorState: () => !!this.keyError() },
    name: { isErrorState: () => !!this.nameError() },
    category: { isErrorState: () => !!this.srv()['category'] },
    scope: { isErrorState: () => !!this.srv()['scope'] },
    progressPercent: { isErrorState: () => !!this.srv()['progressPercent'] || (this.form.controls.progressPercent.invalid && this.form.controls.progressPercent.touched) },
  } satisfies Record<string, ErrorStateMatcher>;

  protected keyError(): string | null {
    const server = this.srv()['key'];
    if (server) return server;
    const c = this.form.controls.key;
    if (!c.touched || !c.invalid) return null;
    return c.hasError('required') ? 'المفتاح الداخلي مطلوب.' : 'استخدم أحرفًا إنجليزية صغيرة وأرقامًا و _ فقط، وابدأ بحرف (2–31 حرفًا).';
  }

  protected nameError(): string | null {
    const server = this.srv()['name'];
    if (server) return server;
    const c = this.form.controls.name;
    return c.touched && c.invalid ? 'الاسم مطلوب.' : null;
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid('status-form');
      return;
    }
    const v = this.form.getRawValue();
    const common = {
      name: v.name.trim(),
      description: v.description.trim(),
      color: v.color,
      category: v.category,
      order: v.order,
      ...(v.scope === 'work-item' ? { progressPercent: v.progressPercent === null || (v.progressPercent as unknown) === '' ? null : Math.round(Number(v.progressPercent)) } : {}),
    };
    const create: CreateDto<Status> = { ...common, key: v.key, scope: v.scope, active: true };
    const request$ = this.editing
      ? this.api.update(this.editing.id, { ...common, version: this.editing.version })
      : this.api.create(create);

    this.saving.set(true);
    this.serverDetails.set({});
    request$.subscribe({
      next: (saved) => {
        this.lookup.reload();
        this.toast.success('تم حفظ الحالة');
        this.ref.close(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (this.editing && isApiError(e) && e.status === 409) {
          // Stale version: the interceptor toasted the message; reload and close so the next edit starts fresh.
          this.lookup.reload();
          this.ref.close();
          return;
        }
        this.serverDetails.set(fieldErrors(e));
      },
    });
  }
}
