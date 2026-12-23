import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatTooltip } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { isApiError, isNotAvailable } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectsApi } from '@domain/projects/project.api';
import { ProjectFieldsStore } from '@domain/projects/project-fields.api';
import {
  FieldGroup,
  fieldErrorsByKey,
  formatProjectFieldValue,
  groupFields,
  isEmptyValue,
  mergeFieldValues,
  MULTI_VALUE_TYPES,
  ProjectFieldDefinition,
  toStoredValue,
  validateFieldValue,
  valueList,
} from '@domain/projects/project-fields.models';
import { ProjectFieldValue, ProjectSummary } from '@domain/projects/project.models';
import { UserLookup } from '@domain/users/user.api';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { dateToIso, isoToDate } from '@shared/util/date-field';

let nextId = 0;

/**
 * «معلومات المشروع»: the organisation-wide project fields grouped by section, each section edited in place.
 * Saving sends the full value set (`PUT /projects/{id}/fields`); the server validates every value (R4).
 */
@Component({
  selector: 'app-project-info-card',
  imports: [
    MatButtonModule, MatCardModule, MatChipsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggle, MatTooltip,
    RouterLink, Icon, Skeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content class="stack">
        <h2 class="section-title"><app-icon name="info" /> معلومات المشروع</h2>
        @if (store.loading() && !store.catalog().fields.length) {
          <app-skeleton variant="lines" [count]="3" />
        } @else if (fieldsMissing()) {
          <p class="muted">لا توجد معلومات إضافية لهذا المشروع.</p>
        } @else if (store.error() && !store.catalog().fields.length) {
          <p class="muted">تعذّر تحميل تعريفات الحقول. <button type="button" mat-button (click)="store.reload()">إعادة المحاولة</button></p>
        } @else if (!groups().length) {
          <p class="muted empty">
            لم تُعرَّف حقول للمشاريع بعد.
            @if (canDefine()) {
              <a routerLink="/admin/project-fields">تعريف الحقول</a>
            }
          </p>
        } @else {
          @for (g of groups(); track g.id) {
            <section class="group" [attr.aria-labelledby]="'pg-' + g.id">
              <header class="group-head">
                <h3 [id]="'pg-' + g.id">{{ g.name }}</h3>
                <span class="spacer"></span>
                @if (canEdit() && editing() !== g.id) {
                  <button type="button" mat-icon-button [disabled]="!!editing()" (click)="start(g)" [attr.aria-label]="'تعديل ' + g.name" matTooltip="تعديل">
                    <app-icon name="edit" />
                  </button>
                }
              </header>

              @if (editing() === g.id) {
                <form class="editor" (submit)="$event.preventDefault(); save(g)" (keydown.escape)="cancel()" novalidate>
                  @for (f of editable(g); track f.key) {
                    <div class="fld" [class.wide]="f.type === 'text' || f.multiple">
                      @switch (f.type) {
                        @case ('boolean') {
                          <mat-slide-toggle [checked]="draft()[f.key] === true" [disabled]="saving()" (change)="set(f.key, $event.checked)">{{ f.label }}</mat-slide-toggle>
                          @if (f.hint) { <small class="muted">{{ f.hint }}</small> }
                        }
                        @case ('date') {
                          <mat-form-field>
                            <mat-label>{{ f.label }}</mat-label>
                            <input matInput class="ltr" dir="ltr" [id]="uid + f.key" [matDatepicker]="dp" [value]="dateOf(f.key)" [required]="f.required" [disabled]="saving()"
                              (dateChange)="set(f.key, toIso($event.value))" />
                            <mat-datepicker-toggle matIconSuffix [for]="dp" />
                            <mat-datepicker #dp />
                            @if (f.hint) { <mat-hint>{{ f.hint }}</mat-hint> }
                          </mat-form-field>
                        }
                        @case ('select') {
                          <mat-form-field>
                            <mat-label>{{ f.label }}</mat-label>
                            <mat-select [id]="uid + f.key" [multiple]="f.multiple" [value]="selectValue(f)" [required]="f.required" [disabled]="saving()" (selectionChange)="set(f.key, $event.value)">
                              @if (!f.multiple) { <mat-option [value]="null">— بدون —</mat-option> }
                              @for (o of f.options; track o.value) {
                                <mat-option [value]="o.value">{{ o.label }}</mat-option>
                              }
                            </mat-select>
                            @if (f.hint) { <mat-hint>{{ f.hint }}</mat-hint> }
                          </mat-form-field>
                        }
                        @case ('user') {
                          <mat-form-field>
                            <mat-label>{{ f.label }}</mat-label>
                            <mat-select [id]="uid + f.key" [multiple]="f.multiple" [value]="selectValue(f)" [required]="f.required" [disabled]="saving()" (selectionChange)="set(f.key, $event.value)">
                              @if (!f.multiple) { <mat-option [value]="null">— بدون —</mat-option> }
                              @for (u of userOptions(f); track u.id) {
                                <mat-option [value]="u.id">{{ u.name }}</mat-option>
                              }
                            </mat-select>
                            @if (f.hint) { <mat-hint>{{ f.hint }}</mat-hint> }
                          </mat-form-field>
                        }
                        @case ('number') {
                          <mat-form-field>
                            <mat-label>{{ f.label }}</mat-label>
                            <input matInput class="ltr" dir="ltr" type="number" inputmode="decimal" [id]="uid + f.key" [value]="draft()[f.key] ?? ''" [required]="f.required"
                              [attr.min]="f.min" [attr.max]="f.max" [disabled]="saving()" (input)="set(f.key, $any($event.target).value)" />
                            @if (f.hint) { <mat-hint>{{ f.hint }}</mat-hint> }
                          </mat-form-field>
                        }
                        @default {
                          <mat-form-field>
                            <mat-label>{{ f.label }}</mat-label>
                            <textarea matInput rows="2" maxlength="2000" [id]="uid + f.key" [value]="draft()[f.key] ?? ''" [required]="f.required" [disabled]="saving()"
                              (input)="set(f.key, $any($event.target).value)"></textarea>
                            @if (f.hint) { <mat-hint>{{ f.hint }}</mat-hint> }
                          </mat-form-field>
                        }
                      }
                      @if (errors()[f.key]; as e) {
                        <span class="error-text" role="alert">{{ e }}</span>
                      }
                    </div>
                  }
                  @if (formError(); as e) {
                    <p class="error-text wide" role="alert">{{ e }}</p>
                  }
                  <div class="actions wide">
                    <button type="submit" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}</button>
                    <button type="button" mat-stroked-button [disabled]="saving()" (click)="cancel()">إلغاء</button>
                  </div>
                </form>
              } @else {
                <dl class="kv">
                  @for (f of g.fields; track f.key) {
                    <dt>{{ f.label }}@if (!f.active) { <span class="muted"> (معطّل)</span> }</dt>
                    <dd>
                      @if (isList(f) && values(f).length) {
                        <mat-chip-set [attr.aria-label]="f.label">
                          @for (v of chips(f); track v) { <mat-chip disableRipple>{{ v }}</mat-chip> }
                        </mat-chip-set>
                      } @else {
                        <span [class.muted]="isEmpty(f)" dir="auto">{{ text(f) }}</span>
                      }
                    </dd>
                  }
                </dl>
              }
            </section>
          }
        }
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .group + .group { border-block-start: 1px solid var(--c-border); padding-block-start: var(--s-3); }
    .group-head { display: flex; align-items: center; gap: var(--s-2); min-block-size: 36px; }
    .group-head h3 { margin: 0; font-size: var(--fs-md, 1rem); color: var(--c-text-2); }
    .kv dd { white-space: pre-wrap; overflow-wrap: anywhere; }
    .editor { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: var(--s-3); align-items: start; }
    .editor .wide { grid-column: 1 / -1; }
    .fld { display: flex; flex-direction: column; gap: var(--s-1); min-inline-size: 0; }
    .fld mat-form-field { inline-size: 100%; }
    .actions { display: flex; gap: var(--s-2); justify-content: flex-end; }
    .empty a { margin-inline-start: var(--s-2); }
    small { font-size: var(--fs-xs); }
  `,
})
export class ProjectInfoCard {
  protected readonly store = inject(ProjectFieldsStore);
  /** The server has no project fields at all, so there is nothing to retry. */
  protected readonly fieldsMissing = computed(() => isNotAvailable(this.store.error()));
  private readonly api = inject(ProjectsApi);
  private readonly auth = inject(AuthService);
  private readonly users = inject(UserLookup);
  private readonly toast = inject(ToastService);

  readonly project = input.required<ProjectSummary>();
  /** The project changed on the server (saved, or found stale): the page reloads it. */
  readonly changed = output<void>();

  protected readonly uid = `pinfo${++nextId}-`;
  protected readonly canEdit = computed(() => !this.project().archived && this.auth.can('projects.edit', this.project().id));
  protected readonly canDefine = computed(() => this.auth.can('settings.manage'));

  /** Inactive fields that still hold a value stay visible (read-only) so nothing stored disappears. */
  protected readonly groups = computed(() => {
    const values = this.project().fields;
    const keep = Object.keys(values).filter((k) => !isEmptyValue(values[k]));
    return groupFields(this.store.catalog(), keep);
  });

  protected readonly editing = signal<string | null>(null);
  protected readonly draft = signal<Readonly<Record<string, unknown>>>({});
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');
  protected readonly saving = signal(false);

  protected editable(g: FieldGroup): readonly ProjectFieldDefinition[] {
    return g.fields.filter((f) => f.active);
  }

  protected isList(f: ProjectFieldDefinition): boolean {
    return f.multiple && MULTI_VALUE_TYPES.includes(f.type);
  }

  protected values(f: ProjectFieldDefinition): readonly string[] {
    return valueList(this.project().fields[f.key]);
  }

  protected chips(f: ProjectFieldDefinition): readonly string[] {
    return this.values(f).map((v) => formatProjectFieldValue(f, v, (id) => this.users.nameOf(id)));
  }

  protected isEmpty(f: ProjectFieldDefinition): boolean {
    return f.type !== 'boolean' && isEmptyValue(this.project().fields[f.key]);
  }

  protected text(f: ProjectFieldDefinition): string {
    return formatProjectFieldValue(f, this.project().fields[f.key], (id) => this.users.nameOf(id));
  }

  /** Active users, plus anyone already chosen (an inactive user's value is kept, not silently dropped). */
  protected userOptions(f: ProjectFieldDefinition): readonly { readonly id: string; readonly name: string }[] {
    const chosen = new Set(valueList(this.draft()[f.key] as ProjectFieldValue));
    return this.users
      .items()
      .filter((u) => u.active || chosen.has(u.id))
      .map((u) => ({ id: u.id, name: u.name }));
  }

  protected selectValue(f: ProjectFieldDefinition): unknown {
    const v = this.draft()[f.key];
    if (f.multiple) return valueList(v as ProjectFieldValue);
    return isEmptyValue(v as ProjectFieldValue) ? null : v;
  }

  protected dateOf(key: string): Date | null {
    const v = this.draft()[key];
    return typeof v === 'string' ? isoToDate(v) : null;
  }

  protected toIso(date: Date | null): string | null {
    return dateToIso(date);
  }

  protected set(key: string, value: unknown): void {
    this.draft.update((d) => ({ ...d, [key]: value }));
    if (this.errors()[key]) this.errors.update(({ [key]: _, ...rest }) => rest);
  }

  protected start(g: FieldGroup): void {
    const values = this.project().fields;
    const draft: Record<string, unknown> = {};
    for (const f of this.editable(g)) draft[f.key] = values[f.key] ?? (f.type === 'boolean' ? false : f.multiple ? [] : null);
    this.draft.set(draft);
    this.errors.set({});
    this.formError.set('');
    this.editing.set(g.id);
  }

  protected cancel(): void {
    if (this.saving()) return;
    this.editing.set(null);
  }

  protected save(g: FieldGroup): void {
    const project = this.project();
    const edited: Record<string, ProjectFieldValue> = {};
    const errors: Record<string, string> = {};
    for (const f of this.editable(g)) {
      const value = toStoredValue(f, this.draft()[f.key]);
      const problem = validateFieldValue(f, value);
      if (problem) errors[f.key] = problem;
      edited[f.key] = value;
    }
    this.errors.set(errors);
    this.formError.set('');
    if (Object.keys(errors).length) return;

    this.saving.set(true);
    this.api.setFields(project.id, mergeFieldValues(project.fields, edited), project.version).subscribe({
      next: () => {
        this.saving.set(false);
        this.editing.set(null);
        this.toast.success('تم حفظ معلومات المشروع');
        this.changed.emit();
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (e.status === 409 || e.status === 412) {
          this.editing.set(null);
          this.changed.emit();
          return;
        }
        const byKey = fieldErrorsByKey(e.details);
        this.errors.set(byKey);
        // A message the fields above cannot show (another section, or no details) is shown under the form.
        const shown = Object.keys(byKey).some((k) => this.editable(g).some((f) => f.key === k));
        if (!shown) this.formError.set(Object.values(e.details ?? {})[0] ?? e.message);
      },
    });
  }
}
