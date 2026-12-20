import { Entity } from '@core/models/entity.model';
import { AssigneeDepartment } from '@domain/departments/department.models';

// ---------- Dynamic types (FR-TYP) ----------

export type FieldType = 'text' | 'number' | 'date' | 'boolean' | 'select' | 'user';

export interface FieldOption {
  readonly value: string;
  readonly label: string;
}

/** Admin-defined extra field; values live in `WorkItem.fields` — no table change per field. */
export interface FieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly type: FieldType;
  readonly required: boolean;
  readonly options?: readonly FieldOption[];
  readonly min?: number;
  readonly max?: number;
  readonly hint?: string;
  /** Show the value as a column in work item lists (FR-TYP-06 display). Default false. */
  readonly showInList?: boolean;
  /** Show the value on board cards. Default false. */
  readonly showOnCard?: boolean;
  /** Display order among the type's fields (ascending). */
  readonly order?: number;
}

export const FIELD_TYPES: readonly FieldType[] = ['text', 'number', 'date', 'boolean', 'select', 'user'];

export interface WorkItemType extends Entity {
  /** Immutable key; renaming never rewrites history (FR-TYP-02). */
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly color: string;
  readonly icon: IconName;
  readonly order: number;
  readonly active: boolean;
  readonly workflowId: string;
  readonly fields: readonly FieldDefinition[];
  /** Types allowed as direct children (FR-REL-01). */
  readonly allowedChildTypeIds: readonly string[];
}

export type IconName = 'feature' | 'task' | 'bug' | 'subtask' | 'milestone' | 'epic' | 'story';

export const WORK_ITEM_ICON_NAMES: readonly IconName[] = ['feature', 'task', 'bug', 'subtask', 'milestone', 'epic', 'story'];

/** One allowed parent -> child type combination (FR-REL-01). */
export interface HierarchyPair {
  readonly parentTypeId: string;
  readonly childTypeId: string;
}

/** Server-computed impact of disabling / re-binding a type or status (FR-TYP-09, FR-WF-06). */
export interface ImpactInfo {
  /** Non-archived work items (projects, for project statuses) that use it. */
  readonly items: number;
  readonly projects: number;
  readonly workflows: number;
  /** Projects (for a type) or workflows (for a status) where it is the default / initial one. */
  readonly asDefaultIn: readonly { readonly id: string; readonly name: string }[];
}

/** Lean card shape returned by the complete board endpoint (FR-TSK-05). */
export interface BoardItem {
  readonly id: string;
  readonly ref: string;
  readonly title: string;
  readonly typeId: string;
  readonly statusId: string;
  readonly priority: Priority;
  readonly assigneeIds: readonly string[];
  readonly dueDate: string | null;
  readonly parentId: string | null;
  readonly version: number;
  /** Effective workflow (project override or type workflow). */
  readonly workflowId: string;
  /** Only the custom fields flagged `showOnCard` on the item's type. */
  readonly fields?: Readonly<Record<string, FieldValue>>;
  readonly dev?: DevIndicator;
}

// ---------- Work items (FR-TSK) ----------

export type Priority = 'low' | 'medium' | 'high' | 'critical';

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'منخفضة',
  medium: 'متوسطة',
  high: 'عالية',
  critical: 'حرجة',
};

export type FieldValue = string | number | boolean | null;

export interface WorkItem extends Entity {
  /** Human reference `<PROJECT>-<n>`, unique per project (FR-TSK-02). */
  readonly ref: string;
  readonly projectId: string;
  readonly typeId: string;
  readonly title: string;
  readonly description: string;
  readonly statusId: string;
  readonly priority: Priority;
  readonly assigneeIds: readonly string[];
  readonly startDate: string | null;
  readonly dueDate: string | null;
  readonly parentId: string | null;
  readonly fields: Readonly<Record<string, FieldValue>>;
  readonly archived: boolean;
  readonly createdBy: string;
  /** When the item reached a "done" status; `null` while it is not done (cancelled items have none). */
  readonly completedAt?: string | null;
  /** Write-only: the departments the newly added assignees were picked from; never returned. */
  readonly assigneeDepartments?: readonly AssigneeDepartment[];
  /** Development activity summary computed by the server (FR-GIT-02); absent when the caller lacks git.view. */
  readonly dev?: DevIndicator;
  /** «المسؤول»: one active project member answerable for the work, independent of the assignees. */
  readonly accountableId: string | null;
  /** «الإصدار» of the same project the work is planned for. */
  readonly versionId: string | null;
  readonly estimateHours: number | null;
  readonly remainingHours: number | null;
  /** 0–100; computed from the status when the system progress mode is `status`. */
  readonly progressPercent: number | null;
  /** Read-only roll-up over every non-archived descendant; `null` for items without children. */
  readonly totals: WorkItemTotals | null;
  /** Filled on the detail read; the list may answer 0 / false. */
  readonly watcherCount: number;
  readonly isWatching: boolean;
  readonly attachmentCount: number;
  /** Hours logged on this item («الوقت المصروف»): the sum of its time entries (R4). */
  readonly spentHours: number;
  /**
   * Detail read only: the statuses the caller may move this item to now (R13, role rules included). `null` when the answer does not
   * carry it (the list, an older server): the screen then falls back to its own checks.
   */
  readonly allowedToStatusIds: readonly string[] | null;
  /** R13: working days from start to due date, both counted; `null` while either date is empty. */
  readonly durationDays: number | null;
}

export interface DevIndicator {
  readonly commits: number;
  readonly openPrs: number;
  readonly mergedPrs: number;
}

export interface WorkItemTotals {
  readonly estimateHours: number | null;
  readonly remainingHours: number | null;
  /** Weighted by hours; a plain average when no hours are set. */
  readonly progressPercent: number | null;
  /** Hours logged on every descendant. */
  readonly spentHours: number | null;
}

/** `PUT /work-items/{id}/planning`: the full planning set (the accountable needs tasks.assign, the rest tasks.edit). */
export interface WorkItemPlanning {
  readonly accountableId: string | null;
  readonly versionId: string | null;
  readonly estimateHours: number | null;
  readonly remainingHours: number | null;
  readonly progressPercent: number | null;
}

export interface Watcher {
  readonly userId: string;
  readonly name: string;
  readonly since: string;
}

/** A file attached to a work item (metadata only; the bytes come through a permission-checked, audited download). */
export interface WorkItemAttachment {
  readonly id: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly size: number;
  readonly description: string;
  readonly uploadedBy: string;
  readonly uploadedByName: string;
  readonly createdAt: string;
}

export type WorkItemCreate = Partial<WorkItemPlanning> & Pick<
  WorkItem,
  | 'projectId'
  | 'typeId'
  | 'title'
  | 'description'
  | 'priority'
  | 'assigneeIds'
  | 'startDate'
  | 'dueDate'
  | 'parentId'
  | 'fields'
  | 'assigneeDepartments'
>;

/** The most files one upload request may carry (server rule R7). */
export const MAX_WORK_ITEM_FILES = 10;

/** One period someone was assigned to a work item (`GET work-items/{id}/assignments`). */
export interface WorkItemAssignment {
  readonly id: string;
  readonly userId: string;
  /** The assignee's department at the time of the assignment. */
  readonly departmentId: string;
  readonly assignedAt: string;
  readonly assignedBy: string | null;
  /** `null` while the assignment is still open. */
  readonly unassignedAt: string | null;
  readonly unassignedBy: string | null;
}

// ---------- Relations (FR-REL) ----------

export interface RelationType extends Entity {
  readonly key: 'blocks' | 'relates' | 'duplicates' | string;
  /** Label from the source side, e.g. "يحجب". */
  readonly name: string;
  /** Label from the target side, e.g. "محجوب بواسطة". Same as `name` for symmetric links. */
  readonly inverseName: string;
  readonly directed: boolean;
  readonly active: boolean;
  /** Reject cycles (blocks chains). */
  readonly acyclic: boolean;
  /** Allowed (source type, target type) pairs; empty or absent = any (FR-REL-04). */
  readonly allowedPairs?: readonly { readonly sourceTypeId: string; readonly targetTypeId: string }[];
}

export interface WorkItemRelation extends Entity {
  readonly sourceId: string;
  readonly targetId: string;
  readonly relationTypeId: string;
  readonly createdBy: string;
}

/** A relation as seen from one work item. */
export interface RelationView {
  readonly relation: WorkItemRelation;
  readonly label: string;
  readonly other: WorkItem;
  readonly outgoing: boolean;
}

export interface TypeChangeConflict {
  readonly field: string;
  readonly reason: string;
}

// ---------- My tasks («مهامي») ----------

/** Where an open task falls relative to today (Riyadh): decided by the server from its due date. */
export type TaskBucket = 'overdue' | 'today' | 'week' | 'later' | 'none';

/** A work item assigned to the caller, with its project and status category already resolved by the server. */
export interface MyTaskItem extends WorkItem {
  readonly projectCode: string;
  readonly projectName: string;
  readonly statusCategory: string;
  /** Open tasks only; absent for completed ones. */
  readonly bucket?: TaskBucket | null;
}

export interface MyTasksProjectCount {
  readonly projectId: string;
  readonly code: string;
  readonly name: string;
  readonly open: number;
}

/** Counts over every task in the caller's scope: they ignore paging and search so the KPIs stay stable. */
export interface MyTasksSummary {
  readonly open: number;
  readonly overdue: number;
  readonly dueToday: number;
  readonly dueThisWeek: number;
  readonly done: number;
  readonly byProject: readonly MyTasksProjectCount[];
}

export type MyTasksState = 'open' | 'done';

/** «5 أيام عمل», «يوم عمل واحد»; `null` when there is no duration to show (R13). */
export function workingDurationText(days: number | null | undefined): string | null {
  if (days === null || days === undefined || !Number.isFinite(days) || days < 0) return null;
  if (days === 0) return 'لا أيام عمل';
  if (days === 1) return 'يوم عمل واحد';
  if (days === 2) return 'يوما عمل';
  const r = days % 100;
  return r >= 3 && r <= 10 ? `${days} أيام عمل` : `${days} يوم عمل`;
}
