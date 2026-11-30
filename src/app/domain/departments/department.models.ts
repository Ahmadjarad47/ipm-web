import { Entity, SortDirection } from '@core/models/entity.model';
import { Priority } from '@domain/work-items/work-item.models';
import { StatusCategory } from '@domain/workflow/workflow.models';

export interface Department extends Entity {
  readonly name: string;
  readonly description: string;
  readonly active: boolean;
  /** Receives users created without a department; it cannot be deactivated. */
  readonly isDefault: boolean;
  /** On the list and the single read only (the lookup does not carry it). */
  readonly activeMemberCount?: number;
}

export type DepartmentCreate = Pick<Department, 'name' | 'description'>;

/** One membership of a department; a person who left and came back appears once per period. */
export interface DepartmentMember {
  /** Row identity for tables (`userId` and the start of the period). */
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly title: string;
  readonly active: boolean;
  readonly from: string;
  /** `null` while the person still belongs to the department. */
  readonly to: string | null;
}

export interface DepartmentMemberQuery {
  readonly page: number;
  readonly pageSize: number;
  readonly includeFormer?: boolean;
}

/** The department an assignee was picked from; the server checks it for newly added assignees. */
export interface AssigneeDepartment {
  readonly userId: string;
  readonly departmentId: string;
}

/** Filters shared by a department's archive and dashboard; `from`/`to` are inclusive calendar days. */
export interface DepartmentWorkFilter {
  readonly projectId?: string;
  readonly assigneeId?: string;
  readonly statusCategory?: readonly StatusCategory[];
  readonly from?: string;
  readonly to?: string;
}

export type DepartmentArchiveSort =
  'createdAt' | 'ref' | 'title' | 'dueDate' | 'completedAt' | 'status';

export interface DepartmentArchiveQuery extends DepartmentWorkFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly search?: string;
  /** The server includes archived work items unless told otherwise. */
  readonly includeArchived?: boolean;
  readonly sort?: { readonly field: DepartmentArchiveSort; readonly direction: SortDirection };
}

/** One assignment of a work item to someone while they were in this department. */
export interface DepartmentArchiveAssignee {
  readonly userId: string;
  readonly assignedAt: string;
  readonly unassignedAt: string | null;
  readonly isCurrent: boolean;
}

export interface DepartmentArchiveRow {
  /** Row identity for tables; the same as `workItemId`. */
  readonly id: string;
  readonly workItemId: string;
  readonly ref: string;
  readonly title: string;
  readonly projectId: string;
  readonly projectName: string;
  readonly typeId: string;
  readonly statusId: string;
  readonly statusCategory: StatusCategory;
  readonly priority: Priority;
  readonly dueDate: string | null;
  readonly completedAt: string | null;
  readonly isArchived: boolean;
  readonly isOverdue: boolean;
  /** False when the caller may see the row but not open the work item: show the ref as plain text. */
  readonly canOpen: boolean;
  /** Only this department's assignments. */
  readonly assignees: readonly DepartmentArchiveAssignee[];
}

export interface DepartmentWorkCount {
  readonly total: number;
  readonly completed: number;
  readonly overdue: number;
}

export interface DepartmentStats {
  readonly total: number;
  readonly pending: number;
  /** Active and blocked work. */
  readonly inProgress: number;
  readonly completed: number;
  readonly cancelled: number;
  readonly overdue: number;
  readonly byCategory: Readonly<Partial<Record<StatusCategory, number>>>;
  readonly byProject: readonly (DepartmentWorkCount & {
    readonly projectId: string;
    readonly projectName: string;
  })[];
  readonly byEmployee: readonly (DepartmentWorkCount & { readonly userId: string })[];
}
