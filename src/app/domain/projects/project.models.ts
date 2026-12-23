import { Entity } from '@core/models/entity.model';

export interface ProjectMember {
  readonly userId: string;
  /** Project-scope role; grants nothing outside this project (FR-PRJ-05). */
  readonly roleId: string;
  /** More project-scope roles («أدوار إضافية»): the member's permissions are the union of all their roles (R11). */
  readonly extraRoleIds?: readonly string[];
  /** Read-only: the member department that added this person (`null` for a direct member). Never sent back. */
  readonly viaDepartmentId?: string | null;
}

/** A department that is a member of the project with one role: each of its active employees becomes a member with it (R9). */
export interface ProjectDepartment {
  readonly departmentId: string;
  readonly roleId: string;
}

export interface Repository {
  readonly id: string;
  readonly provider: 'gitea' | 'github' | 'gitlab';
  readonly name: string;
  readonly url: string;
  readonly defaultBranch: string;
  readonly lastSyncAt: string | null;
  readonly lastSyncError: string | null;
  readonly connected: boolean;
  /** True when an access token is stored server-side. The token itself is never returned (NFR-04). */
  readonly hasCredential?: boolean;
  /** Endpoint the Git server must call; its signing secret is configured on the Git side only. */
  readonly webhookUrl?: string;
  /** Demo/test flag: manual sync fails as if the Git server timed out (replaces the old name-based hook). */
  readonly simulateOutage?: boolean;
}

/** Write-only connection settings (FR-GIT-01). `accessToken` is sent once and never read back. */
export interface RepositoryConnect {
  readonly provider: Repository['provider'];
  readonly name: string;
  readonly url: string;
  readonly defaultBranch: string;
  readonly accessToken: string;
  /** HMAC secret also entered in the Git provider webhook settings; write-only, min 16 chars. Generated server-side when omitted. */
  readonly webhookSecret?: string;
}

export interface Project extends Entity {
  /** Unique short code; prefixes every work item ref, e.g. PRJ-104 (FR-TSK-02). */
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly ownerId: string;
  readonly statusId: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly archived: boolean;
  readonly members: readonly ProjectMember[];
  /** Departments that are members («الأقسام الأعضاء»); changed only through `PUT /projects/{id}/departments`. */
  readonly departments: readonly ProjectDepartment[];
  readonly allowedTypeIds: readonly string[];
  readonly defaultTypeId: string;
  /** Per-project workflow override: work item type id -> workflow id (FR-WF-10). */
  readonly workflowOverrides?: Readonly<Record<string, string>>;
  readonly repositories: readonly Repository[];
  /** FR-GIT-03: custom ref regex with exactly one capture group; default derived from `code`. */
  readonly refPattern?: string;
  /** Parent project (sub-projects stay projects of their own); changed only through `PUT /projects/{id}/parent`. */
  readonly parentId: string | null;
  /** The parent's name; `null` when the parent is not visible to the caller (its id is still given). */
  readonly parentName: string | null;
  /** Visible direct children (detail read); the list may answer an empty array. */
  readonly children: readonly ProjectChildRef[];
  readonly childCount: number;
  /** Values of the organisation-wide project fields (`GET /project-fields`), keyed by field key. */
  readonly fields: Readonly<Record<string, ProjectFieldValue>>;
  /** Project health («حالة السير»): independent of the lifecycle status, no workflow or approval. */
  readonly health: ProjectHealth | null;
  readonly healthNote: string;
  readonly healthUpdatedAt: string | null;
  readonly healthUpdatedBy: string | null;
  /** Starred by the caller («المفضّلة»); changed with `PUT/DELETE /projects/{id}/favorite`. */
  readonly isFavorite: boolean;
}

export interface ProjectChildRef {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

/** A project field value: multi-value fields hold arrays of strings, user fields user ids, dates `yyyy-MM-dd`. */
export type ProjectFieldValue = string | number | boolean | readonly string[] | null;

export type ProjectHealth = 'on-track' | 'at-risk' | 'off-track' | 'not-started' | 'finished' | 'discontinued';

export const PROJECT_HEALTHS: readonly ProjectHealth[] = ['on-track', 'at-risk', 'off-track', 'not-started', 'finished', 'discontinued'];

export const PROJECT_HEALTH_LABELS: Readonly<Record<ProjectHealth, string>> = {
  'on-track': 'على المسار',
  'at-risk': 'في خطر',
  'off-track': 'متعثر',
  'not-started': 'لم يبدأ',
  finished: 'منتهي',
  discontinued: 'متوقف',
};

export type ProjectCreate = Pick<Project, 'code' | 'name' | 'description' | 'ownerId' | 'startDate' | 'endDate'> & {
  /** Optional initial status; otherwise the workflow's (or template's) initial status. */
  readonly statusId?: string;
  /** FR-PRJ-10: presets for types, default type and initial status. */
  readonly templateId?: string;
  readonly parentId?: string;
  readonly fields?: Readonly<Record<string, ProjectFieldValue>>;
};

export interface ProjectHealthUpdate {
  readonly health: ProjectHealth | null;
  readonly note: string;
}

/**
 * Project status changes go through the project workflow, never a field edit (§4.3):
 * some transitions require a completed approval (e.g. activation, closure).
 */
export interface ProjectTransitionRequest {
  readonly toStatusId: string;
  readonly comment?: string;
  readonly version: number;
}

/** Project with server-computed progress (SRS §4.4). */
export interface ProjectSummary extends Project {
  readonly progress: ProgressInfo;
  readonly workItemCount: number;
  readonly overdueCount: number;
}

export interface ProgressInfo {
  /** 0–100, or null when there are no countable leaf items ("لا توجد بيانات"). */
  readonly percent: number | null;
  readonly doneLeaves: number;
  readonly countedLeaves: number;
  /** Human-readable formula and counted scope, so the UI can explain the number (§4.4). */
  readonly rule: string;
}

const PROGRESS_RULE_TEXTS: Readonly<Record<string, string>> = {
  'leaf-items-done-over-counted': 'التقدّم = الأعمال الطرفية المنجزة ÷ الأعمال الطرفية المحتسبة.',
};

/** `ProgressInfo.rule` may arrive as a server code; text that is not a known code is shown as is. */
export function progressRuleText(rule: string): string {
  return PROGRESS_RULE_TEXTS[rule] ?? rule;
}

/** Open work still assigned to a member who was just removed (data is left intact). */
export interface MemberWarning {
  readonly userId: string;
  readonly userName: string;
  readonly refs: readonly string[];
  readonly message: string;
}

/** Response of the members action: the project plus non-blocking warnings. */
export interface ProjectMembersResult extends ProjectSummary {
  readonly warnings?: readonly MemberWarning[];
}

/** One-time result of rotating a repository webhook secret: shown once, never stored in clear on the client. */
export interface RotatedSecret {
  readonly repositoryId: string;
  readonly secret: string;
}

/** Starred projects first, each group keeping its order (lists without a sort of their own, project pickers). */
export function favoritesFirst<T extends { readonly isFavorite: boolean }>(items: readonly T[]): readonly T[] {
  return [...items.filter((p) => p.isFavorite), ...items.filter((p) => !p.isFavorite)];
}
