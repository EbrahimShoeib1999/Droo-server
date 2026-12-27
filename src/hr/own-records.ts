import { ForbiddenException } from "@nestjs/common";

/** Anything that can tell which employee file belongs to a user (AttendanceService). */
export interface EmployeeLookup {
  findEmployeeByUserId(userId: string, companyId: string): Promise<{ id: string } | null>;
}

/** Who may read every employee's leave balances and entitlements. */
export const LEAVE_READERS = ["people.manage_employees", "people.approve_leave"];

export function callerUserId(user: any): string {
  return user?.userId || user?.id || "";
}

export function holdsAny(user: any, ...atoms: string[]): boolean {
  const held: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
  return atoms.some((atom) => held.includes(atom));
}

/**
 * Whose records a list may return, or a write may touch. Holders of one of
 * `atoms` keep the employee they asked for. Everyone else gets their own employee id, a 403 when they ask
 * for a colleague, and `null` (an empty list) when they have no employee file.
 */
export async function readableEmployee(
  user: any,
  atoms: string[],
  employees: EmployeeLookup,
  requestedEmployeeId?: string,
): Promise<{ employeeId?: string } | null> {
  if (holdsAny(user, ...atoms)) return { employeeId: requestedEmployeeId };
  const own = await employees.findEmployeeByUserId(callerUserId(user), user.companyId);
  if (requestedEmployeeId && requestedEmployeeId !== own?.id) {
    throw new ForbiddenException({
      message: "You can only access your own records",
      code: "INSUFFICIENT_PERMISSION",
      missing: atoms,
    });
  }
  return own ? { employeeId: own.id } : null;
}
