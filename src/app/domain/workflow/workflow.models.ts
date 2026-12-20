import { PermissionKey } from '@core/auth/permissions';
import { Entity } from '@core/models/entity.model';

/** Stable reporting categories; display names may change freely (FR-WF-03). */
export type StatusCategory = 'not-started' | 'active' | 'blocked' | 'done' | 'cancelled';

export const STATUS_CATEGORIES: readonly StatusCategory[] = ['not-started', 'active', 'blocked', 'done', 'cancelled'];

export const STATUS_CATEGORY_LABELS: Record<StatusCategory, string> = {
  'not-started': 'لم يبدأ',
  active: 'نشط',
  blocked: 'محجوب',
  done: 'منجز',
  cancelled: 'ملغى',
};

export type StatusScope = 'project' | 'work-item';

export interface Status extends Entity {
  /** Immutable internal key — history and integrations reference this, never the name. */
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly color: string;
  readonly category: StatusCategory;
  readonly scope: StatusScope;
  readonly order: number;
  readonly active: boolean;
  /** Work-item statuses: the «نسبة الإنجاز» a work item takes in this status when the progress mode is `status`. */
  readonly progressPercent?: number | null;
}

export interface Transition {
  readonly fromStatusId: string;
  readonly toStatusId: string;
  /** Extra permission beyond `workflow.transition`, if any. */
  readonly permission?: PermissionKey;
  readonly requiresAssignee?: boolean;
  readonly requiresApproval?: boolean;
  /** Reject when an open "blocks" dependency exists (FR-REL-08). */
  readonly blockedByOpenDependencies?: boolean;
  /**
   * Who may take this transition (R12): the user needs one of these project roles and its condition must hold. Empty or absent = open
   * to anyone with `workflow.transition`. A system-wide `workflow.transition` holder is never restricted.
   */
  readonly rules?: readonly TransitionRule[];
}

/** `author`: the user wrote the work item; `assignee`: the user is one of its assignees. */
export type TransitionRuleWhen = 'always' | 'author' | 'assignee';

export const TRANSITION_RULE_WHENS: readonly TransitionRuleWhen[] = ['always', 'author', 'assignee'];

export const TRANSITION_RULE_WHEN_LABELS: Readonly<Record<TransitionRuleWhen, string>> = {
  always: 'دائماً',
  author: 'إذا كان الكاتب',
  assignee: 'إذا كان من المكلّفين',
};

export interface TransitionRule {
  readonly roleId: string;
  readonly when: TransitionRuleWhen;
}

/** Problems of a rule list being edited: a missing role, or the same role and condition twice. Keyed by row index. */
export function transitionRuleProblems(rules: readonly { readonly roleId: string; readonly when: TransitionRuleWhen }[]): Readonly<Record<number, string>> {
  const out: Record<number, string> = {};
  const seen = new Set<string>();
  rules.forEach((r, i) => {
    if (!r.roleId) {
      out[i] = 'اختر الدور';
      return;
    }
    const key = `${r.roleId}|${r.when}`;
    if (seen.has(key)) out[i] = 'القاعدة مكررة';
    seen.add(key);
  });
  return out;
}

/**
 * The transitions the user may take on one work item: when the server sent `allowedToStatusIds` (R13) only those targets stay,
 * otherwise (an older answer) the list is left to the client checks as before.
 */
export function allowedTransitions<T extends { readonly toStatusId: string }>(transitions: readonly T[], allowedToStatusIds: readonly string[] | null | undefined): readonly T[] {
  if (!allowedToStatusIds) return transitions;
  const allowed = new Set(allowedToStatusIds);
  return transitions.filter((t) => allowed.has(t.toStatusId));
}

export interface Workflow extends Entity {
  readonly key: string;
  readonly name: string;
  readonly scope: StatusScope;
  readonly statusIds: readonly string[];
  readonly initialStatusId: string;
  readonly transitions: readonly Transition[];
}

/** One executed status change of a work item or project (FR-WF-08, TSK-08). */
export interface TransitionRecord extends Entity {
  readonly subjectType: 'workItem' | 'project';
  readonly itemId: string;
  readonly projectId: string;
  readonly fromStatusId: string;
  readonly toStatusId: string;
  readonly fromName: string;
  readonly toName: string;
  readonly actorId: string;
  readonly comment: string | null;
  readonly at: string;
}

export interface CloseRequest {
  /** Required only when several Done targets exist from the current status. */
  readonly toStatusId?: string;
  readonly comment?: string;
  readonly version: number;
}

export interface ReopenRequest {
  readonly toStatusId?: string;
  /** Mandatory: a reopen must be explained. */
  readonly comment: string;
  readonly version: number;
}

export interface TransitionRequest {
  readonly toStatusId: string;
  readonly comment?: string;
  readonly version: number;
}
