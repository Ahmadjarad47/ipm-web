import { describe, expect, it } from 'vitest';
import { ageText, approvalValueText, bulkHeadline, diffRows, slaState, slaText, summarizeBulk, validateDelegation } from './approval-logic';

const NOW = Date.parse('2026-11-18T12:00:00Z');

describe('approval-logic', () => {
  it('formats age in Arabic', () => {
    expect(ageText('2026-11-18T11:40:00Z', NOW)).toBe('منذ أقل من ساعة');
    expect(ageText('2026-11-15T12:00:00Z', NOW)).toBe('منذ 3 أيام');
    expect(ageText('2026-11-16T12:00:00Z', NOW)).toBe('منذ يومان');
  });

  it('classifies SLA state', () => {
    expect(slaState(null, true, NOW)).toBe('none');
    expect(slaState('2026-11-18T11:00:00Z', false, NOW)).toBe('none');
    expect(slaState('2026-11-18T11:00:00Z', true, NOW)).toBe('overdue');
    expect(slaState('2026-11-18T14:00:00Z', true, NOW)).toBe('soon');
    expect(slaState('2026-11-20T14:00:00Z', true, NOW)).toBe('ok');
    expect(slaText('2026-11-18T08:00:00Z', true, NOW)).toContain('تأخّر');
  });

  it('aggregates bulk results with reasons', () => {
    const s = summarizeBulk([
      { id: 'a', ok: true, message: null },
      { id: 'b', ok: false, message: 'ليست لك صلاحية' },
      { id: 'c', ok: false, message: null },
    ]);
    expect(s.okIds).toEqual(['a']);
    expect(s.failed.map((f) => f.id)).toEqual(['b', 'c']);
    expect(s.failed[0].message).toBe('ليست لك صلاحية');
    expect(s.failed[1].message).not.toBe('');
    expect(bulkHeadline(s)).toContain('1');
    expect(bulkHeadline(summarizeBulk([]))).toBe('لم يُحدَّد أي طلب.');
  });

  it('builds a before/after diff', () => {
    const rows = diffRows({ title: 'قديم', dueDate: '2026-01-01' }, { title: 'جديد', dueDate: '2026-01-01' }, (f) => f);
    expect(rows[0]).toMatchObject({ before: 'قديم', after: 'جديد', changed: true });
    expect(rows[1].changed).toBe(false);
  });

  it('shows names and formatted dates instead of ids and ISO strings', () => {
    const lookups = { userName: (id: string) => (id === 'u1' ? 'سارة' : undefined), typeName: () => undefined, date: () => '1 مايو 2026' };
    expect(approvalValueText('ownerId', 'u1', 'before', lookups)).toBe('سارة');
    expect(approvalValueText('ownerId', 'خالد', 'before', lookups)).toBe('خالد');
    expect(approvalValueText('ownerId', 'u9', 'after', lookups)).toBe('—');
    expect(approvalValueText('endDate', '2026-05-01', 'before', lookups)).toBe('1 مايو 2026');
    expect(approvalValueText('name', '2026-05-01', 'before', lookups)).toBe('2026-05-01');
    expect(approvalValueText('dueDate', null, 'before', lookups)).toBe('—');
  });

  it('never shows a raw id', () => {
    const a = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
    const b = '9b2d7c1a-0000-4000-8000-0305e82c3302';
    const lookups = { userName: () => undefined, typeName: () => undefined, date: (iso: string) => iso };
    for (const field of ['ownerId', 'assigneeIds', 'typeId', 'parentId']) expect(approvalValueText(field, a, 'before', lookups)).toBe('—');
    expect(approvalValueText('members', `${a}:${b},${b}:${a}`, 'before', lookups)).toBe('عضوان');
    expect(approvalValueText('relations', `${a}:${a}>${b}`, 'after', lookups)).toBe('رابط واحد');
    const display = (f: string, v: string | number | null | undefined, side: 'before' | 'after') => approvalValueText(f, v, side, lookups);
    expect(diffRows({ parentId: a }, { parentId: b }, (f) => f, display)[0].changed).toBe(true);
    expect(diffRows({ parentId: a }, { parentId: a }, (f) => f, display)[0].changed).toBe(false);
  });

  it('validates delegations', () => {
    const base = { fromUserId: 'u1', toUserId: 'u2', from: '2026-12-01', to: '2026-12-10', reason: 'إجازة' };
    expect(validateDelegation(base)).toEqual({});
    expect(validateDelegation({ ...base, toUserId: 'u1' })['toUserId']).toBeTruthy();
    expect(validateDelegation({ ...base, to: '2026-11-01' })['to']).toBeTruthy();
    expect(validateDelegation({ ...base, to: '2027-06-01' })['to']).toContain('90');
    expect(validateDelegation({ ...base, reason: ' ' })['reason']).toBeTruthy();
  });
});
