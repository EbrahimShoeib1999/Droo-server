# API Permissions & Multi-Tenancy

## Server-Side Context
1. `JwtAuthGuard` validates the Bearer JWT and attaches `req.user` (`userId`, `email`, `role`, `companyId`, `isPlatformAdmin`).
2. `PermissionsGuard` checks `@RequirePermission("<atom>")` against `ROLE_GRANTS` in `src/permissions/manifest.ts` (70 permission atoms across 7 roles: `platform_admin`, `super_admin`, `admin`, `manager`, `global_hr_manager`, `employee`, `viewer`).
3. Platform Admin routes (`/api/v1/platform/*`) require `isPlatformAdmin === true` and platform RBAC permissions.
4. Tenant routes always scope queries by `req.user.companyId` — client-supplied `companyId` or `actorId` is ignored or rejected.

## Status Codes
- `401 Unauthorized` — Missing, expired, or invalid JWT.
- `403 Forbidden` — Authenticated user lacks required permission atom, active company membership, or resource ownership.
