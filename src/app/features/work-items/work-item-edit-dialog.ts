import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { AuthService } from '@core/auth/auth.service';
import { UpdateDto } from '@core/models/entity.model';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectLookup } from '@domain/projects/project.api';
import { ApprovalRequestsApi } from '@domain/approvals/approval.api';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { FieldValue, Priority, WorkItem } from '@domain/work-items/work-item.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DynamicFields, DynamicFieldsGroup, syncDynamicControls } from '@shared/ui/dynamic-field/dynamic-fields';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { Icon } from '@shared/ui/icon/icon';
import { AssigneePicker } from './assignee-picker';
import { asApiError, dateInputValue, isAssigneeDepartmentError, ltr, newAssigneeDepartments, noMembersText, notBlank, PRIORITY_OPTIONS } from './work-item-utils';

export interface WorkItemEditData {
  readonly item: WorkItem;
}

interface SensitiveNeed {
  readonly templateId: string;
  readonly fields: readonly string[];
  readonly message: string;
}

let nextId = 0;

/** Edit dialog. statusId / typeId / parentId are never sent: they have dedicated actions. */
@Component({
  selector: 'app-work-item-edit-dialog',
  imports: [ReactiveFormsModule, DialogShell, DynamicFields, AssigneePicker, Icon, MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="'تعديل ' + ltr(item.ref)">
      <form [id]="uid + '-wi-edit'" class="form-grid" [formGroup]="form" (ngSubmit)="submit()">
        @if (!canEdit && canAssign) {
          <p class="span-2 muted">لديك صلاحية التكليف فقط، لذلك يمكنك تعديل المكلّفين دون بقية الحقول.</p>
        }
        <mat-form-field class="span-2">
          <mat-label>العنوان</mat-label>
          <input matInput [id]="uid + '-we-title'" type="text" formControlName="title" maxlength="200" required [errorStateMatcher]="matcher('title')" />
          <mat-error>{{ titleError() }}</mat-error>
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>الوصف</mat-label>
          <textarea matInput [id]="uid + '-we-desc'" rows="4" formControlName="description"></textarea>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الأولوية</mat-label>
          <mat-select [id]="uid + '-we-priority'" formControlName="priority">
            @for (o of priorities; track o.value) {
              <mat-option [value]="o.value">{{ o.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>تاريخ البدء</mat-label>
          <input matInput [id]="uid + '-we-start'" [matDatepicker]="startPicker" [value]="dateOf('startDate')" [disabled]="form.controls.startDate.disabled" [errorStateMatcher]="matcher('startDate')" (dateChange)="setDate('startDate', $event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="startPicker" />
          <mat-datepicker #startPicker />
          <mat-error>{{ errors()['startDate'] }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>تاريخ الاستحقاق</mat-label>
          <input matInput [id]="uid + '-we-due'" [matDatepicker]="duePicker" [value]="dateOf('dueDate')" [disabled]="form.controls.dueDate.disabled" [errorStateMatcher]="matcher('dueDate')" (dateChange)="setDate('dueDate', $event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="duePicker" />
          <mat-datepicker #duePicker />
          <mat-error>{{ errors()['dueDate'] }}</mat-error>
        </mat-form-field>
        <div class="span-2 assignees">
          <span class="label">المكلّفون</span>
          <app-assignee-picker
            [userIds]="memberIds()"
            [emptyText]="emptyMembersText()"
            [describedBy]="assigneeError() ? uid + '-we-assignees-err' : null"
            [disabled]="!canAssign"
            [current]="item.assigneeIds"
            [value]="form.controls.assigneeIds.value"
            (valueChange)="form.controls.assigneeIds.setValue($event)"
          />
          @if (assigneeError(); as message) {
            <span class="error" role="alert" [id]="uid + '-we-assignees-err'">{{ message }}</span>
          }
        </div>
      </form>
      @if (approval(); as need) {
        <div class="alert alert--warning sensitive" role="alert">
          <app-icon class="alert__icon" name="alert" [size]="18" />
          <div class="alert__text">
            <strong>هذا التعديل حساس</strong>
            <span>{{ need.message }}</span>
            <button type="button" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()" (click)="requestSensitiveChange(need)">
              إرسال طلب تعديل حساس
            </button>
          </div>
        </div>
      }
      @if (type(); as t) {
        @if (t.fields.length) {
          <h3 class="section-title fields-title">حقول {{ t.name }}</h3>
          <app-dynamic-fields [definitions]="t.fields" [group]="fieldsGroup" [serverErrors]="errors()" />
        }
      }
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" [attr.form]="uid + '-wi-edit'" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
    .fields-title { margin-block: var(--s-4) var(--s-2); }
    mat-form-field { min-inline-size: 0; }
    .assignees > .label { font-size: var(--fs-sm); font-weight: 600; color: var(--c-text-2); }
    .sensitive { margin-block-start: var(--s-3); }
    .sensitive .alert__text { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); }
  `,
})
export class WorkItemEditDialog {
  protected readonly uid = `wedit${++nextId}`;
  protected readonly ref = inject(DialogRef<WorkItem>);
  protected readonly item = (inject(DIALOG_DATA) as WorkItemEditData).item;
  private readonly auth = inject(AuthService);
  private readonly api = inject(WorkItemsApi);
  private readonly toast = inject(ToastService);
  private readonly approvals = inject(ApprovalRequestsApi);
  private readonly projects = inject(ProjectLookup);
  private readonly types = inject(WorkItemTypeLookup);
  private readonly users = inject(UserLookup);

  protected readonly ltr = ltr;
  protected readonly priorities = PRIORITY_OPTIONS;
  protected readonly canEdit = this.auth.can('tasks.edit', this.item.projectId);
  protected readonly canAssign = this.auth.can('tasks.assign', this.item.projectId);

  protected readonly form = new FormGroup({
    title: new FormControl(this.item.title, { nonNullable: true, validators: [notBlank, Validators.maxLength(200)] }),
    description: new FormControl(this.item.description, { nonNullable: true }),
    priority: new FormControl<Priority>(this.item.priority, { nonNullable: true }),
    assigneeIds: new FormControl<readonly string[]>(this.item.assigneeIds, { nonNullable: true }),
    startDate: new FormControl<string | null>(dateInputValue(this.item.startDate) || null),
    dueDate: new FormControl<string | null>(dateInputValue(this.item.dueDate) || null),
  });
  protected readonly fieldsGroup: DynamicFieldsGroup = new FormRecord<FormControl<FieldValue>>({});

  protected readonly saving = signal(false);
  /** Set when the server refuses a direct edit of protected fields (FR-APR-10): offer a sensitive-change request instead. */
  protected readonly approval = signal<SensitiveNeed | null>(null);
  private lastPayload: UpdateDto<WorkItem> | null = null;
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  /** The server refused an assignee's department; shown under the picker. */
  protected readonly assigneeError = signal('');
  protected readonly type = computed(() => this.types.get(this.item.typeId));
  protected readonly memberIds = computed(() => {
    const members = (this.projects.get(this.item.projectId)?.members ?? []).map((m) => m.userId);
    // Keep current assignees selectable even if they left the project.
    return [...new Set([...members, ...this.item.assigneeIds])];
  });

  protected readonly emptyMembersText = computed(() => noMembersText(this.item.projectId, this.projects));

  constructor() {
    if (!this.canEdit) {
      for (const control of Object.values(this.form.controls)) control.disable();
      if (this.canAssign) this.form.controls.assigneeIds.enable();
    }
    effect(() => {
      const fields = this.type()?.fields ?? [];
      untracked(() => {
        syncDynamicControls(this.fieldsGroup, fields, this.item.fields);
        if (!this.canEdit) this.fieldsGroup.disable();
      });
    });
  }

  /** Server message for the title, else the client one while the control is touched and invalid. */
  protected titleError(): string {
    const control = this.form.controls.title;
    return this.errors()['title'] || (control.invalid && control.touched ? 'العنوان مطلوب' : '');
  }

  /** Error state follows the message shown (server errors, or touched-and-invalid for the title). */
  private readonly matchers = new Map<string, ErrorStateMatcher>();
  protected matcher(name: string): ErrorStateMatcher {
    let m = this.matchers.get(name);
    if (!m) {
      m = { isErrorState: () => (name === 'title' ? !!this.titleError() : !!this.errors()[name]) };
      this.matchers.set(name, m);
    }
    return m;
  }

  protected dateOf(name: 'startDate' | 'dueDate'): Date | null {
    return isoToDate(this.form.controls[name].value);
  }

  protected setDate(name: 'startDate' | 'dueDate', date: Date | null): void {
    const control = this.form.controls[name];
    control.setValue(dateToIso(date));
    control.markAsDirty();
    control.markAsTouched();
  }

  protected submit(): void {
    this.errors.set({});
    this.assigneeError.set('');
    this.form.markAllAsTouched();
    this.fieldsGroup.markAllAsTouched();
    if (this.form.invalid || this.fieldsGroup.invalid) return;
    const v = this.form.getRawValue();
    const base: UpdateDto<WorkItem> = { version: this.item.version };
    const edits: UpdateDto<WorkItem> = this.canEdit
      ? {
          ...base,
          title: v.title.trim(),
          description: v.description,
          priority: v.priority,
          startDate: v.startDate || null,
          dueDate: v.dueDate || null,
          fields: this.fieldsGroup.getRawValue(),
        }
      : base;
    const assigneesChanged = JSON.stringify(v.assigneeIds) !== JSON.stringify(this.item.assigneeIds);
    const payload: UpdateDto<WorkItem> =
      this.canAssign && assigneesChanged
        ? { ...edits, assigneeIds: v.assigneeIds, ...newAssigneeDepartments(v.assigneeIds, this.item.assigneeIds, this.users) }
        : edits;

    this.saving.set(true);
    this.approval.set(null);
    this.lastPayload = payload;
    this.api.update(this.item.id, payload).subscribe({
      next: (updated) => {
        this.toast.success('تم حفظ التعديلات');
        this.ref.close(updated);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const err = asApiError(e);
        if (err?.status === 409) {
          // Stale version: close so the detail page reloads the item; retrying with the old version would 409 forever.
          this.toast.info('تم تعديل العمل من مستخدم آخر. جارٍ تحديث البيانات.');
          this.ref.close(this.item);
          return;
        }
        if (err?.status === 422 && err.details?.['code'] === 'approval_required') {
          this.approval.set({ templateId: err.details['templateId'] ?? '', fields: (err.details['fields'] ?? '').split(',').filter(Boolean), message: err.message });
          return;
        }
        this.errors.set(err?.details ?? {});
        if (isAssigneeDepartmentError(e)) {
          this.assigneeError.set(err!.message);
          this.users.reload();
        }
      },
    });
  }

  /** Sends the protected edits as a request instead; they are applied only when the last stage approves. */
  protected requestSensitiveChange(need: SensitiveNeed): void {
    const payload = (this.lastPayload ?? {}) as Readonly<Record<string, unknown>>;
    const proposedChanges: Record<string, string | number | null> = {};
    for (const field of need.fields) {
      const value = payload[field];
      proposedChanges[field] = Array.isArray(value) ? value.join(',') : (value as string | number | null | undefined) ?? null;
    }
    this.saving.set(true);
    this.approvals.create({ templateId: need.templateId, subjectType: 'work-item', subjectId: this.item.id, proposedChanges }).subscribe({
      next: () => {
        this.toast.success('تم إرسال طلب التعديل الحساس');
        this.ref.close(this.item);
      },
      error: () => this.saving.set(false),
    });
  }
}
