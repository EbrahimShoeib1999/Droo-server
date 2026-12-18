/**
 * Granular Platform RBAC — permission catalog + role → permissions mapping.
 * Enforced server-side by PlatformPermissionGuard. The frontend only mirrors
 * these for UX; the server is the source of truth.
 */

export const PLATFORM_PERMISSIONS = [
  "companies.read",
  "companies.write",
  "users.read",
  "users.write",
  "plans.read",
  "plans.write",
  "subscriptions.read",
  "subscriptions.write",
  "modules.read",
  "modules.write",
  "overrides.read",
  "overrides.write",
  "billing.read",
  "billing.write",
  "audit.read",
  "staff.manage",
  "sessions.revoke",
  "impersonation.start",
  "health.read",
  "operations.manage",
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const PLATFORM_ROLES = [
  "SUPER_ADMIN",
  "PLATFORM_ADMIN",
  "AUDITOR",
  "SUPPORT",
  "BILLING_ADMIN",
  "OPERATIONS_ADMIN",
] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

const ALL: PlatformPermission[] = [...PLATFORM_PERMISSIONS];

export const ROLE_PERMISSIONS: Record<PlatformRole, PlatformPermission[]> = {
  SUPER_ADMIN: ALL,
  PLATFORM_ADMIN: [...ALL],
  BILLING_ADMIN: ["companies.read", "users.read", "plans.read", "plans.write", "subscriptions.read", "subscriptions.write", "billing.read", "billing.write", "overrides.read", "modules.read", "audit.read", "health.read"],
  OPERATIONS_ADMIN: ["companies.read", "users.read", "modules.read", "modules.write", "overrides.read", "overrides.write", "health.read", "operations.manage", "sessions.revoke", "audit.read", "subscriptions.read"],
  SUPPORT: ["companies.read", "users.read", "users.write", "subscriptions.read", "modules.read", "overrides.read", "impersonation.start", "sessions.revoke", "health.read"],
  AUDITOR: ["companies.read", "users.read", "plans.read", "subscriptions.read", "modules.read", "overrides.read", "billing.read", "audit.read", "health.read"],
};

/** Resolve the effective role for a request user (falls back to isPlatformAdmin). */
export function resolvePlatformRole(user: { platformRole?: string | null; isPlatformAdmin?: boolean }): PlatformRole | null {
  if (user.platformRole && (PLATFORM_ROLES as readonly string[]).includes(user.platformRole)) {
    return user.platformRole as PlatformRole;
  }
  if (user.isPlatformAdmin) return "PLATFORM_ADMIN";
  return null;
}

export function roleHasPermission(role: PlatformRole | null, permission: PlatformPermission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Does this role hold any write permission at all? A read-only role (AUDITOR)
 *  must never reach a write route, even one that forgot to declare which
 *  permission it needs. */
export function roleHasAnyWrite(role: PlatformRole | null): boolean {
  if (!role) return false;
  return (ROLE_PERMISSIONS[role] ?? []).some(
    (permission) =>
      permission.endsWith(".write") ||
      permission === "staff.manage" ||
      permission === "sessions.revoke" ||
      permission === "impersonation.start" ||
      permission === "operations.manage",
  );
}

/** All permissions for a role (used by the staff/roles UI). */
export function permissionsForRole(role: PlatformRole | null): PlatformPermission[] {
  if (!role) return [];
  return ROLE_PERMISSIONS[role] ?? [];
}
/** One line per platform role, for the roles screen. */
export const ROLE_DESCRIPTIONS: Record<string, string> = {
  OWNER: "المالك: كل صلاحيات المنصة",
  ADMIN: "مدير المنصة: إدارة الشركات والمستخدمين والإعدادات",
  SUPPORT: "الدعم: قراءة بيانات الشركات ومساعدة المستخدمين",
  FINANCE: "المالية: الاشتراكات والفواتير والتقارير المالية",
  VIEWER: "مشاهدة: قراءة فقط بدون أي تعديل",
};
