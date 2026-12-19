import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ValidationErrors, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ProjectLookup, ProjectsApi } from '@domain/projects/project.api';
import { ProjectSummary } from '@domain/projects/project.models';
import { UserLookup } from '@domain/users/user.api';
import { ProjectTemplate, ProjectTemplateLookup } from '@domain/projects/project-template';
import { TypeChip } from '@shared/domain-ui/domain-ui';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { projectChanges } from './project-form-diff';
import { parentCandidates } from '../project-tree';

export interface ProjectFormData {
  /** Present when editing. */
  readonly project?: ProjectSummary;
}

const FIELD_KEYS: readonly string[] = ['code', 'name', 'description', 'ownerId', 'templateId', 'startDate', 'endDate', 'parentId'];

function endAfterStart(group: AbstractControl): ValidationErrors | null {
  const start = group.get('startDate')?.value as string;
  const end = group.get('endDate')?.value as string;
  return start && end && end < start ? { dateRange: true } : null;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

let nextId = 0;

@Component({
  selector: 'app-project-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell, TypeChip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './project-form.html',
  styles: `
    .tpl p { margin: 0 0 var(--s-2); }
    .tpl-types { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); }
    .alert { margin-block-end: var(--s-4); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--c-danger-bg); color: var(--c-danger); }
    .alert ul { margin: var(--s-2) 0 0; padding-inline-start: var(--s-5); }
    .diff { margin-block-start: var(--s-4); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--c-surface-2); font-size: var(--fs-sm); }
    .diff ul { margin: var(--s-2) 0 0; padding-inline-start: var(--s-5); }
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    .diff, .alert { overflow-wrap: anywhere; }
    mat-form-field { width: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class ProjectForm {
  protected readonly uid = `pf${++nextId}`;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(ProjectsApi);
  private readonly projectLookup = inject(ProjectLookup);
  protected readonly ref = inject(DialogRef<ProjectSummary>);
  private readonly users = inject(UserLookup);
  private readonly templateLookup = inject(ProjectTemplateLookup);
  private readonly auth = inject(AuthService);
  protected readonly data = (inject(DIALOG_DATA, { optional: true }) as ProjectFormData | null) ?? {};

  protected readonly project = this.data.project;
  protected readonly isEdit = !!this.project;
  protected readonly saving = signal(false);
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});
  /** Server message for rule violations that are not tied to one field (shown in an alert above the form). */
  protected readonly formError = signal<string | null>(null);
  /** Details whose key is not a form field (e.g. a new server-side rule): listed under the alert. */
  protected readonly extraErrors = computed(() =>
    Object.entries(this.serverErrors()).filter(([key]) => !FIELD_KEYS.includes(key)).map(([key, message]) => ({ key, message })),
  );

  protected readonly activeUsers = computed(() => this.users.items().filter((u) => u.active || u.id === this.project?.ownerId));
  protected readonly templates = computed(() => this.templateLookup.items().filter((t) => t.active));
  /** Possible parents: editable, not archived, never the project itself or one of its sub-projects. */
  protected readonly parents = computed(() => parentCandidates(this.projectLookup.items(), this.project?.id ?? null, (id) => this.auth.can('projects.edit', id)));
  /** The current parent when the caller cannot pick it (not visible, or not editable): kept as it is unless changed. */
  protected readonly lockedParent = computed(() => {
    const id = this.project?.parentId;
    if (!id || this.parents().some((p) => p.id === id)) return null;
    return { id, name: this.project?.parentName ?? this.projectLookup.get(id)?.name ?? 'مشروع غير مرئي لك' };
  });
  protected readonly template = signal<ProjectTemplate | undefined>(undefined);

  protected readonly form = this.fb.group(
    {
      code: this.fb.control(this.project?.code ?? '', this.isEdit ? [] : [Validators.required, Validators.pattern(/^[A-Z][A-Z0-9]{1,9}$/)]),
      name: this.fb.control(this.project?.name ?? '', [Validators.required, Validators.maxLength(120)]),
      description: this.fb.control(this.project?.description ?? ''),
      ownerId: this.fb.control(this.project?.ownerId ?? '', Validators.required),
      templateId: this.fb.control(''),
      parentId: this.fb.control(this.project?.parentId ?? ''),
      startDate: this.fb.control(this.project?.startDate?.slice(0, 10) ?? '', Validators.required),
      endDate: this.fb.control(this.project?.endDate?.slice(0, 10) ?? '', Validators.required),
    },
    { validators: endAfterStart },
  );

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** Edit mode: before/after of what will be saved (labels, owner by name). */
  protected readonly changes = computed(() => {
    const original = this.project;
    if (!original) return [];
    const v = { ...this.form.getRawValue(), ...this.value() };
    const changes = projectChanges(original, { name: v.name ?? '', description: v.description ?? '', ownerId: v.ownerId ?? '', startDate: v.startDate ?? '', endDate: v.endDate ?? '' }, (id) => this.users.nameOf(id));
    const parentBefore = original.parentId ?? '';
    const parentAfter = v.parentId ?? '';
    return parentBefore === parentAfter ? changes : [...changes, { label: 'المشروع الأب', from: this.parentName(parentBefore), to: this.parentName(parentAfter) }];
  });

  /** Members the chosen template will add (inactive users are skipped by the server). */
  protected readonly suggestedMembers = computed(() => {
    const list = this.template()?.suggestedMembers ?? [];
    const active = list.filter((m) => !m.userId || this.users.get(m.userId)?.active).length;
    return { total: list.length, active };
  });

  constructor() {
    if (this.isEdit) this.form.controls.code.disable();
  }

  private parentName(id: string): string {
    if (!id) return '—';
    if (id === this.project?.parentId && this.lockedParent()) return this.lockedParent()!.name;
    return this.projectLookup.get(id)?.name ?? '—';
  }

  /** True while the end date shown is the template's suggestion (the user has not typed their own). */
  protected readonly endFromTemplate = signal(false);

  protected onTemplate(templateId: string): void {
    const t = this.templateLookup.get(templateId);
    this.template.set(t);
    this.applyTemplateEnd();
  }

  /** Date objects for the pickers, derived from the ISO strings the controls hold. */
  protected readonly startDate = computed(() => isoToDate(this.value().startDate ?? this.form.controls.startDate.value));
  protected readonly endDate = computed(() => isoToDate(this.value().endDate ?? this.form.controls.endDate.value));

  protected onDate(name: 'startDate' | 'endDate', date: Date | null): void {
    const control = this.form.controls[name];
    control.setValue(dateToIso(date) ?? '');
    control.markAsDirty();
    control.markAsTouched();
    if (name === 'startDate') this.applyTemplateEnd();
  }

  private readonly matchers = new Map<string, ErrorStateMatcher>();

  /** Shows a field's error for client validation and for errors the server returned for it. */
  protected matcher(name: keyof typeof this.form.controls): ErrorStateMatcher {
    let m = this.matchers.get(name);
    if (!m) {
      m = { isErrorState: () => this.showError(name) };
      this.matchers.set(name, m);
    }
    return m;
  }

  protected readonly endMatcher: ErrorStateMatcher = { isErrorState: () => this.endHasError() };

  protected endError(): string {
    const serverMessage = this.serverErrors()['endDate'];
    if (serverMessage) return serverMessage;
    if (this.form.hasError('dateRange') && this.form.controls.endDate.touched) return 'تاريخ النهاية يجب ألا يسبق تاريخ البداية';
    return 'التاريخ مطلوب';
  }

  /** The template's duration only fills the end date while the user has not entered one themselves. */
  private applyTemplateEnd(): void {
    const t = this.template();
    const start = this.form.controls.startDate.value;
    const end = this.form.controls.endDate;
    if (t && start && !end.dirty) {
      end.setValue(addDays(start, t.durationDays));
      this.endFromTemplate.set(true);
    } else if (!t || end.dirty) {
      this.endFromTemplate.set(false);
    }
  }

  protected showEndHint(): boolean {
    return this.endFromTemplate() && !this.form.controls.endDate.dirty;
  }

  protected endHasError(): boolean {
    const end = this.form.controls.endDate;
    return !!this.serverErrors()['endDate'] || ((this.form.hasError('dateRange') || end.invalid) && end.touched);
  }

  protected upperCode(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.form.controls.code.setValue(input.value.toUpperCase());
  }

  protected showError(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return (c.invalid && c.touched) || !!this.serverErrors()[name];
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.serverErrors.set({});
    this.formError.set(null);
    const { code, templateId, parentId, ...rest } = this.form.getRawValue();
    const project = this.project;
    // The parent is its own resource: it is moved after the main edit, with the version that edit produced.
    const parentChanged = !!project && (project.parentId ?? '') !== parentId;
    const request$ = project
      ? this.api
          .update(project.id, { ...rest, version: project.version })
          .pipe(switchMap((saved) => (parentChanged ? this.api.setParent(project.id, parentId || null, saved?.version || undefined) : of(saved))))
      : this.api.create({ code, ...rest, ...(templateId ? { templateId } : {}), ...(parentId ? { parentId } : {}) });
    request$.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.ref.close(saved);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        if (!isApiError(err)) return;
        this.serverErrors.set(err.details ?? {});
        const unmapped = Object.keys(err.details ?? {}).some((k) => !FIELD_KEYS.includes(k));
        if (unmapped || !err.details || err.status === 422) this.formError.set(err.message);
        if (err.status === 409 && this.isEdit) {
          // The interceptor already toasted the message; reload fresh data and close so the retry uses the new version.
          this.projectLookup.reload();
          this.ref.close();
        }
      },
    });
  }
}
