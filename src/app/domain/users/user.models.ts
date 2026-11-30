import { PermissionKey, PermissionScope } from '@core/auth/permissions';
import { Entity } from '@core/models/entity.model';

export interface User extends Entity {
  readonly username: string;
  readonly name: string;
  readonly email: string;
  readonly title: string;
  readonly active: boolean;
  /** Sign-in is blocked for a while after repeated failed attempts; an administrator can lift it. */
  readonly lockedOut?: boolean;
  /** System-scope roles. Project roles live on `ProjectMember`. */
  readonly systemRoleIds: readonly string[];
  /** Direct manager; resolves the `direct_manager` approval position (FR-APR-02). */
  readonly managerId?: string;
  /** The department the user belongs to now; changing it is a transfer. */
  readonly departmentId: string;
}

/** One period a user spent in a department (`GET users/{id}/department-history`). */
export interface DepartmentHistoryEntry {
  readonly departmentId: string;
  readonly departmentName: string;
  readonly from: string;
  /** `null` for the current department. */
  readonly to: string | null;
  readonly changedBy: string | null;
}

export interface Role extends Entity {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly scope: PermissionScope;
  readonly permissions: readonly PermissionKey[];
  readonly denied: readonly PermissionKey[];
  /** Seeded roles cannot be deleted, only edited. */
  readonly builtIn: boolean;
  /** List counters: the roles list carries counts instead of the permission arrays (those come with the single read). */
  readonly permissionCount?: number;
  /** Accounts holding this role as a system role (the server does not count project memberships). */
  readonly userCount?: number;
}
