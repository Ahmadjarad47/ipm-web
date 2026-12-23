import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { isApiError } from '@core/models/api-error.model';
import { ProjectFieldsApi } from '@domain/projects/project-fields.api';
import {
  FIELD_KEY_PATTERN,
  FIELD_TYPE_LABELS,
  MULTI_VALUE_TYPES,
  optionsProblem,
  optionValueFrom,
  ProjectFieldDefinition,
  ProjectFieldSave,
  ProjectFieldSection,
} from '@domain/projects/project-fields.models';
import { RoleLookup } from '@domain/users/user.api';
import { FIELD_TYPES, FieldOption, FieldType } from '@domain/work-items/work-item.models';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { Icon } from '@shared/ui/icon/icon';

export interface SectionDialogData {
  readonly section: ProjectFieldSection | null;
  readonly nextOrder: number;
}

/** Create / rename a section. Sections are deactivated, never deleted. */
@Component({
  selector: 'app-field-section-dialog',
  imports: [MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل القسم' : 'قسم جديد'" subtitle="الأقسام تجمع حقول المشروع في بطاقة «معلومات المشروع».">
      <form id="section-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field class="span-2">
          <mat-label>اسم القسم</mat-label>
          <input matInput id="sec-name" maxlength="100" required [value]="name()" (input)="name.set($any($event.target).value)" />
          @if (errors()['name']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الترتيب</mat-label>
          <input matInput id="sec-order" class="ltr" type="number" min="0" [value]="sortOrder()" (input)="sortOrder.set(+$any($event.target).value)" />
        </mat-form-field>
        <mat-checkbox [checked]="active()" (change)="active.set($event.checked)">نشط</mat-checkbox>
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="section-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); align-items: center; }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class SectionDialog {
  protected readonly ref = inject<DialogRef<ProjectFieldSection>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as SectionDialogData;
  private readonly api = inject(ProjectFieldsApi);

  protected readonly editing = this.data.section;
  protected readonly name = signal(this.editing?.name ?? '');
  protected readonly sortOrder = signal(this.editing?.sortOrder ?? this.data.nextOrder);
  protected readonly active = signal(this.editing?.active ?? true);
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected save(): void {
    const name = this.name().trim();
    if (!name) {
      this.errors.set({ name: 'اسم القسم مطلوب' });
      return;
    }
    const body = { name, sortOrder: Number.isFinite(this.sortOrder()) ? this.sortOrder() : 0, active: this.active() };
    const request$ = this.editing ? this.api.updateSection(this.editing.id, body, this.editing.version) : this.api.createSection(body);
    this.saving.set(true);
    this.errors.set({});
    this.formError.set('');
    request$.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (this.editing && (e.status === 409 || e.status === 412) && !e.details) return this.ref.close();
        this.errors.set(e.details ?? {});
        if (!e.details?.['name']) this.formError.set(e.message);
      },
    });
  }
}

export interface FieldDialogData {
  readonly field: ProjectFieldDefinition | null;
  readonly sections: readonly ProjectFieldSection[];
  readonly nextOrder: number;
}

/** Create / edit a project field. Key and type are fixed after creation; an option used by a project cannot be removed (422). */
@Component({
  selector: 'app-project-field-dialog',
  imports: [MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltip, DialogShell, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل حقل المشروع' : 'حقل مشروع جديد'" subtitle="الحقل يظهر لكل المشاريع. لا يُحذف؛ عطّله لإخفائه.">
      <form id="pfield-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field>
          <mat-label>الاسم الظاهر</mat-label>
          <input matInput id="pf-label" maxlength="100" required [value]="label()" (input)="onLabel($any($event.target).value)" />
          @if (errors()['label']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>المفتاح الداخلي</mat-label>
          <input matInput id="pf-key" class="ltr" dir="ltr" maxlength="31" required [disabled]="!!editing" [value]="key()" (input)="onKey($any($event.target).value)" />
          @if (errors()['key']; as e) {
            <mat-hint class="error-text">{{ e }}</mat-hint>
          } @else {
            <mat-hint>{{ editing ? 'ثابت ولا يتغير.' : 'أحرف إنجليزية صغيرة وأرقام و _ ، يبدأ بحرف. لا يتغير بعد الإنشاء.' }}</mat-hint>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>النوع</mat-label>
          <mat-select id="pf-type" [value]="type()" [disabled]="!!editing" (selectionChange)="setType($event.value)">
            @for (t of types; track t) { <mat-option [value]="t">{{ typeLabels[t] }}</mat-option> }
          </mat-select>
          @if (editing) { <mat-hint>لا يتغير بعد الإنشاء.</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>القسم</mat-label>
          <mat-select id="pf-section" [value]="sectionId()" (selectionChange)="sectionId.set($event.value)">
            <mat-option [value]="null">عام (بدون قسم)</mat-option>
            @for (s of data.sections; track s.id) {
              <mat-option [value]="s.id">{{ s.name }}@if (!s.active) { (معطّل) }</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الترتيب</mat-label>
          <input matInput id="pf-order" class="ltr" type="number" min="0" [value]="sortOrder()" (input)="sortOrder.set(+$any($event.target).value)" />
        </mat-form-field>
        @if (type() === 'number') {
          <mat-form-field>
            <mat-label>الحد الأدنى</mat-label>
            <input matInput id="pf-min" class="ltr" type="number" [value]="min() ?? ''" (input)="min.set(num($any($event.target).value))" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>الحد الأعلى</mat-label>
            <input matInput id="pf-max" class="ltr" type="number" [value]="max() ?? ''" (input)="max.set(num($any($event.target).value))" />
            @if (errors()['max']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          </mat-form-field>
        }
        @if (type() === 'user') {
          <mat-form-field class="span-2">
            <mat-label>يعطي دوراً</mat-label>
            <mat-select id="pf-grants-role" [value]="grantsRoleId()" (selectionChange)="grantsRoleId.set($event.value)">
              <mat-option [value]="null">— لا يعطي دورًا —</mat-option>
              @for (r of projectRoles(); track r.id) { <mat-option [value]="r.id">{{ r.name }}</mat-option> }
            </mat-select>
            @if (errors()['grantsRoleId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
            @else { <mat-hint>من يُختار في هذا الحقل يصبح عضوًا في المشروع بهذا الدور (أو يُضاف له دورًا إضافيًا). إزالته من الحقل لا تُزيل عضويته.</mat-hint> }
          </mat-form-field>
        }
        <mat-form-field class="span-2">
          <mat-label>تلميح (اختياري)</mat-label>
          <input matInput id="pf-hint" maxlength="200" [value]="hint()" (input)="hint.set($any($event.target).value)" />
        </mat-form-field>
        <div class="checks span-2">
          <mat-checkbox [checked]="required()" [disabled]="type() === 'boolean'" (change)="required.set($event.checked)">مطلوب</mat-checkbox>
          <mat-checkbox [checked]="multiple()" [disabled]="!multiCapable()" (change)="multiple.set($event.checked)">متعدد القيم</mat-checkbox>
          <mat-checkbox [checked]="active()" (change)="active.set($event.checked)">نشط</mat-checkbox>
        </div>

        @if (type() === 'select') {
          <fieldset class="options span-2">
            <legend>الخيارات</legend>
            @for (o of options(); track $index; let i = $index) {
              <div class="opt">
                <mat-form-field>
                  <mat-label>النص الظاهر</mat-label>
                  <input matInput [id]="'pf-opt-l' + i" [value]="o.label" (input)="setOption(i, 'label', $any($event.target).value)" />
                </mat-form-field>
                <mat-form-field>
                  <mat-label>القيمة المخزنة</mat-label>
                  <input matInput class="ltr" dir="ltr" [id]="'pf-opt-v' + i" [value]="o.value" [disabled]="isSavedOption(o)" (input)="setOption(i, 'value', $any($event.target).value)" />
                  @if (isSavedOption(o)) { <mat-hint>محفوظة في المشاريع، لا تتغير.</mat-hint> }
                </mat-form-field>
                <button type="button" mat-icon-button (click)="removeOption(i)" [attr.aria-label]="'إزالة الخيار ' + (o.label || i + 1)" matTooltip="إزالة"><app-icon name="trash" /></button>
              </div>
            }
            <button type="button" mat-stroked-button (click)="addOption()"><app-icon name="plus" /> إضافة خيار</button>
            @if (errors()['options']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
          </fieldset>
        }
        @for (d of rest(); track d[0]) {
          <p class="error-text span-2" role="alert">{{ d[1] }}</p>
        }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="pfield-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الحقل' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
    .checks { display: flex; flex-wrap: wrap; gap: var(--s-4); }
    fieldset { border: 1px solid var(--c-border); border-radius: var(--r-md); margin: 0; padding: var(--s-3); display: grid; gap: var(--s-2); justify-items: start; }
    legend { padding-inline: var(--s-1); font-weight: 600; }
    .opt { display: grid; grid-template-columns: 1fr 1fr auto; gap: var(--s-2); align-items: start; inline-size: 100%; }
    .opt > button { margin-block-start: 26px; }
    @media (max-width: 520px) { .opt { grid-template-columns: 1fr auto; } .opt mat-form-field:nth-child(2) { grid-column: 1; } }
  `,
})
export class FieldDialog {
  protected readonly ref = inject<DialogRef<ProjectFieldDefinition>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as FieldDialogData;
  private readonly api = inject(ProjectFieldsApi);

  protected readonly editing = this.data.field;
  protected readonly types = FIELD_TYPES;
  protected readonly typeLabels = FIELD_TYPE_LABELS;

  protected readonly label = signal(this.editing?.label ?? '');
  protected readonly key = signal(this.editing?.key ?? '');
  /** While creating, the key follows the label until the admin types one. */
  private keyTouched = !!this.editing;
  protected readonly type = signal<FieldType>(this.editing?.type ?? 'text');
  protected readonly sectionId = signal<string | null>(this.editing?.sectionId ?? null);
  protected readonly sortOrder = signal(this.editing?.sortOrder ?? this.data.nextOrder);
  protected readonly hint = signal(this.editing?.hint ?? '');
  protected readonly min = signal<number | null>(this.editing?.min ?? null);
  protected readonly max = signal<number | null>(this.editing?.max ?? null);
  protected readonly required = signal(this.editing?.required ?? false);
  protected readonly multiple = signal(this.editing?.multiple ?? false);
  protected readonly active = signal(this.editing?.active ?? true);
  protected readonly options = signal<readonly FieldOption[]>(this.editing?.options ?? []);
  protected readonly grantsRoleId = signal<string | null>(this.editing?.grantsRoleId ?? null);
  private readonly roles = inject(RoleLookup);
  /** R11: only project-scope roles can be granted through a field. */
  protected readonly projectRoles = computed(() =>
    this.roles.items().filter((r) => r.scope === 'project' || r.id === this.grantsRoleId()).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  );
  private readonly savedValues = new Set((this.editing?.options ?? []).map((o) => o.value));

  protected readonly multiCapable = computed(() => MULTI_VALUE_TYPES.includes(this.type()));
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  private readonly known = ['label', 'key', 'type', 'sectionId', 'sortOrder', 'hint', 'min', 'max', 'options', 'grantsRoleId'];
  protected readonly rest = computed(() => Object.entries(this.errors()).filter(([k]) => !this.known.includes(k)));

  protected num(raw: string): number | null {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  /** Latin labels suggest a key; Arabic ones leave it for the admin to type. */
  protected onLabel(value: string): void {
    this.label.set(value);
    if (this.keyTouched) return;
    const suggested = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 31);
    this.key.set(suggested);
  }

  protected onKey(value: string): void {
    this.keyTouched = true;
    this.key.set(value.trim());
  }

  protected setType(type: FieldType): void {
    this.type.set(type);
    if (!MULTI_VALUE_TYPES.includes(type)) this.multiple.set(false);
    if (type === 'boolean') this.required.set(false);
    if (type !== 'user') this.grantsRoleId.set(null);
  }

  protected isSavedOption(o: FieldOption): boolean {
    return this.savedValues.has(o.value);
  }

  protected setOption(index: number, part: 'value' | 'label', text: string): void {
    this.options.update((list) =>
      list.map((o, i) => {
        if (i !== index) return o;
        if (part === 'value') return { ...o, value: text };
        // A new option gets a value made from its label until the admin types one.
        const follows = !this.isSavedOption(o) && (!o.value || o.value === optionValueFrom(o.label, this.otherValues(i)));
        return { label: text, value: follows ? optionValueFrom(text, this.otherValues(i)) : o.value };
      }),
    );
  }

  private otherValues(index: number): readonly string[] {
    return this.options()
      .filter((_, i) => i !== index)
      .map((o) => o.value);
  }

  protected addOption(): void {
    this.options.update((list) => [...list, { value: '', label: '' }]);
  }

  protected removeOption(index: number): void {
    this.options.update((list) => list.filter((_, i) => i !== index));
  }

  protected save(): void {
    const type = this.type();
    const errors: Record<string, string> = {};
    const label = this.label().trim();
    if (!label) errors['label'] = 'الاسم الظاهر مطلوب';
    if (!this.editing && !FIELD_KEY_PATTERN.test(this.key())) errors['key'] = 'أحرف إنجليزية صغيرة وأرقام و _ فقط، يبدأ بحرف (2–31).';
    const options = type === 'select' ? this.options().map((o) => ({ value: o.value.trim(), label: o.label.trim() })) : [];
    if (type === 'select') {
      const problem = optionsProblem(options);
      if (problem) errors['options'] = problem;
    }
    const min = type === 'number' ? this.min() : null;
    const max = type === 'number' ? this.max() : null;
    if (min !== null && max !== null && max < min) errors['max'] = 'الحد الأعلى أصغر من الأدنى';
    this.errors.set(errors);
    if (Object.keys(errors).length) return;

    const body: ProjectFieldSave = {
      key: this.editing?.key ?? this.key(),
      label,
      type: this.editing?.type ?? type,
      multiple: this.multiCapable() && this.multiple(),
      required: type !== 'boolean' && this.required(),
      sectionId: this.sectionId(),
      sortOrder: Number.isFinite(this.sortOrder()) ? this.sortOrder() : 0,
      options,
      hint: this.hint().trim() || null,
      min,
      max,
      active: this.active(),
      grantsRoleId: (this.editing?.type ?? type) === 'user' ? this.grantsRoleId() : null,
    };
    const request$ = this.editing ? this.api.updateField(this.editing.id, body, this.editing.version) : this.api.createField(body);
    this.saving.set(true);
    request$.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (this.editing && e.status === 412) return this.ref.close();
        this.errors.set(e.details && Object.keys(e.details).length ? e.details : { _: e.message });
      },
    });
  }
}
