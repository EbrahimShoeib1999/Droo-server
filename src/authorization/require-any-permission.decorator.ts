import { SetMetadata } from "@nestjs/common";

export const PERMISSION_ANY_KEY = "permissionsAny";

/** Requires any ONE of the listed permissions (as opposed to @RequirePermission
 * which requires all of them). The guard still enforces every other rule. */
export const RequireAnyPermission = (...permissions: string[]) =>
  SetMetadata(PERMISSION_ANY_KEY, permissions);
