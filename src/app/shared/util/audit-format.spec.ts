import { describe, expect, it } from 'vitest';
import { fieldLabel, formatChangeValue, idKindOf, subjectLink } from './audit-format';

describe('audit-format', () => {
  const resolve = (kind: string, id: string): string | undefined => (kind === 'user' && id === 'u1' ? 'سارة' : undefined);

  it('translates known fields and keeps unknown ones', () => {
    expect(fieldLabel('dueDate')).toBe('تاريخ الاستحقاق');
    expect(fieldLabel('custom_x')).toBe('custom_x');
  });

  it('resolves ids to names, lists included, and falls back to the raw id', () => {
    expect(formatChangeValue('assigneeIds', 'u1,u9', resolve)).toBe('سارة، u9');
    expect(formatChangeValue('title', 'u1', resolve)).toBe('u1');
    expect(formatChangeValue('title', null, resolve)).toBe('—');
    expect(formatChangeValue('archived', 'true', resolve)).toBe('نعم');
  });

  it('names departments, and tells their ids from user ids', () => {
    expect(idKindOf('departmentId')).toBe('department');
    expect(idKindOf('userId')).toBe('user');
    expect(idKindOf('unassignedBy')).toBe('user');
    expect(idKindOf('unassignedAt')).toBeNull();
    expect(formatChangeValue('departmentId', 'd1', (kind) => (kind === 'department' ? 'الجودة' : undefined))).toBe('الجودة');
    for (const field of ['departmentId', 'userId', 'assignedAt', 'unassignedAt', 'unassignedBy', 'isActive']) {
      expect(fieldLabel(field)).not.toBe(field);
    }
  });

  it('counts approval decisions as decisions', () => {
    expect(fieldLabel('decisions')).toBe('القرارات');
    expect(fieldLabel('currentStage')).toBe('المرحلة الحالية');
    expect(formatChangeValue('decisions', '[]', resolve)).toBe('—');
    expect(formatChangeValue('decisions', '[{}]', resolve)).toBe('قرار واحد');
    expect(formatChangeValue('decisions', '[{},{}]', resolve)).toBe('قراران');
  });

  it('counts lists with the noun of the field', () => {
    expect(formatChangeValue('transitions', '[{}]', resolve)).toBe('انتقال واحد');
    expect(formatChangeValue('roles', '[1,2,3]', resolve)).toBe('3 أدوار');
    expect(formatChangeValue('members', '[1,2]', resolve)).toBe('عضوان');
    expect(formatChangeValue('workingDays', '[1,2,3]', resolve)).toBe('3 عناصر');
  });

  it('names approval statuses and the closed stage, for approval requests only', () => {
    expect(formatChangeValue('status', '0', resolve, 'approval')).toBe('بانتظار الموافقة');
    expect(formatChangeValue('status', '1', resolve, 'approval')).toBe('معتمد');
    expect(formatChangeValue('status', '9', resolve, 'approval')).toBe('9');
    expect(formatChangeValue('status', '1', resolve, 'project')).toBe('1');
    expect(formatChangeValue('currentStage', '0', resolve, 'approval')).toBe('—');
    expect(formatChangeValue('currentStage', '2', resolve, 'approval')).toBe('2');
  });

  it('infers id kinds and subject links', () => {
    expect(idKindOf('statusId')).toBe('status');
    expect(idKindOf('title')).toBeNull();
    expect(subjectLink('workItem', 'w1')).toBe('/work-items/w1');
    expect(subjectLink('department', 'd1')).toBe('/departments/d1');
    expect(subjectLink('role', 'r1')).toBeNull();
  });
});
