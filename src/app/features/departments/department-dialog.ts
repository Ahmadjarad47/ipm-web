import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { map } from 'rxjs';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentsApi } from '@domain/departments/department.api';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { apiErrorOf } from './department-errors';

export interface DepartmentDialogData {
  /** `null` creates a department. */
  readonly id: string | null;
}

/** `stale`: someone else changed the record, so the caller reloads and the user starts again. */
export type DepartmentDialogResult = 'saved' | 'stale';

const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;

type FieldName = 'name' | 'description';
type FieldErrors = Readonly<Partial<Record<FieldName, string>>>;

/** Puts the server's field messages under their fields (a key may be `Name` or a path); the rest are listed apart. */
function splitDetails(details: Readonly<Record<string, string>>): {
  readonly fields: FieldErrors;
  readonly rest: readonly string[];
} {
  const fields: Partial<Record<FieldName, string>> = {};
  const rest: string[] = [];
  for (const [key, message] of Object.entries(details)) {
    const field = key.split('.').at(-1)?.toLowerCase();
    if (field === 'name' || field === 'description') fields[field] = message;
    else rest.push(message);
  }
  return { fields, rest };
}

const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() ? null : { required: true };

/** Create or edit a department. Editing reads the current record first, so the save carries its version. */
@Component({
  selector: 'app-department-dialog',
  imports: [ReactiveFormsModule, DialogShell, ErrorState, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل القسم' : 'قسم جديد'">
      @if (record.error()) {
        <app-error-state
          title="تعذّر تحميل القسم"
          [correlationId]="failure()?.correlationId ?? null"
          (retry)="record.reload()"
        />
      } @else if (editing && !ready()) {
        <app-skeleton variant="lines" [count]="4" />
      } @else {
        <form id="department-form" [formGroup]="form" (ngSubmit)="save()" class="stack">
          <div class="field">
            <label for="dep-name">الاسم <span class="req" aria-hidden="true">*</span></label>
            <input
              id="dep-name"
              class="input"
              formControlName="name"
              autocomplete="off"
              aria-required="true"
              [attr.maxlength]="nameMax"
              [attr.aria-invalid]="nameError() ? 'true' : null"
              [attr.aria-describedby]="nameError() ? 'dep-name-hint dep-name-err' : 'dep-name-hint'"
            />
            <span id="dep-name-hint" class="hint">{{ nameLength() }} من {{ nameMax }} حرف</span>
            @if (nameError(); as text) {
              <span id="dep-name-err" class="error-text" role="alert">{{ text }}</span>
            }
          </div>
          <div class="field">
            <label for="dep-desc">الوصف</label>
            <textarea
              id="dep-desc"
              class="textarea"
              formControlName="description"
              [attr.maxlength]="descriptionMax"
              [attr.aria-invalid]="descriptionError() ? 'true' : null"
              [attr.aria-describedby]="
                descriptionError() ? 'dep-desc-hint dep-desc-err' : 'dep-desc-hint'
              "
            ></textarea>
            <span id="dep-desc-hint" class="hint"
              >{{ descriptionLength() }} من {{ descriptionMax }} حرف</span
            >
            @if (descriptionError(); as text) {
              <span id="dep-desc-err" class="error-text" role="alert">{{ text }}</span>
            }
          </div>
          @for (d of details(); track d) {
            <p class="error-text" role="alert">{{ d }}</p>
          }
        </form>
      }
      <ng-container dialog-actions>
        <button type="button" class="btn btn--outline" (click)="ref.close()">إلغاء</button>
        <button
          type="submit"
          form="department-form"
          class="btn btn--primary"
          [disabled]="saving() || (editing && !ready())"
          [attr.aria-busy]="saving() ? 'true' : null"
        >
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء القسم' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class DepartmentDialog {
  protected readonly ref = inject<DialogRef<DepartmentDialogResult>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as DepartmentDialogData;
  private readonly api = inject(DepartmentsApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly editing = !!this.data.id;
  protected readonly nameMax = NAME_MAX;
  protected readonly descriptionMax = DESCRIPTION_MAX;
  protected readonly saving = signal(false);
  /** The form holds the loaded record. */
  protected readonly ready = signal(false);
  /** What the server said about a field; cleared as soon as the field changes. */
  private readonly serverErrors = signal<FieldErrors>({});
  protected readonly details = signal<readonly string[]>([]);

  protected readonly record = rxResource({
    params: () => this.data.id ?? undefined,
    stream: ({ params }) => this.api.getById(params),
  });
  protected readonly failure = () => apiErrorOf(this.record.error());

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [notBlank, Validators.maxLength(NAME_MAX)]],
    description: ['', Validators.maxLength(DESCRIPTION_MAX)],
  });
  protected readonly nameLength = toSignal(
    this.form.controls.name.valueChanges.pipe(map((v) => v.length)),
    { initialValue: 0 },
  );
  protected readonly descriptionLength = toSignal(
    this.form.controls.description.valueChanges.pipe(map((v) => v.length)),
    { initialValue: 0 },
  );

  constructor() {
    for (const field of ['name', 'description'] as const) {
      this.form.controls[field].valueChanges
        .pipe(takeUntilDestroyed())
        .subscribe(() => this.serverErrors.update((e) => ({ ...e, [field]: undefined })));
    }
    effect(() => {
      const current = this.record.value();
      if (!current) return;
      untracked(() => {
        this.form.reset({ name: current.name, description: current.description });
        this.ready.set(true);
      });
    });
  }

  protected nameError(): string | null {
    const c = this.form.controls.name;
    const fromServer = this.serverErrors().name;
    if (fromServer) return fromServer;
    if (!c.touched || !c.invalid) return null;
    return c.hasError('required') ? 'الاسم مطلوب.' : `الاسم أطول من ${NAME_MAX} حرف.`;
  }

  protected descriptionError(): string | null {
    const c = this.form.controls.description;
    const fromServer = this.serverErrors().description;
    if (fromServer) return fromServer;
    return c.touched && c.invalid ? `الوصف أطول من ${DESCRIPTION_MAX} حرف.` : null;
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focus(this.form.controls.name.invalid ? 'dep-name' : 'dep-desc');
      return;
    }
    const raw = this.form.getRawValue();
    const value = { name: raw.name.trim(), description: raw.description.trim() };
    const id = this.data.id;
    const current = this.record.value();
    if (id && !current) return;
    const request$ = id
      ? this.api.update(id, { ...value, version: current!.version })
      : this.api.create(value);

    this.saving.set(true);
    this.serverErrors.set({});
    this.details.set([]);
    request$.subscribe({
      next: () => {
        this.toast.success(id ? 'تم حفظ القسم' : 'تم إنشاء القسم');
        this.ref.close('saved');
      },
      error: (e: unknown) => this.failed(e),
    });
  }

  /** The interceptor already toasts the server message; this decides what happens to the form. */
  private failed(error: unknown): void {
    this.saving.set(false);
    if (!isApiError(error)) return;
    if (error.serverCode === 'Department.NameTaken') {
      this.serverErrors.set({ name: error.message });
      this.focus('dep-name');
    } else if (error.status === 403) {
      this.ref.close();
      void this.router.navigate(['/forbidden']);
    } else if (this.editing && [404, 409, 412].includes(error.status)) {
      this.ref.close('stale');
    } else {
      const { fields, rest } = splitDetails(error.details ?? {});
      this.serverErrors.set(fields);
      this.details.set(rest);
      if (fields.name) this.focus('dep-name');
      else if (fields.description) this.focus('dep-desc');
    }
  }

  private focus(id: string): void {
    document.getElementById(id)?.focus();
  }
}
