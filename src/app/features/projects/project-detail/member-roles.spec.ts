import { describe, expect, it } from 'vitest';
import { Department } from '@domain/departments/department.models';
import { Role } from '@domain/users/user.models';
import { departmentChoices, extraRoleChoices, membersVia, sameIds, withExtraRoles, withMainRole } from './member-roles';

const role = (id: string): Role => ({ id, key: id, name: id, description: '', scope: 'project', permissions: [], denied: [], builtIn: false, version: 1, createdAt: '', updatedAt: '' });
const dept = (id: string, name: string, active = true): Department => ({ id, name, description: '', active, isDefault: false, version: 1, createdAt: '', updatedAt: '' });

describe('project member roles and departments', () => {
  it('offers every project role but the main one as an extra role', () => {
    expect(extraRoleChoices([role('a'), role('b'), role('c')], 'b').map((r) => r.id)).toEqual(['a', 'c']);
  });

  it('drops the new main role from the extra roles', () => {
    expect(withMainRole({ userId: 'u', roleId: 'a', extraRoleIds: ['b', 'c'] }, 'b')).toEqual({ userId: 'u', roleId: 'b', extraRoleIds: ['c'] });
    expect(withMainRole({ userId: 'u', roleId: 'a' }, 'b')).toEqual({ userId: 'u', roleId: 'b', extraRoleIds: [] });
  });

  it('keeps chosen extra roles unique and without the main role', () => {
    expect(withExtraRoles({ userId: 'u', roleId: 'a' }, ['b', 'a', 'b'])).toEqual({ userId: 'u', roleId: 'a', extraRoleIds: ['b'] });
  });

  it('compares id lists regardless of order', () => {
    expect(sameIds(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameIds(['a'], ['a', 'b'])).toBe(false);
    expect(sameIds(undefined, [])).toBe(true);
  });

  it('offers active departments that are not members yet, by name', () => {
    const list = [dept('d2', 'ب'), dept('d1', 'أ'), dept('d3', 'ج', false)];
    expect(departmentChoices(list, [{ departmentId: 'd2', roleId: 'r' }]).map((d) => d.id)).toEqual(['d1']);
  });

  it('counts the members a department brought, the owner excepted', () => {
    const members = [
      { userId: 'owner', roleId: 'r', viaDepartmentId: 'd1' },
      { userId: 'u1', roleId: 'r', viaDepartmentId: 'd1' },
      { userId: 'u2', roleId: 'r', viaDepartmentId: null },
    ];
    expect(membersVia(members, 'd1', 'owner')).toBe(1);
  });
});
