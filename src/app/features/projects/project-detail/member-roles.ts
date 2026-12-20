import { Department } from '@domain/departments/department.models';
import { ProjectDepartment, ProjectMember } from '@domain/projects/project.models';
import { Role } from '@domain/users/user.models';

/** Roles that may be added on top of a member's main role: project roles other than the main one (R11). */
export function extraRoleChoices(projectRoles: readonly Role[], mainRoleId: string): readonly Role[] {
  return projectRoles.filter((r) => r.id !== mainRoleId);
}

/** A new main role drops itself from the extra roles (the server refuses a role twice). */
export function withMainRole(member: ProjectMember, roleId: string): ProjectMember {
  return { ...member, roleId, extraRoleIds: (member.extraRoleIds ?? []).filter((id) => id !== roleId) };
}

/** The extra roles as chosen: no duplicates, never the main role. */
export function withExtraRoles(member: ProjectMember, extraRoleIds: readonly string[]): ProjectMember {
  return { ...member, extraRoleIds: [...new Set(extraRoleIds)].filter((id) => id !== member.roleId) };
}

/** Same ids regardless of order. */
export function sameIds(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const x = [...(a ?? [])].sort();
  const y = [...(b ?? [])].sort();
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

/** Departments that can still be added: active ones that are not members already. */
export function departmentChoices(departments: readonly Department[], linked: readonly ProjectDepartment[]): readonly Department[] {
  const taken = new Set(linked.map((d) => d.departmentId));
  return departments.filter((d) => d.active && !taken.has(d.id)).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

/** How many current members came through a department (they leave with it, except the owner, R9). */
export function membersVia(members: readonly ProjectMember[], departmentId: string, ownerId: string): number {
  return members.filter((m) => m.viaDepartmentId === departmentId && m.userId !== ownerId).length;
}
