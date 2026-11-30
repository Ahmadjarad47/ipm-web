import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { ApiError, isApiError } from '@core/models/api-error.model';
import { Filters, FilterValue, ListQuery } from '@core/models/entity.model';
import { GitEvent } from '@domain/activity/activity.models';
import { assigneeDepartmentsFor } from '@domain/departments/assignee-departments';
import { AssigneeDepartment } from '@domain/departments/department.models';
import { ProjectLookup } from '@domain/projects/project.api';
import { Priority, PRIORITY_LABELS, WorkItem } from '@domain/work-items/work-item.models';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { PluralForms } from '@shared/util/plural-ar';

export const PRIORITY_OPTIONS: readonly { readonly value: Priority; readonly label: string }[] = (
  Object.keys(PRIORITY_LABELS) as Priority[]
).map((value) => ({ value, label: PRIORITY_LABELS[value] }));

/** Wraps a Latin token (ref, code) in Unicode LTR isolates so it renders correctly inside Arabic text. */
export const ltr = (s: string): string => '⁦' + s + '⁩';

function todayIso(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Overdue = past due date and not in a closed status category (uses stable categories, not names). */
export function isItemOverdue(item: WorkItem, statuses: StatusLookup): boolean {
  if (!item.dueDate) return false;
  const category = statuses.get(item.statusId)?.category;
  if (category === 'done' || category === 'cancelled') return false;
  return item.dueDate.slice(0, 10) < todayIso();
}

/** `<input type="date">` value from an ISO date. */
export function dateInputValue(value: string | null): string {
  return value ? value.slice(0, 10) : '';
}

export function asApiError(error: unknown): ApiError | null {
  return isApiError(error) ? error : null;
}

/** The `assigneeDepartments` part of a write: only for assignees not in `saved`, and absent when there is none to send. */
export function newAssigneeDepartments(
  next: readonly string[],
  saved: readonly string[],
  users: Parameters<typeof assigneeDepartmentsFor>[1],
): { readonly assigneeDepartments?: readonly AssigneeDepartment[] } {
  const departments = assigneeDepartmentsFor(next.filter((id) => !saved.includes(id)), users);
  return departments.length ? { assigneeDepartments: departments } : {};
}

/** The server refused the departments sent with the assignees (someone was transferred since the users were read). */
export function isAssigneeDepartmentError(error: unknown): boolean {
  const code = asApiError(error)?.serverCode;
  return code === 'WorkItem.AssigneeNotInDepartment' || code === 'WorkItem.AssigneeDepartmentsInvalid';
}

export const NO_PROJECT_MEMBERS = 'لا يوجد أعضاء في المشروع.';

/** What an empty list of assignees means: no project yet, members still loading or not loaded, or really none. */
export function noMembersText(
  projectId: string,
  projects: Pick<ProjectLookup, 'get' | 'loading' | 'error'>,
): string {
  if (!projectId) return 'اختر المشروع أولًا.';
  if (!projects.get(projectId)) {
    if (projects.loading()) return 'جارٍ تحميل أعضاء المشروع…';
    if (projects.error()) return 'تعذّر تحميل أعضاء المشروع.';
  }
  return NO_PROJECT_MEMBERS;
}

/** Git events mentioning a work item ref; `workItemRef` is a server-side filter that is not a GitEvent field. */
export function gitEventsQuery(ref: string): ListQuery<GitEvent> {
  const filters: Record<string, FilterValue> = { workItemRef: [ref] };
  return { page: 1, pageSize: 10, filters: filters as Filters<GitEvent> };
}

/** Allowed (source type, target type) pairs of a relation type; none configured means any pair (FR-REL-04). */
export function relationPairAllowed(
  pairs: readonly { readonly sourceTypeId: string; readonly targetTypeId: string }[] | undefined,
  sourceTypeId: string,
  targetTypeId: string,
): boolean {
  return !pairs?.length || pairs.some((p) => p.sourceTypeId === sourceTypeId && p.targetTypeId === targetTypeId);
}

/** Counted phrase for work items after a verb or preposition ("سيُطبَّق على 3 أعمال"). */
export const WORK_ITEM_COUNT: PluralForms = { one: 'عمل واحد', two: 'عملين', few: 'أعمال', many: 'عملًا', zero: 'لا أعمال' };

/** Counted phrase for work items as the subject of a sentence ("5 أعمال"). */
export const WORK_ITEM_TOTAL: PluralForms = { one: 'عمل واحد', two: 'عملان', few: 'أعمال', many: 'عملًا', zero: 'لا أعمال' };

/** Like `Validators.required`, but a value of only whitespace counts as empty. */
export const notBlank: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  String(control.value ?? '').trim() ? null : { required: true };
