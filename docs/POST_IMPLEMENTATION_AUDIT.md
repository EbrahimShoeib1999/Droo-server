# Post-Implementation Security & Integration Audit — Droo-server

**Audit Date**: 2026-12-06  
**Scope**: `Droo-server` backend only (`New-Droo` untouched).  
**Database Safety**: Migration `20261206160000_communication_rem_fm_agency_custom` was **not** applied; no `db push`, reset, or seed was executed.

---

## 1. Confirmed Completed Modules (Existing Core + Verified)
- `HealthModule` (`/api/v1/health`) — verified live (`200 OK`) and via `scripts/smoke-serverless.mjs` (7/7 checks).
- `AuthModule` (core login, register, refresh token rotation, logout, invitations, profile, entitlements) — verified via Jest (`auth.service.spec.ts`, `jwt.strategy.spec.ts`, `auth-password-reset.spec.ts`).
- `UsersModule`, `CompaniesModule`, `BranchesModule`, `SettingsModule`, `AuditModule`, `HrModule`, `CrmModule`, `FinanceModule`, `TasksModule`, `ProjectsModule`, `PlatformModule`, `EntitlementsModule`, `ReconciliationModule` — existing modules verified via `typecheck`, `build`, and 14 existing Jest suites.

---

## 2. Modules with Defects (New / Updated Wave)
1. **`NotificationsModule`** ([src/notifications/notifications.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/notifications/notifications.controller.ts)): Missing `PermissionsGuard` -> `companyId` is `undefined` for Platform Admins without a company membership.
2. **`MeetingsModule`** ([src/meetings/meetings.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/meetings/meetings.controller.ts)): Missing `PermissionsGuard` -> same `companyId === undefined` risk for Platform Admins.
3. **`FacilitiesModule`** ([src/facilities/facilities.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/facilities/facilities.controller.ts)):
   - `PATCH /api/v1/facilities/:id` accepts `Record<string, any>` without a DTO class (`ValidationPipe` cannot whitelist/validate).
   - Missing `EntitlementGuard` + `@RequireModule("facilities")`.
   - Create DTOs omit optional schema fields (`notes`, `status`, `location`, `condition`, `purchaseCost`, `partsCost`, `laborCost`, etc.), causing `400 Bad Request` under `forbidNonWhitelisted: true` if sent.
   - Missing `facilities.delete` endpoints.
4. **`RealEstateModule`** ([src/real-estate/real-estate.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/real-estate/real-estate.controller.ts)):
   - Missing `EntitlementGuard` + `@RequireModule("real_estate")`.
   - Create DTOs omit optional fields read by `RealEstateService` (`country`, `totalArea`, `floors`, `ownerType`, `tenantPhone`, `checklist`, etc.), which fail `forbidNonWhitelisted: true`.
   - Missing `DELETE`/archive, lease termination, deposit deduction/refund, and `real_estate.delete` endpoints.
5. **`AgencyModule`** ([src/agency/agency.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/agency/agency.controller.ts), [src/agency/agency.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/agency/agency.service.ts)):
   - Missing `EntitlementGuard` + `@RequireModule("agency")`.
   - `proposeBudgetRevision()` immediately approves and mutates `budgetAmount` in one step instead of `pending -> approve/reject`.
   - Create DTOs omit `objective`, `startDate`, `endDate`, `notes`, `currency`, `dueDate`, `assigneeId`.
6. **`CustomModulesModule`** ([src/custom-modules/custom-modules.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/custom-modules/custom-modules.controller.ts), [src/custom-modules/custom-modules.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/custom-modules/custom-modules.service.ts)):
   - Missing `EntitlementGuard` + `@RequireModule("custom_modules")`.
   - `createRecord()` does not validate `dto.data` against `CustomModuleDefinition.fields` (required, types, unique).
7. **`ChatModule` / `RealtimeGatewayService`** ([src/chat/realtime-gateway.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/chat/realtime-gateway.service.ts)):
   - WebSocket upgrade verifies JWT signature/expiry only; does not re-check `User.deletedAt` or `CompanyMembership.status` in DB.
   - `chat:typing` event broadcasts to entire `companyId` without checking conversation participation.
8. **`S3StorageAdapter`** ([src/storage/s3-storage.adapter.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/storage/s3-storage.adapter.ts)):
   - `normalizeKey("../crm/c1/file.txt")` strips leading `/` before stripping `..`, leaving a leading `/` (`/crm/c1/file.txt`).
   - No presigned URL generation; untested against live S3/R2.
9. **`AuthModule` (`forgot-password`)** ([src/auth/auth.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/auth/auth.service.ts)):
   - `forgotPassword()` hashes and stores `PasswordResetToken` in DB, then discards `rawToken` — no SMTP/email provider is wired.

---

## 3. Security Findings Classified by Severity

| Severity | Finding | File & Evidence |
|---|---|---|
| **HIGH** | Missing `PermissionsGuard` on `NotificationsController` and `MeetingsController` allows `isPlatformAdmin` users (`companyId: undefined`) to bypass `companyId` Prisma filtering | [notifications.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/notifications/notifications.controller.ts#L38), [meetings.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/meetings/meetings.controller.ts#L106), [jwt.strategy.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/auth/strategies/jwt.strategy.ts#L47-L50) |
| **HIGH** | `PATCH /facilities/:id` uses `@Body() dto: Record<string, any>`, bypassing `ValidationPipe` (`whitelist`/`forbidNonWhitelisted`) | [facilities.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/facilities/facilities.controller.ts#L121-L125) |
| **MEDIUM** | New vertical/chat controllers omit `EntitlementGuard` + `@RequireModule(...)`, allowing tenants without module entitlement to call endpoints if role permission matches | [real-estate.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/real-estate/real-estate.controller.ts), [facilities.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/facilities/facilities.controller.ts), [agency.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/agency/agency.controller.ts), [custom-modules.controller.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/custom-modules/custom-modules.controller.ts) |
| **MEDIUM** | `RealtimeGatewayService` does not re-check `deletedAt`/membership status on WS handshake and broadcasts `chat:typing` to the whole company without checking conversation membership | [realtime-gateway.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/chat/realtime-gateway.service.ts#L95-L105), [realtime-gateway.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/chat/realtime-gateway.service.ts#L186-L191) |
| **MEDIUM** | `S3StorageAdapter.normalizeKey` strips `^/+` before `..`, leaving a leading slash when `..` is present | [s3-storage.adapter.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/storage/s3-storage.adapter.ts#L42-L44) |
| **LOW** | WebSocket JWT passed via `?token=` query string may appear in proxy access logs | [realtime-gateway.service.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/chat/realtime-gateway.service.ts#L93) |

**Verified Safe Controls**:
- `AuthService.forgotPassword` / `resetPassword` / `changePassword`: SHA-256 hashed tokens, 30-min expiry, atomic `updateMany({ where: { id, usedAt: null } })` single-use claim, full `RefreshToken` revocation, generic 200 response on unknown emails.
- `RealEstateService.activateLease`: transactional overlap check (`ConflictException`) + installment generation + derived unit occupancy.
- `RealEstateService.recordPayment`: `idempotencyKey` (`@@unique([companyId, idempotencyKey])`) + transactional installment allocation.
- `AutomationService.fireIdempotent`: composite `companyId_eventKey` uniqueness prevents duplicate execution per period.
- Client-supplied `companyId`/`actorId` are never trusted in any new service.

---

## 4. Prisma Migration Review
- `npx prisma validate`: **Passed**.
- [migration_lock.toml](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/prisma/migrations/migration_lock.toml): Present (`provider = "postgresql"`).
- [migration.sql](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/prisma/migrations/20261206160000_communication_rem_fm_agency_custom/migration.sql): **100% additive** (`CREATE TABLE`, `CREATE INDEX`, `CREATE UNIQUE INDEX`, `ALTER TABLE ... ADD CONSTRAINT`). Zero `DROP`, `ALTER COLUMN`, or destructive statements. All 29 new tables, FKs (`ON DELETE CASCADE` / `SET NULL`), and indexes match `prisma/schema.prisma`.
- **Not applied** to any live database.

---

## 5. Firebase Dependency Status
- **Active runtime dependency**: **NONE (0)** in `package.json` or `src/`.
- **Legacy migration script**: [prisma/migrate-from-firestore.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/prisma/migrate-from-firestore.ts) (one-off import CLI).
- **Legacy compatibility field**: `User.firebaseUid` in [prisma/schema.prisma](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/prisma/schema.prisma#L119) (for ID mapping during migration).
- **Comment-only reference**: [src/hr/attendance-geo.util.ts](file:///e:/real%20projects/DArrow/NewDArrow/d-arrow-business/Droo-server/src/hr/attendance-geo.util.ts#L4).
- **Conclusion**: No production backend runtime feature in `Droo-server` requires Firebase.

---

## 6. SMTP & S3 Integration Status
- **SMTP / Password Reset Delivery**: **Blocked (Not Wired)** — `AuthService.forgotPassword` creates the DB token but has no SMTP/email provider to deliver it.
- **S3 Storage Adapter**: **Implemented, Unit-Tested with Mocked `fetch` Only** — AWS4-HMAC-SHA256 signing and error handling (`404` -> `NotFoundException`, missing config -> `InternalServerErrorException`) verified via `s3-storage.adapter.spec.ts`. Not yet tested against a live S3/R2/MinIO bucket; no presigned URL endpoint.

---

## 7. Test Results
- `npx prisma validate`: Passed.
- `npm test`: **18/18 suites, 218/218 tests** (after fixing `s3-storage.adapter.spec.ts` key).
- `npm run typecheck`: Passed (0 errors).
- `npm run build` + `npm run check:esm`: Passed (6/6 ESM checks).
- `npm run test:esm-check`: Passed (5/5 tests).
- `node scripts/smoke-serverless.mjs`: Passed (7/7 checks).
- **Blocked tests**: Live DB integration/E2E tests for the 29 new tables are blocked until `20261206160000_communication_rem_fm_agency_custom` is deployed to `neondb`; live SMTP and live S3 tests are blocked on external credentials.

---

## 8. Endpoint Contract Discrepancies & Handoff Matrix

| Module | Endpoint | Method | Auth | Required Permission | Request DTO | Response Format | DB Dep | Status | Known Limitation |
|---|---|---|---|---|---|---|---|---|---|
| Health | `/api/v1/health` | GET | Public | — | — | `{ data: { status, uptimeSeconds, timestamp }, message }` | Optional | Verified | — |
| Auth | `/api/v1/auth/login, register, refresh, logout, me, profile, invitation/*` | POST/GET/PATCH | Public / JWT | — | `LoginDto`, etc. | `{ data, message }` | `User`, `RefreshToken` | Verified | — |
| Auth | `/api/v1/auth/forgot-password, reset-password, change-password` | POST | Public / JWT | — | `ForgotPasswordDto`, etc. | `{ data: { message }, message }` | `PasswordResetToken` | Needs DB + SMTP | No email transport wired |
| Notifications | `/api/v1/notifications/*` | GET/PATCH/POST | JWT | **Missing `PermissionsGuard`** | `UpdatePreferencesDto` | `{ data, message }` | `AppNotification` | Needs Fix + DB | Platform Admin `companyId: undefined` risk |
| Chat | `/api/v1/chat/*` + `/api/v1/ws` | GET/POST/PATCH/DELETE/WS | JWT + Perm | `portals.chat` | `CreateDmDto`, `CreateChannelDto`, `SendMessageDto` | `{ data, message }` | `Chat*`, `UserPresence` | Needs Fix + DB | WS missing DB status check & typing membership check |
| Meetings | `/api/v1/meetings/*` | GET/POST/PATCH/DELETE | JWT | **Missing `PermissionsGuard`** | `CreateMeetingDto`, `UpdateMeetingDto` | `{ data, message }` | `Meeting` | Needs Fix + DB | Platform Admin `companyId: undefined` risk |
| Real Estate | `/api/v1/real-estate/*` | GET/POST/PATCH | JWT + Perm | `real_estate.*` | `Create*Body` | `{ data, message }` | `Rem*` | Needs Fix + DB | Missing `EntitlementGuard`, strict DTOs omit optional fields, no delete |
| Facilities | `/api/v1/facilities/*` | GET/POST/PATCH | JWT + Perm | `facilities.*` | `Create*Body` / `Record<string, any>` | `{ data, message }` | `Fm*` | Needs Fix + DB | `PATCH :id` unvalidated `Record<string, any>`, missing `EntitlementGuard` |
| Agency | `/api/v1/agency/*` | GET/POST | JWT + Perm | `marketing.*` | `Create*Body` | `{ data, message }` | `Mkt*` | Needs Fix + DB | Auto-approves budget revisions, missing `EntitlementGuard` |
| Automation | `/api/v1/automation/*` | GET/POST | JWT + Perm | `company.view`, `company.manage` | — | `{ data, message }` | `AutomationEvent` | Needs DB | Overdue invoice scan only |
| Custom Modules | `/api/v1/custom-modules/*` | GET/PUT/POST/PATCH | JWT + Perm | `custom_modules.*` | `UpsertModuleDefinitionBody`, `CreateCustomRecordBody` | `{ data, message }` | `CustomModule*` | Needs Fix + DB | No field-schema validation on record `data` |

*(Existing core modules: `Users`, `Companies`, `Branches`, `Settings`, `Audit`, `Hr`, `Crm`, `Finance`, `Tasks`, `Projects`, `Platform`, `Entitlements`, `Reconciliation` remain **Verified Ready for Frontend**.)*

---

## 9. Exact Blockers Before Full Frontend Handoff
1. Add `PermissionsGuard` (or explicit `companyId` assertion) to `NotificationsController` and `MeetingsController`.
2. Replace `Record<string, any>` in `FacilitiesController.updateFacility` with a validated DTO class, and complete optional fields on `RealEstate`, `Facilities`, and `Agency` DTOs.
3. Add `EntitlementGuard` + `@RequireModule(...)` to `RealEstateController`, `FacilitiesController`, `AgencyController`, and `CustomModulesController`.
4. Fix `S3StorageAdapter.normalizeKey` order (`replace(/\.\./g, "").replace(/^\/+/, "")`).
5. Apply `20261206160000_communication_rem_fm_agency_custom` to `neondb` via `npx prisma migrate deploy` (when authorized).
6. Wire an SMTP/email provider for `forgot-password` delivery.

---

## 10. Module Classification

- **A. Verified Ready for Frontend**: `Health`, `Auth` (login/register/refresh/logout/invitations/profile), `Users`, `Companies`, `Branches`, `Settings`, `Audit`, `HR / People`, `CRM`, `Finance`, `Tasks`, `Projects`, `Platform`, `Entitlements`, `Reconciliation`, `Storage (LocalStorageAdapter)`.
- **B. Implemented but Needs Database Verification**: `AutomationModule`, `Auth (change-password / reset-password)`.
- **C. Needs Code Fixes**: `NotificationsModule`, `MeetingsModule`, `ChatModule` + `RealtimeGatewayService`, `RealEstateModule`, `FacilitiesModule`, `AgencyModule`, `CustomModulesModule`, `S3StorageAdapter`.
- **D. External Integration Blocked**: `Auth (forgot-password email delivery)` (needs SMTP), `S3StorageAdapter` live verification (needs S3/R2 test credentials).
- **E. Not Implemented**: `School` vertical (explicitly out of scope).

---

## 11. Fix Status Update (2026-12-06 — security handover)

All fixes are backend-only. `New-Droo` untouched. No DB migration applied; no `db push`/seed/reset; no deploy/commit.

| # | Finding | Status | Notes |
|---|---|---|---|
| 1 | Missing `PermissionsGuard` on Notifications/Meetings (`companyId: undefined` cross-tenant leak) | **A. Fixed & Verified** | Added `PermissionsGuard` to both controllers + service-level `assertCompany()` guards. Regression tests in `src/security/tenant-isolation.spec.ts`. |
| 2 | `PATCH /facilities/:id` unvalidated `Record<string, any>` | **A. Fixed & Verified** | Added `UpdateFacilityBody` DTO (whitelist/forbidNonWhitelisted) + completed `CreateFacilityBody`. Tests in `src/facilities/facilities-validation.spec.ts`. |
| 3 | Missing `EntitlementGuard`/`@RequireModule` on RealEstate/Facilities/Agency/CustomModules | **D. Blocked (product/data)** | Module keys (`facilities`,`real_estate`,`agency`) are provisioned dynamically by platform admins; no plan entitlement exists, so enabling `@RequireModule` now fails closed (403) and breaks the module. Requires provisioning ModuleCatalog + PlanEntitlement first. |
| 3b | DTO completeness (RealEstate/Facilities/Agency) rejecting legitimate fields | **A. Fixed & Verified** | Completed DTOs to accept service-supported fields (`country,totalArea,floors,ownerType,tenantPhone,checklist,objective,startDate,endDate,notes,currency,dueDate,assigneeId,url,status`). |
| 3c | CustomModule record `data` not validated against definition fields | **A. Fixed & Verified** | Added `validateRecordData()` (required + type + unknown-field rejection) on create/update. |
| 4 | WS upgrade no DB re-check; company-wide typing broadcast | **A. Fixed & Verified** | Gateway re-checks `User.deletedAt` + `CompanyMembership.status`/company on upgrade; typing scoped to conversation participants only. Tests in `src/chat/realtime-gateway.security.spec.ts`. |
| 5 | `S3StorageAdapter.normalizeKey` traversal weakness | **A. Fixed & Verified** | Rejects absolute paths, `..`/`.` segments, encoded traversal, repeated slashes, backslashes/null bytes. Tests added to `s3-storage.adapter.spec.ts`. |
| 6 | `forgot-password` no email transport | **D. Blocked (external)** | Needs SMTP provider/credentials (unchanged). |

**Verification (this run):** `prisma validate` PASS · `typecheck` PASS (0) · `npm test` **21 suites / 244 tests PASS** · `build` + `check:esm` PASS (6/6). Migration `20261206160000_communication_rem_fm_agency_custom` remains **unapplied**.
