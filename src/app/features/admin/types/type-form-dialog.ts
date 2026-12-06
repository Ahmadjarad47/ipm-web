import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { take } from 'rxjs';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { CreateDto } from '@core/models/entity.model';
import { WorkItemTypeLookup, WorkItemTypesApi } from '@domain/work-items/work-item.api';
import { IconName, WorkItemType } from '@domain/work-items/work-item.models';
import { WorkflowLookup } from '@domain/workflow/workflow.api';
import { DIALOG_DATA, DIALOG_WIDTH, DialogRef, DialogService } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { Icon } from '@shared/ui/icon/icon';
import { errorEntries, fieldErrors, isConflict } from '../shared/api-errors';
import { ColorField } from '../shared/color-field';
import { focusFirstInvalid } from '../shared/form-focus';
import { FieldsEditor } from './fields-editor';
import {
  createFieldForm,
  ICON_LABELS,
  ICON_NAMES,
  KEY_PATTERN,
  toFieldDefinition,
  uniqueFieldKeys,
  FieldForm,
  mapTypeErrors,
  MappedTypeErrors,
  sortFieldsByOrder,
} from './type-form.models';
import { TypeHistoryData, TypeHistoryDialog } from './type-history-dialog';

export interface TypeFormData {
  /** `null` creates a new type. */
  readonly type: WorkItemType | null;
}

@Component({
  selector: 'app-type-form-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggle, DialogShell, ColorField, Icon, FieldsEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './type-form-dialog.scss',
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل نوع العمل' : 'نوع جديد'" subtitle="الأنواع لا تُحذف؛ يمكن تعطيلها فقط.">
      @if (editing && canSeeHistory()) {
        <div class="history-row">
          <button type="button" mat-stroked-button (click)="openHistory()"><app-icon name="history" [size]="14" /> سجل التعديلات</button>
        </div>
      }
      <form id="type-form" [formGroup]="form" (ngSubmit)="save()" class="stack" novalidate>
        <div class="form-grid">
          <mat-form-field>
            <mat-label>المفتاح الداخلي</mat-label>
            <input id="t-key" matInput class="ltr" formControlName="key" placeholder="task" autocomplete="off" required [errorStateMatcher]="m.key" />
            <mat-hint>{{ editing ? 'المفتاح ثابت ولا يمكن تغييره.' : 'لا يمكن تغيير المفتاح أبدًا بعد الإنشاء. حروف إنجليزية صغيرة وأرقام و_.' }}</mat-hint>
            <mat-error>{{ keyError() }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>الاسم</mat-label>
            <input id="t-name" matInput formControlName="name" required [errorStateMatcher]="m.name" />
            <mat-error>{{ nameError() }}</mat-error>
          </mat-form-field>
          <mat-form-field class="span-2">
            <mat-label>الوصف</mat-label>
            <textarea id="t-desc" matInput rows="3" formControlName="description"></textarea>
          </mat-form-field>
          <div class="fld">
            <span class="lbl">اللون</span>
            <app-color-field formControlName="color" />
          </div>
          <mat-form-field>
            <mat-label>الترتيب</mat-label>
            <input id="t-order" matInput type="number" min="0" formControlName="order" />
          </mat-form-field>
          <div class="span-2 fld">
            <span class="lbl" id="t-icon">الأيقونة</span>
            <div class="icons" role="radiogroup" aria-labelledby="t-icon" (keydown)="onIconKey($event)">
              @for (name of icons; track name; let i = $index) {
                <button type="button" class="ico" role="radio" [id]="'t-icon-' + name" [attr.aria-checked]="form.controls.icon.value === name"
                  [attr.tabindex]="iconTabIndex(i)"
                  [class.on]="form.controls.icon.value === name" [style.--sw]="form.controls.color.value" (click)="form.controls.icon.setValue(name)">
                  <app-icon [name]="name" [size]="18" />
                  <span>{{ iconLabels[name] }}</span>
                </button>
              }
            </div>
          </div>
          <mat-form-field>
            <mat-label>سير العمل</mat-label>
            <mat-select id="t-wf" formControlName="workflowId" required [errorStateMatcher]="m.workflowId">
              <mat-option value="">— اختر —</mat-option>
              @for (w of workflows(); track w.id) {
                <mat-option [value]="w.id">{{ w.name }}</mat-option>
              }
            </mat-select>
            <mat-error>{{ workflowError() }}</mat-error>
          </mat-form-field>
          <mat-slide-toggle class="active-box" formControlName="active">نشط</mat-slide-toggle>
          <fieldset class="span-2 children">
            <legend>الأنواع المسموحة كأبناء مباشرين</legend>
            <div class="chk-list">
              @for (t of otherTypes(); track t.id) {
                <mat-checkbox [checked]="childIds().includes(t.id)" (change)="toggleChild(t.id, $event.checked)">{{ t.name }}</mat-checkbox>
              } @empty {
                <span class="muted">لا توجد أنواع أخرى.</span>
              }
            </div>
          </fieldset>
        </div>

        <app-fields-editor [array]="form.controls.fields" [serverErrors]="server().byField" />

        @if (conflicts().length) {
          <div class="conflicts" role="alert">
            <strong>{{ conflictMessage() }}</strong>
            <ul>
              @for (c of conflicts(); track c[0]) {
                <li>«{{ c[0] }}»: {{ c[1] }}</li>
              }
            </ul>
            <p>انقل الأعمال أولًا إلى حالة موجودة في سير العمل الجديد (من لوحة الأعمال أو الإجراءات الجماعية)، ثم أعد حفظ النوع.</p>
          </div>
        }
        @for (d of server().general; track d) {
          <p class="error-text" role="alert">{{ d }}</p>
        }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="type-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving() ? 'true' : null">{{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء النوع' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class TypeFormDialog {
  protected readonly ref = inject<DialogRef<WorkItemType>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as TypeFormData;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(WorkItemTypesApi);
  private readonly lookup = inject(WorkItemTypeLookup);
  private readonly toast = inject(ToastService);

  protected readonly editing = this.data.type;
  protected readonly icons = ICON_NAMES;
  protected readonly iconLabels = ICON_LABELS;
  protected readonly saving = signal(false);
  protected readonly conflicts = signal<readonly (readonly [string, string])[]>([]);
  protected readonly conflictMessage = signal('');
  protected readonly server = signal<MappedTypeErrors>(mapTypeErrors(undefined));
  private readonly dialogs = inject(DialogService);
  private readonly auth = inject(AuthService);
  protected readonly canSeeHistory = computed(() => this.auth.can('audit.view'));

  private readonly workflowLookup = inject(WorkflowLookup);
  protected readonly workflows = computed(() => this.workflowLookup.items().filter((w) => w.scope === 'work-item'));
  protected readonly otherTypes = computed(() => this.lookup.items());
  protected readonly childIds = signal<readonly string[]>(this.editing?.allowedChildTypeIds ?? []);

  protected readonly form = this.fb.group({
    key: this.fb.control(
      { value: this.editing?.key ?? '', disabled: !!this.editing },
      [Validators.required, Validators.pattern(KEY_PATTERN)],
    ),
    name: this.fb.control(this.editing?.name ?? '', Validators.required),
    description: this.fb.control(this.editing?.description ?? ''),
    color: this.fb.control(this.editing?.color ?? '#14614a'),
    icon: this.fb.control<IconName>(this.editing?.icon ?? 'task'),
    order: this.fb.control(this.editing?.order ?? this.lookup.items().length + 1),
    workflowId: this.fb.control(this.editing?.workflowId ?? '', Validators.required),
    active: this.fb.control(this.editing?.active ?? true),
    fields: this.fb.array<FieldForm>(sortFieldsByOrder(this.editing?.fields ?? []).map((f) => createFieldForm(this.fb, f)), uniqueFieldKeys),
  });

  protected readonly m = {
    key: { isErrorState: () => !!this.keyError() },
    name: { isErrorState: () => !!this.nameError() },
    workflowId: { isErrorState: () => !!this.workflowError() },
  } satisfies Record<string, ErrorStateMatcher>;

  protected keyError(): string | null {
    const server = this.server().top['key'];
    if (server) return server;
    const c = this.form.controls.key;
    if (!c.touched || !c.invalid) return null;
    return c.hasError('required') ? 'المفتاح الداخلي مطلوب.' : 'استخدم أحرفًا إنجليزية صغيرة وأرقامًا و _ فقط، وابدأ بحرف (2–31 حرفًا).';
  }

  protected nameError(): string | null {
    const server = this.server().top['name'];
    if (server) return server;
    const c = this.form.controls.name;
    return c.touched && c.invalid ? 'الاسم مطلوب.' : null;
  }

  protected workflowError(): string | null {
    const server = this.server().top['workflowId'];
    if (server) return server;
    const c = this.form.controls.workflowId;
    return c.touched && c.invalid ? 'اختر سير العمل.' : null;
  }

  /** Only one radio is a tab stop: the selected icon, or the first one when the stored icon is not in the list. */
  protected iconTabIndex(index: number): 0 | -1 {
    const selected = this.icons.indexOf(this.form.controls.icon.value);
    return index === (selected < 0 ? 0 : selected) ? 0 : -1;
  }

  /** Roving-tabindex radio group: arrows move the selection (visual direction follows the document direction). */
  protected onIconKey(event: KeyboardEvent): void {
    const rtl = getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl';
    const current = Math.max(0, this.icons.indexOf(this.form.controls.icon.value));
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = current + (rtl ? 1 : -1);
        break;
      case 'ArrowRight':
        next = current + (rtl ? -1 : 1);
        break;
      case 'ArrowDown':
        next = current + 1;
        break;
      case 'ArrowUp':
        next = current - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = this.icons.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const name = this.icons[(next + this.icons.length) % this.icons.length];
    this.form.controls.icon.setValue(name);
    document.getElementById('t-icon-' + name)?.focus();
  }

  protected openHistory(): void {
    if (!this.editing) return;
    this.dialogs.open<TypeHistoryDialog, TypeHistoryData>(TypeHistoryDialog, {
      data: { typeId: this.editing.id, typeName: this.editing.name },
      width: DIALOG_WIDTH.md,
    });
  }

  protected toggleChild(id: string, checked: boolean): void {
    this.childIds.update((ids) => (checked ? [...ids.filter((i) => i !== id), id] : ids.filter((i) => i !== id)));
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid('type-form');
      return;
    }
    const v = this.form.getRawValue();
    const common: Omit<CreateDto<WorkItemType>, 'key'> = {
      name: v.name.trim(),
      description: v.description.trim(),
      color: v.color,
      icon: v.icon,
      order: v.order,
      active: v.active,
      workflowId: v.workflowId,
      fields: this.form.controls.fields.controls.map((row, i) => toFieldDefinition(row, i)),
      allowedChildTypeIds: this.childIds(),
    };
    const request$ = this.editing
      ? this.api.update(this.editing.id, { ...common, version: this.editing.version })
      : this.api.create({ ...common, key: v.key });

    this.saving.set(true);
    this.server.set(mapTypeErrors(undefined));
    this.conflicts.set([]);
    request$.subscribe({
      next: (saved) => {
        this.lookup.reload();
        this.toast.success('تم حفظ نوع العمل');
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
        if (isConflict(e) && isApiError(e)) {
          this.conflictMessage.set(e.message);
          this.conflicts.set(errorEntries(e));
          return;
        }
        this.server.set(mapTypeErrors(fieldErrors(e)));
        // Row indexes go stale as soon as the admin edits, so server hints clear on the next change.
        this.form.valueChanges.pipe(take(1)).subscribe(() => this.server.set(mapTypeErrors(undefined)));
      },
    });
  }
}
