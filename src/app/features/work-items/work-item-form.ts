import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { rxResource } from '@core/state/safe-resource';
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { AuthService } from '@core/auth/auth.service';
import { ProjectLookup } from '@domain/projects/project.api';
import { VersionsApi } from '@domain/projects/version.api';
import { assignableVersions, ProjectVersion } from '@domain/projects/version.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { FieldValue, Priority, WorkItem, WorkItemCreate } from '@domain/work-items/work-item.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { pluralAr } from '@shared/util/plural-ar';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DynamicFields, DynamicFieldsGroup, syncDynamicControls } from '@shared/ui/dynamic-field/dynamic-fields';
import { AssigneePicker } from './assignee-picker';
import { parseHours, planningProblems } from './planning-logic';
import { asApiError, isAssigneeDepartmentError, ltr, newAssigneeDepartments, noMembersText, notBlank, PRIORITY_OPTIONS, WORK_ITEM_COUNT } from './work-item-utils';

export interface WorkItemFormData {
  readonly projectId?: string;
}

let nextId = 0;

/** How many works of the project the parent picker loads. */
const CANDIDATE_LIMIT = 100;

const REQUIRED_MESSAGES: Readonly<Record<string, string>> = {
  projectId: 'اختر المشروع',
  typeId: 'اختر النوع',
  title: 'العنوان مطلوب',
};

/** Create dialog (FR-TSK-01). Type-specific fields come from the selected type definition (FR-TYP-11). */
@Component({
  selector: 'app-work-item-form',
  imports: [ReactiveFormsModule, DialogShell, DynamicFields, AssigneePicker, MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="عمل جديد">
      <form [id]="uid + '-wi-create'" class="form-grid" [formGroup]="form" (ngSubmit)="submit()">
        <mat-form-field>
          <mat-label>المشروع</mat-label>
          <mat-select [id]="uid + '-wi-project'" formControlName="projectId" required [errorStateMatcher]="matcher('projectId')">
            <mat-option value="">— اختر مشروعًا —</mat-option>
            @for (p of projects(); track p.id) {
              <mat-option [value]="p.id">{{ ltr(p.code) }} — {{ p.name }}</mat-option>
            }
          </mat-select>
          <mat-error>{{ fieldError('projectId') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>النوع</mat-label>
          <mat-select [id]="uid + '-wi-type'" formControlName="typeId" required [errorStateMatcher]="matcher('typeId')">
            <mat-option value="">— اختر نوعًا —</mat-option>
            @for (t of allowedTypes(); track t.id) {
              <mat-option [value]="t.id">{{ t.name }}</mat-option>
            }
          </mat-select>
          <mat-error>{{ fieldError('typeId') }}</mat-error>
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>العنوان</mat-label>
          <input matInput [id]="uid + '-wi-title'" type="text" formControlName="title" maxlength="200" required [errorStateMatcher]="matcher('title')" />
          <mat-error>{{ fieldError('title') }}</mat-error>
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>الوصف</mat-label>
          <textarea matInput [id]="uid + '-wi-desc'" rows="3" formControlName="description"></textarea>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الأولوية</mat-label>
          <mat-select [id]="uid + '-wi-priority'" formControlName="priority">
            @for (o of priorities; track o.value) {
              <mat-option [value]="o.value">{{ o.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>العمل الأب</mat-label>
          <mat-select [id]="uid + '-wi-parent'" formControlName="parentId" [errorStateMatcher]="matcher('parentId')">
            <mat-option [value]="null">— بدون —</mat-option>
            @for (c of parentCandidates(); track c.id) {
              <mat-option [value]="c.id">{{ ltr(c.ref) }} — {{ c.title }}</mat-option>
            }
            @if (candidates.isLoading()) {
              <mat-option disabled value="__loading">جارٍ تحميل الأعمال…</mat-option>
            }
          </mat-select>
          @if (candidatesCapped(); as hint) {
            <mat-hint>{{ hint }}</mat-hint>
          }
          <mat-error>{{ errors()['parentId'] }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>تاريخ البدء</mat-label>
          <input matInput [id]="uid + '-wi-start'" [matDatepicker]="startPicker" [value]="dateOf('startDate')" [errorStateMatcher]="matcher('startDate')" (dateChange)="setDate('startDate', $event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="startPicker" />
          <mat-datepicker #startPicker />
          <mat-error>{{ errors()['startDate'] }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>تاريخ الاستحقاق</mat-label>
          <input matInput [id]="uid + '-wi-due'" [matDatepicker]="duePicker" [value]="dateOf('dueDate')" [errorStateMatcher]="matcher('dueDate')" (dateChange)="setDate('dueDate', $event.value)" />
          <mat-datepicker-toggle matIconSuffix [for]="duePicker" />
          <mat-datepicker #duePicker />
          <mat-error>{{ errors()['dueDate'] }}</mat-error>
        </mat-form-field>
        <h3 class="section-title span-2 plan-title">التخطيط <small class="muted">(اختياري)</small></h3>
        @if (canAssign()) {
          <mat-form-field>
            <mat-label>المسؤول</mat-label>
            <mat-select [id]="uid + '-wi-accountable'" formControlName="accountableId" [errorStateMatcher]="matcher('accountableId')">
              <mat-option [value]="null">— بدون —</mat-option>
              @for (u of memberUsers(); track u.id) {
                <mat-option [value]="u.id">{{ u.name }}</mat-option>
              }
            </mat-select>
            <mat-error>{{ errors()['accountableId'] }}</mat-error>
          </mat-form-field>
        }
        <mat-form-field>
          <mat-label>الإصدار</mat-label>
          <mat-select [id]="uid + '-wi-version'" formControlName="versionId" [errorStateMatcher]="matcher('versionId')">
            <mat-option [value]="null">— بدون —</mat-option>
            @for (v of openVersions(); track v.id) {
              <mat-option [value]="v.id">{{ v.name }}</mat-option>
            }
          </mat-select>
          @if (!openVersions().length && projectId()) {
            <mat-hint>لا توجد إصدارات مفتوحة في المشروع.</mat-hint>
          }
          <mat-error>{{ errors()['versionId'] }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الساعات المقدّرة</mat-label>
          <input matInput class="ltr" dir="ltr" type="number" min="0" step="0.25" inputmode="decimal" [id]="uid + '-wi-estimate'" formControlName="estimateHours" [errorStateMatcher]="matcher('estimateHours')" />
          <mat-error>{{ errors()['estimateHours'] }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الساعات المتبقية</mat-label>
          <input matInput class="ltr" dir="ltr" type="number" min="0" step="0.25" inputmode="decimal" [id]="uid + '-wi-remaining'" formControlName="remainingHours" [errorStateMatcher]="matcher('remainingHours')" />
          <mat-error>{{ errors()['remainingHours'] }}</mat-error>
        </mat-form-field>
        @if (canAssign()) {
          <div class="span-2 assignees">
            <span class="label">المكلّفون</span>
            <app-assignee-picker
              [userIds]="memberIds()"
              [emptyText]="emptyMembersText()"
              [describedBy]="assigneeError() ? uid + '-wi-assignees-err' : null"
              [value]="form.controls.assigneeIds.value"
              (valueChange)="form.controls.assigneeIds.setValue($event)"
            />
            @if (assigneeError(); as message) {
              <span class="error" role="alert" [id]="uid + '-wi-assignees-err'">{{ message }}</span>
            }
          </div>
        }
      </form>
      @if (type(); as t) {
        @if (t.fields.length) {
          <h3 class="section-title fields-title">حقول {{ t.name }}</h3>
          <app-dynamic-fields [definitions]="t.fields" [group]="fieldsGroup" [serverErrors]="errors()" />
        }
      }
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" [attr.form]="uid + '-wi-create'" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الإنشاء…' : 'إنشاء' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    .fields-title { margin-block: var(--s-4) var(--s-2); }
    .plan-title { margin-block: var(--s-2) 0; }
    .plan-title small { font-weight: 400; font-size: var(--fs-xs); }
    mat-form-field { min-inline-size: 0; }
    .assignees > .label { font-size: var(--fs-sm); font-weight: 600; color: var(--c-text-2); }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class WorkItemForm {
  protected readonly uid = `wform${++nextId}`;
  protected readonly ref = inject(DialogRef<WorkItem>);
  private readonly data = (inject(DIALOG_DATA) as WorkItemFormData | undefined) ?? {};
  private readonly auth = inject(AuthService);
  private readonly api = inject(WorkItemsApi);
  private readonly projectLookup = inject(ProjectLookup);
  private readonly typeLookup = inject(WorkItemTypeLookup);
  private readonly users = inject(UserLookup);
  private readonly versionsApi = inject(VersionsApi);

  protected readonly ltr = ltr;
  protected readonly priorities = PRIORITY_OPTIONS;
  protected readonly form = new FormGroup({
    projectId: new FormControl(this.data.projectId ?? '', { nonNullable: true, validators: [Validators.required] }),
    typeId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    title: new FormControl('', { nonNullable: true, validators: [notBlank, Validators.maxLength(200)] }),
    description: new FormControl('', { nonNullable: true }),
    priority: new FormControl<Priority>('medium', { nonNullable: true }),
    assigneeIds: new FormControl<readonly string[]>([], { nonNullable: true }),
    startDate: new FormControl<string | null>(null),
    dueDate: new FormControl<string | null>(null),
    parentId: new FormControl<string | null>(null),
    accountableId: new FormControl<string | null>(null),
    versionId: new FormControl<string | null>(null),
    estimateHours: new FormControl<string | number | null>(null),
    remainingHours: new FormControl<string | number | null>(null),
  });
  protected readonly fieldsGroup: DynamicFieldsGroup = new FormRecord<FormControl<FieldValue>>({});

  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  /** The server refused an assignee's department; shown under the picker. */
  protected readonly assigneeError = signal('');

  protected readonly projectId = toSignal(this.form.controls.projectId.valueChanges, { initialValue: this.form.controls.projectId.value });
  private readonly typeId = toSignal(this.form.controls.typeId.valueChanges, { initialValue: this.form.controls.typeId.value });

  protected readonly projects = computed(() =>
    this.projectLookup.items().filter((p) => !p.archived && this.auth.can('tasks.create', p.id)),
  );
  private readonly project = computed(() => this.projectLookup.get(this.projectId()));
  protected readonly allowedTypes = computed(() =>
    (this.project()?.allowedTypeIds ?? [])
      .map((id) => this.typeLookup.get(id))
      .filter((t): t is NonNullable<typeof t> => !!t && t.active),
  );
  protected readonly type = computed(() => this.typeLookup.get(this.typeId()));
  protected readonly canAssign = computed(() => this.auth.can('tasks.assign', this.projectId()));
  protected readonly memberIds = computed(() => (this.project()?.members ?? []).map((m) => m.userId));
  protected readonly emptyMembersText = computed(() => noMembersText(this.projectId(), this.projectLookup));
  /** Active project members, for the accountable picker. */
  protected readonly memberUsers = computed(() =>
    this.memberIds()
      .map((id) => this.users.get(id))
      .filter((u): u is NonNullable<typeof u> => !!u && u.active)
      .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  );
  private readonly versions = rxResource({
    params: () => this.projectId() || undefined,
    stream: ({ params }) => this.versionsApi.forProject(params),
    defaultValue: [] as readonly ProjectVersion[],
  });
  /** Only open versions take new work. */
  protected readonly openVersions = computed(() => assignableVersions(this.versions.value()));

  private readonly candidates = rxResource({
    params: () => this.projectId() || undefined,
    stream: ({ params }) => this.api.list({ page: 1, pageSize: CANDIDATE_LIMIT, filters: { projectId: params } }),
  });
  /** Hint shown when the project has more works than the parent list loads. */
  protected readonly candidatesCapped = computed(() => {
    const page = this.candidates.value();
    return page && page.total > page.items.length ? `يُعرض أول ${pluralAr(page.items.length, WORK_ITEM_COUNT)} فقط من أعمال المشروع.` : '';
  });
  /** Parent must be in the same project and its type must allow the selected type as a child (FR-REL-01). */
  protected readonly parentCandidates = computed(() => {
    const typeId = this.typeId();
    return (this.candidates.value()?.items ?? []).filter(
      (w) => !w.archived && this.typeLookup.get(w.typeId)?.allowedChildTypeIds.includes(typeId),
    );
  });

  constructor() {
    // Default type for the chosen project (only allowed, active types).
    effect(() => {
      const types = this.allowedTypes();
      const project = this.project();
      untracked(() => {
        const control = this.form.controls.typeId;
        if (types.some((t) => t.id === control.value)) return;
        const preferred = types.find((t) => t.id === project?.defaultTypeId) ?? types[0];
        control.setValue(preferred?.id ?? '');
      });
    });
    // Dynamic fields follow the type (FR-TYP-11).
    effect(() => {
      const fields = this.type()?.fields ?? [];
      untracked(() => syncDynamicControls(this.fieldsGroup, fields));
    });
    // Drop a parent that no longer qualifies.
    effect(() => {
      const ids = new Set(this.parentCandidates().map((c) => c.id));
      untracked(() => {
        const current = this.form.controls.parentId.value;
        if (current && !ids.has(current)) this.form.controls.parentId.setValue(null);
      });
    });
    // Assignees, the accountable and the version belong to the project; reset when it changes.
    effect(() => {
      this.projectId();
      untracked(() => {
        this.form.controls.assigneeIds.setValue([]);
        this.form.controls.accountableId.setValue(null);
        this.form.controls.versionId.setValue(null);
      });
    });
  }

  /** Server message for the field, else the client message while the control is touched and invalid. */
  protected fieldError(name: 'projectId' | 'typeId' | 'title'): string {
    const server = this.errors()[name];
    if (server) return server;
    const control = this.form.controls[name];
    return control.invalid && control.touched ? REQUIRED_MESSAGES[name] : '';
  }

  /** Error state follows the message shown, so server errors and touched-and-invalid both light the field. */
  private readonly matchers = new Map<string, ErrorStateMatcher>();
  protected matcher(name: string): ErrorStateMatcher {
    let m = this.matchers.get(name);
    if (!m) {
      m = { isErrorState: () => (name === 'projectId' || name === 'typeId' || name === 'title' ? !!this.fieldError(name) : !!this.errors()[name]) };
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
    const assigneeIds = this.canAssign() ? v.assigneeIds : [];
    const planning = {
      accountableId: this.canAssign() ? v.accountableId : null,
      versionId: v.versionId,
      estimateHours: parseHours(v.estimateHours),
      remainingHours: parseHours(v.remainingHours),
      progressPercent: null,
    };
    const problems = planningProblems(planning, true);
    if (Object.keys(problems).length) {
      this.errors.set(problems);
      return;
    }
    const payload: WorkItemCreate = {
      projectId: v.projectId,
      typeId: v.typeId,
      title: v.title.trim(),
      description: v.description,
      priority: v.priority,
      assigneeIds,
      ...newAssigneeDepartments(assigneeIds, [], this.users),
      startDate: v.startDate || null,
      dueDate: v.dueDate || null,
      parentId: v.parentId || null,
      fields: this.fieldsGroup.getRawValue(),
      // Only what was chosen is sent: an empty planning keeps the request as it was before planning existed.
      ...(planning.accountableId ? { accountableId: planning.accountableId } : {}),
      ...(planning.versionId ? { versionId: planning.versionId } : {}),
      ...(planning.estimateHours !== null ? { estimateHours: planning.estimateHours } : {}),
      ...(planning.remainingHours !== null ? { remainingHours: planning.remainingHours } : {}),
    };
    this.saving.set(true);
    this.api.create(payload).subscribe({
      next: (item) => {
        this.ref.close(item);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.errors.set(asApiError(e)?.details ?? {});
        if (isAssigneeDepartmentError(e)) {
          this.assigneeError.set(asApiError(e)!.message);
          this.users.reload();
        }
      },
    });
  }
}
