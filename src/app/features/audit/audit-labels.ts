import { SubjectType } from '@domain/activity/activity.models';

export const SUBJECT_TYPE_LABELS: Readonly<Record<SubjectType, string>> = {
  project: 'مشروع',
  workItem: 'عمل',
  approval: 'موافقة',
  user: 'مستخدم',
  role: 'دور',
  type: 'نوع عمل',
  status: 'حالة',
  relation: 'علاقة',
  git: 'Git',
  department: 'قسم',
};

export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  ui: 'الواجهة',
  api: 'واجهة البرمجة (API)',
  webhook: 'Webhook',
  system: 'النظام',
};
