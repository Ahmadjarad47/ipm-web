import { inject, Injectable } from '@angular/core';
import { FieldChange, SubjectType } from '@domain/activity/activity.models';
import { APPROVAL_STATUS_LABELS, ApprovalStatus } from '@domain/approvals/approval.models';
import { DepartmentLookup } from '@domain/departments/department.api';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { PluralForms, pluralAr } from './plural-ar';

/** Arabic labels of the field keys that appear in audit `changes`; unknown keys are shown as-is. */
export const AUDIT_FIELD_LABELS: Readonly<Record<string, string>> = {
  title: 'العنوان', name: 'الاسم', description: 'الوصف', status: 'الحالة', statusId: 'الحالة', type: 'النوع', typeId: 'النوع',
  priority: 'الأولوية', assigneeIds: 'المكلّفون', assignees: 'المكلّفون', parent: 'العمل الأب', parentId: 'العمل الأب',
  startDate: 'تاريخ البدء', dueDate: 'تاريخ الاستحقاق', endDate: 'تاريخ الانتهاء', archived: 'مؤرشف', progress: 'التقدم',
  children: 'الأعمال الفرعية', reason: 'السبب', approval: 'الموافقة', score: 'التقييم', username: 'اسم المستخدم',
  members: 'الأعضاء', ownerId: 'المالك', managerId: 'المدير', projectId: 'المشروع', body: 'النص', active: 'مفعّل',
  email: 'البريد الإلكتروني', role: 'الدور', roles: 'الأدوار', transitions: 'الانتقالات',
  departmentId: 'القسم', userId: 'الموظف', workItemId: 'العمل', isActive: 'مفعّل', isDefault: 'القسم الافتراضي',
  decisions: 'القرارات', currentStage: 'المرحلة الحالية',
  assignedAt: 'تاريخ التكليف', assignedBy: 'كلّفه', unassignedAt: 'تاريخ إنهاء التكليف', unassignedBy: 'أنهى التكليف',
};

/** The noun counted for a list value, by field name; the first match wins. */
const LIST_NOUNS: readonly (readonly [RegExp, PluralForms])[] = [
  [/transition/i, { one: 'انتقال واحد', two: 'انتقالان', few: 'انتقالات', many: 'انتقالًا', zero: 'بدون انتقالات' }],
  [/decision/i, { one: 'قرار واحد', two: 'قراران', few: 'قرارات', many: 'قرارًا', zero: '—' }],
  [/role/i, { one: 'دور واحد', two: 'دوران', few: 'أدوار', many: 'دورًا', zero: '—' }],
  [/member/i, { one: 'عضو واحد', two: 'عضوان', few: 'أعضاء', many: 'عضوًا', zero: '—' }],
  [/assignee/i, { one: 'مكلّف واحد', two: 'مكلّفان', few: 'مكلّفين', many: 'مكلّفًا', zero: '—' }],
  [/department/i, { one: 'قسم واحد', two: 'قسمان', few: 'أقسام', many: 'قسمًا', zero: '—' }],
  [/stage/i, { one: 'مرحلة واحدة', two: 'مرحلتان', few: 'مراحل', many: 'مرحلة', zero: '—' }],
];
const ITEMS: PluralForms = { one: 'عنصر واحد', two: 'عنصران', few: 'عناصر', many: 'عنصرًا', zero: '—' };

/** Summarises a structured (JSON array/object) value so raw JSON never reaches the screen. */
function summarizeStructured(field: string, value: string): string | null {
  const text = value.trim();
  if (text[0] !== '[' && text[0] !== '{') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (Array.isArray(parsed)) return pluralAr(parsed.length, LIST_NOUNS.find(([re]) => re.test(field))?.[1] ?? ITEMS);
  return 'تفاصيل متعددة';
}

export type IdKind = 'status' | 'type' | 'user' | 'project' | 'department';

export function idKindOf(field: string): IdKind | null {
  if (/status/i.test(field)) return 'status';
  if (/^type|typeid$/i.test(field)) return 'type';
  if (/departmentid$/i.test(field)) return 'department';
  if (/assignee|assignedby|owner|manager|member|user|actor|author|approver/i.test(field)) return 'user';
  if (/project/i.test(field)) return 'project';
  return null;
}

export type IdResolver = (kind: IdKind, id: string) => string | undefined;

export function fieldLabel(field: string): string {
  return AUDIT_FIELD_LABELS[field] ?? field;
}

/** The backend's `ApprovalStatus` enum order: audit rows carry the number. */
const APPROVAL_STATUS_ORDER: readonly ApprovalStatus[] = ['pending-approval', 'approved', 'rejected', 'returned', 'superseded'];

/** Display text for one side of a change: ids become names when a resolver knows them. */
export function formatChangeValue(field: string, value: string | null, resolve: IdResolver, subjectType?: SubjectType): string {
  if (value === null || value === '') return '—';
  if (subjectType === 'approval') {
    const status = field === 'status' ? APPROVAL_STATUS_ORDER[Number(value)] : undefined;
    if (status) return APPROVAL_STATUS_LABELS[status];
    // Stages count from 1; 0 means no stage is open any more.
    if (field === 'currentStage' && value === '0') return '—';
  }
  if (value === 'true') return 'نعم';
  if (value === 'false') return 'لا';
  const structured = summarizeStructured(field, value);
  if (structured !== null) return structured;
  const kind = idKindOf(field);
  if (!kind) return value;
  return value
    .split(',')
    .map((part) => {
      const id = part.trim();
      return resolve(kind, id) ?? id;
    })
    .join('، ');
}

export function subjectLink(type: SubjectType, id: string): string | null {
  switch (type) {
    case 'project': return `/projects/${id}`;
    case 'workItem': return `/work-items/${id}`;
    case 'approval': return `/approvals/${id}`;
    case 'department': return `/departments/${id}`;
    default: return null;
  }
}

/** Formats audit field changes for display (shared by the dashboard feed, the activity log and the audit dialog). */
@Injectable({ providedIn: 'root' })
export class AuditFormatter {
  private readonly statuses = inject(StatusLookup);
  private readonly types = inject(WorkItemTypeLookup);
  private readonly users = inject(UserLookup);
  private readonly projects = inject(ProjectLookup);
  private readonly departments = inject(DepartmentLookup);

  private readonly resolve: IdResolver = (kind, id) => {
    switch (kind) {
      case 'status': return this.statuses.get(id)?.name;
      case 'type': return this.types.get(id)?.name;
      case 'user': return this.users.get(id)?.name;
      case 'project': return this.projects.get(id)?.name;
      case 'department': return this.departments.get(id)?.name;
    }
  };

  field(field: string): string {
    return fieldLabel(field);
  }

  value(change: FieldChange, side: 'from' | 'to', subjectType?: SubjectType): string {
    return formatChangeValue(change.field, change[side], this.resolve, subjectType);
  }
}
