import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { AbstractControl, FormControl, FormRecord, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { dateToIso, isoToDate } from '../../util/date-field';
import { UserLookup } from '@domain/users/user.api';
import { FieldDefinition, FieldValue } from '@domain/work-items/work-item.models';

export type DynamicFieldsGroup = FormRecord<FormControl<FieldValue>>;

/** Builds validators from an admin-defined field (FR-TYP-06). */
function validatorsFor(def: FieldDefinition): ValidatorFn[] {
  const v: ValidatorFn[] = [];
  if (def.required) v.push(Validators.required);
  if (def.min !== undefined) v.push(Validators.min(def.min));
  if (def.max !== undefined) v.push(Validators.max(def.max));
  return v;
}

/**
 * Syncs `group` with `definitions`: adds missing controls, removes stale ones, keeps values that still apply.
 * Call it whenever the selected work item type changes.
 */
export function syncDynamicControls(
  group: DynamicFieldsGroup,
  definitions: readonly FieldDefinition[],
  values: Readonly<Record<string, FieldValue>> = {},
): void {
  const keys = new Set(definitions.map((d) => d.key));
  for (const name of Object.keys(group.controls)) if (!keys.has(name)) group.removeControl(name);
  for (const def of definitions) {
    const initial = values[def.key] ?? group.controls[def.key]?.value ?? (def.type === 'boolean' ? false : null);
    if (group.controls[def.key]) group.removeControl(def.key);
    // Booleans are optional checkboxes; "required" is not meaningful for them in this UI.
    const validators = def.type === 'boolean' ? [] : validatorsFor(def);
    group.addControl(def.key, new FormControl<FieldValue>(initial, { validators }));
  }
}

/**
 * Renders the extra fields of a work item type with no field hard-coded in Angular (FR-TYP-11).
 *   <app-dynamic-fields [definitions]="type.fields" [group]="form.controls.fields" />
 */
@Component({
  selector: 'app-dynamic-fields',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatCheckbox, MatDatepickerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="form-grid" [formGroup]="group()">
      @for (def of definitions(); track def.key) {
        <div class="field" [class.span-2]="def.type === 'text' && !def.options">
          @switch (def.type) {
            @case ('boolean') {
              <mat-checkbox [formControlName]="def.key" [attr.aria-describedby]="describedBy(def)">{{ def.label }}</mat-checkbox>
              @if (def.hint) {
                <span class="hint" [id]="'df-' + def.key + '-hint'">{{ def.hint }}</span>
              }
            }
            @case ('date') {
              <!-- The control keeps an ISO string; the picker works with Dates (see shared/util/date-field). -->
              <mat-form-field>
                <mat-label>{{ def.label }}</mat-label>
                <input matInput [id]="'df-' + def.key" [matDatepicker]="picker" [value]="dateOf(def)" [required]="!!def.required"
                  [errorStateMatcher]="matcher(def)" (dateChange)="onDate(def, $event.value)" (blur)="touch(def)" />
                <mat-datepicker-toggle matIconSuffix [for]="picker" />
                <mat-datepicker #picker />
                @if (def.hint) {
                  <mat-hint>{{ def.hint }}</mat-hint>
                }
                <mat-error>{{ errorText(def) }}</mat-error>
              </mat-form-field>
            }
            @default {
              <mat-form-field>
                <mat-label>{{ def.label }}</mat-label>
                @switch (def.type) {
                  @case ('number') {
                    <input matInput type="number" inputmode="decimal" [id]="'df-' + def.key" [formControlName]="def.key" [attr.min]="def.min ?? null" [attr.max]="def.max ?? null" />
                  }
                  @case ('select') {
                    <mat-select [id]="'df-' + def.key" [formControlName]="def.key">
                      <mat-option [value]="null">— اختر —</mat-option>
                      @for (o of def.options ?? []; track o.value) {
                        <mat-option [value]="o.value">{{ o.label }}</mat-option>
                      }
                    </mat-select>
                  }
                  @case ('user') {
                    <mat-select [id]="'df-' + def.key" [formControlName]="def.key">
                      <mat-option [value]="null">— اختر مستخدمًا —</mat-option>
                      @for (u of users.items(); track u.id) {
                        @if (u.active) {
                          <mat-option [value]="u.id">{{ u.name }}</mat-option>
                        }
                      }
                    </mat-select>
                  }
                  @default {
                    <input matInput type="text" [id]="'df-' + def.key" [formControlName]="def.key" />
                  }
                }
                @if (def.hint) {
                  <mat-hint>{{ def.hint }}</mat-hint>
                }
                <mat-error>{{ errorText(def) }}</mat-error>
              </mat-form-field>
            }
          }
          @if (def.type === 'boolean' && showError(def)) {
            <span class="error" role="alert" [id]="'df-' + def.key + '-err'">{{ errorText(def) }}</span>
          }
        </div>
      }
    </div>
  `,
  styles: `mat-form-field { width: 100%; }`,
})
export class DynamicFields {
  protected readonly users = inject(UserLookup);
  readonly definitions = input.required<readonly FieldDefinition[]>();
  readonly group = input.required<DynamicFieldsGroup>();
  /** Server-side field errors (from ApiError.details) shown on the matching control. */
  readonly serverErrors = input<Readonly<Record<string, string>> | undefined>(undefined);

  constructor() {
    effect(() => {
      const errors = this.serverErrors() ?? {};
      for (const [key, message] of Object.entries(errors)) {
        const control = this.group().controls[key];
        control?.setErrors({ server: message });
        control?.markAsTouched();
      }
    });
  }

  private readonly matchers = new Map<string, ErrorStateMatcher>();

  /** Error state for the datepicker input, which is bound by value rather than through the form control. */
  protected matcher(def: FieldDefinition): ErrorStateMatcher {
    let m = this.matchers.get(def.key);
    if (!m) {
      m = { isErrorState: (_c: AbstractControl | null) => this.showError(def) };
      this.matchers.set(def.key, m);
    }
    return m;
  }

  protected dateOf(def: FieldDefinition): Date | null {
    const v = this.group().controls[def.key]?.value;
    return typeof v === 'string' ? isoToDate(v) : null;
  }

  protected onDate(def: FieldDefinition, date: Date | null): void {
    const control = this.group().controls[def.key];
    control?.setValue(dateToIso(date));
    control?.markAsDirty();
    control?.markAsTouched();
  }

  protected touch(def: FieldDefinition): void {
    this.group().controls[def.key]?.markAsTouched();
  }

  protected showError(def: FieldDefinition): boolean {
    const c = this.group().controls[def.key];
    return !!c && c.invalid && c.touched;
  }

  /** Error first, then the hint, so a screen reader reads the problem when the field is focused. */
  protected describedBy(def: FieldDefinition): string | null {
    const ids = [this.showError(def) ? `df-${def.key}-err` : '', def.hint ? `df-${def.key}-hint` : ''].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  }

  protected errorText(def: FieldDefinition): string {
    const errors = this.group().controls[def.key]?.errors ?? {};
    if (errors['server']) return String(errors['server']);
    if (errors['required']) return `${def.label} مطلوب`;
    if (errors['min']) return `الحد الأدنى ${def.min}`;
    if (errors['max']) return `الحد الأعلى ${def.max}`;
    return 'قيمة غير صالحة';
  }
}
