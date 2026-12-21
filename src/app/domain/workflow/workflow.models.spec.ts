import { describe, expect, it } from 'vitest';
import { allowedTransitions, transitionRuleProblems } from './workflow.models';

describe('workflow role rules', () => {
  it('flags a rule without a role and a repeated rule', () => {
    expect(transitionRuleProblems([{ roleId: 'r1', when: 'always' }, { roleId: 'r1', when: 'author' }])).toEqual({});
    expect(transitionRuleProblems([{ roleId: '', when: 'always' }])).toEqual({ 0: 'اختر الدور' });
    expect(transitionRuleProblems([{ roleId: 'r1', when: 'assignee' }, { roleId: 'r1', when: 'assignee' }])).toEqual({ 1: 'القاعدة مكررة' });
  });

  it('keeps only the targets the server allows, and everything when it did not say', () => {
    const list = [{ toStatusId: 's1' }, { toStatusId: 's2' }];
    expect(allowedTransitions(list, ['s2'])).toEqual([{ toStatusId: 's2' }]);
    expect(allowedTransitions(list, [])).toEqual([]);
    expect(allowedTransitions(list, null)).toEqual(list);
    expect(allowedTransitions(list, undefined)).toEqual(list);
  });
});
