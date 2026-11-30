import { UserLookup } from '@domain/users/user.api';
import { AssigneeDepartment } from './department.models';

/**
 * The `assigneeDepartments` to send for the newly added assignees: each one's department as the screen knows it.
 * Pass only the ids being added (unchanged assignees are never re-checked). Someone the lookup does not know is left
 * out, and the server records their current department.
 */
export function assigneeDepartmentsFor(
  addedIds: readonly string[],
  users: Pick<UserLookup, 'get'>,
): AssigneeDepartment[] {
  return [...new Set(addedIds)].flatMap((userId) => {
    const departmentId = users.get(userId)?.departmentId;
    return departmentId ? [{ userId, departmentId }] : [];
  });
}
