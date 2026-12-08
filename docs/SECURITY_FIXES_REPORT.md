# Security Fixes Report — Droo-server

**Date**: 2026-12-06
**Scope**: `Droo-server` backend only. Frontend (`New-Droo`) untouched.
**Safety**: No DB migration applied; no `prisma migrate deploy`/`db push`/seed/reset; no production DB access; no deploy; no commit/push; no secrets printed.

> **Related**: the Phase 1.2 independent review findings (F-01..F-09) and their Phase 1.3 remediation/evidence are tracked in `../../docs/PHASE_1_2_SECURITY_REVIEW_FINDINGS.md` (see "Phase 1.3 Remediation Log").

## Summary

All five handover priorities were implemented and verified. One item (entitlement guards) is blocked on a product/data decision (module provisioning) and is documented rather than force-applied (which would fail-closed and break the modules).

| Priority | Classification |
|---|---|
| 1. Tenant isolation (notifications/meetings) | **A. Fixed and Verified** |
| 2. Facilities PATCH validation | **A. Fixed and Verified** |
| 3. Entitlements + DTO completeness | **A** (DTO completeness) / **D** (entitlement guards blocked) |
| 4. WebSocket security | **A. Fixed and Verified** |
| 5. S3 storage key security | **A. Fixed and Verified** |

## Findings, root cause, fix, tests

### 1. Tenant isolation — Notifications & Meetings (HIGH)
- **Root cause**: Controllers used only `JwtAuthGuard`. A Platform Admin JWT carries `companyId: undefined` (`jwt.strategy.ts`), so `undefined` reached Prisma `where` and silently removed the tenant filter (cross-tenant read).
- **Fix**:
  - `src/notifications/notifications.controller.ts`, `src/meetings/meetings.controller.ts`: `@UseGuards(JwtAuthGuard, PermissionsGuard)`. `PermissionsGuard` resolves the authoritative active membership and rejects users without one (Platform Admins get 403 — no unrestricted access).
  - `src/notifications/notifications.service.ts`, `src/meetings/meetings.service.ts`: added `assertCompany()` that throws `ForbiddenException` when `companyId` is falsy, so an undefined tenant can never drop the filter.
- **Tests**: `src/security/tenant-isolation.spec.ts` — guard metadata present; services throw and never query Prisma on undefined `companyId`.

### 2. Facilities PATCH validation (HIGH)
- **Root cause**: `PATCH /facilities/:id` used `@Body() dto: Record<string, any>`, bypassing `ValidationPipe` (`whitelist`/`forbidNonWhitelisted`).
- **Fix**: `src/facilities/facilities.controller.ts` — added `UpdateFacilityBody` (optional `name`, `status` enum, `location`, `notes`) and completed `CreateFacilityBody` (`status`, `notes`). Exports DTOs for testing.
- **Tests**: `src/facilities/facilities-validation.spec.ts` — valid partial update accepted; unknown fields rejected; invalid status rejected; create accepts optional fields; unknown create fields rejected.

### 3. Entitlements & DTO completeness (MEDIUM)
- **DTO completeness (Fixed)**: Completed DTOs so `forbidNonWhitelisted` no longer rejects legitimate service-supported fields:
  - `src/real-estate/real-estate.controller.ts`: `country`, `totalArea`, `floors`, `ownerType`, `tenantPhone`, `checklist`.
  - `src/agency/agency.controller.ts`: `objective`, `startDate`, `endDate`, `notes`, `ownerUserId`, expense `currency`, deliverable `status`/`dueDate`/`assigneeId`/`url`/`notes`.
- **Custom-module record validation (Fixed)**: `src/custom-modules/custom-modules.service.ts` — `validateRecordData()` enforces required fields, primitive types, and rejects unknown fields on create/update.
- **Entitlement guards (Blocked — D)**: `EntitlementGuard`/`@RequireModule` were **not** added to RealEstate/Facilities/Agency/CustomModules. Reason: module keys are provisioned dynamically by platform admins (no seeded plan entitlement); `hasModuleAccess()` fails closed, so enabling now would 403 all requests and break the modules. Requires provisioning `ModuleCatalog` + `PlanEntitlement` (product/data decision) before enabling.

### 4. WebSocket security (MEDIUM)
- **Root cause**: Upgrade verified JWT signature/expiry only (no DB re-check of `User.deletedAt`/`CompanyMembership.status`); `chat:typing` broadcast to the whole company without membership checks.
- **Fix**: `src/chat/realtime-gateway.service.ts`:
  - On upgrade, re-check DB: user exists & `deletedAt` null; membership `ACTIVE` and `companyId` matches token.
  - Typing events now verify the conversation belongs to the client's company and the sender is a participant, then broadcast only to conversation participants (`emitToUsers`).
  - JWTs are never logged (only generic error messages).
- **Tests**: `src/chat/realtime-gateway.security.spec.ts` — ignores cross-tenant conversation; no broadcast when sender not a participant; broadcasts only to participants when a member.

### 5. S3 storage key security (MEDIUM)
- **Root cause**: `normalizeKey` stripped leading `/` before removing `..`, leaving a leading slash and allowing traversal.
- **Fix**: `src/storage/s3-storage.adapter.ts` — `normalizeKey` now decodes (catches `%2e%2e`), rejects absolute paths, `.`/`..`/empty segments, backslashes and null bytes; preserves legitimate nested keys.
- **Tests**: `src/storage/s3-storage.adapter.spec.ts` — rejects `../`, encoded traversal, absolute, repeated slashes, `./`, backslash, empty; accepts valid nested keys.

## Verification results
- `npx prisma validate`: **PASS** (schema valid).
- `npm run typecheck`: **PASS** (0 errors).
- `npm test`: **21 suites / 244 tests PASS** (was 18/218; +3 suites, +26 tests).
- `npm run build` + `npm run check:esm`: **PASS** (6/6 ESM checks).
- `node scripts/smoke-serverless.mjs`: not re-run this session (unchanged path); previously 7/7.

## Modified files
- `src/notifications/notifications.controller.ts`, `src/notifications/notifications.service.ts`
- `src/meetings/meetings.controller.ts`, `src/meetings/meetings.service.ts`
- `src/facilities/facilities.controller.ts`
- `src/real-estate/real-estate.controller.ts`
- `src/agency/agency.controller.ts`
- `src/custom-modules/custom-modules.service.ts`
- `src/chat/realtime-gateway.service.ts`
- `src/storage/s3-storage.adapter.ts`
- Added tests: `src/security/tenant-isolation.spec.ts`, `src/facilities/facilities-validation.spec.ts`, `src/chat/realtime-gateway.security.spec.ts`; extended `src/storage/s3-storage.adapter.spec.ts`
- Docs: `docs/POST_IMPLEMENTATION_AUDIT.md` (updated), `docs/SECURITY_FIXES_REPORT.md` (new)

## Remaining security risks
- Entitlement enforcement for the new verticals is not active until module keys are provisioned (documented blocker).
- `forgot-password` email delivery not wired (external SMTP).
- S3 adapter verified with mocked `fetch` only (no live S3/R2).
- Live DB integration/E2E for the 29 new tables blocked until the additive migration is deployed to `neondb`.

## External integration blockers
- SMTP provider/credentials for password reset.
- S3/R2/MinIO test credentials for live adapter verification.
- Neon `neondb` migration deployment (restricted here).

## Migration status
- `prisma/migrations/20261206160000_communication_rem_fm_agency_custom` — **UNAPPLIED**. No `migrate deploy`/`db push`/seed/reset executed.

## Modules still requiring database verification
- Communication/Realtime (chat), Real-Estate (rem_*), Facilities (fm_*), Agency (mkt_*), Custom Modules (custom_module*) — all depend on the unapplied additive migration for live DB verification.