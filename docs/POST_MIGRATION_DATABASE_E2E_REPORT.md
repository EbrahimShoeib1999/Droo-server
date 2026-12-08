# Post-Migration Database E2E Report

**Date**: 2026-12-06
**Type**: READ-ONLY + mocked tests. No DB writes, no seeds, no reset, no schema/migration changes, no deploy/commit. No secrets.
**Target**: Neon TEST `neondb` / `public` (identity re-confirmed via `prisma migrate status`).

## 1. Safety & test infrastructure
- Identity: `neondb` / `public`, `migrate status` = up to date (6/6).
- `jest.config.cjs` `testMatch = ["**/*.spec.ts"]`, `roots = src` → `npm test` runs **mocked** unit/controller specs (Prisma mocked). No DB-writing e2e specs are part of `npm test` (none under `src` as `*.e2e-spec.ts`).
- **Decision**: DB-writing e2e specs were **NOT** run against shared Neon (isolation/cleanup not guaranteed). Verification uses mocked service/controller tests + read-only DB structural checks. No test wrote to the database.

## 2. Database compatibility (read-only)
- 6/6 migrations applied; 29 migration-6 tables present (57→86); constraints 624→979; indexes 226→305.
- Sample column presence confirmed (read-only): AppNotification 13, ChatConversation 15, ChatMessage 14, Meeting 15, RemProperty 29, RemLease 21, RemPayment 13, FmWorkOrder 22, MktCampaign 19, AutomationEvent 9, CustomModuleRecord 9.
- `prisma validate`: PASS.
- Note: a sample FK-by-regclass query returned empty due to `regclass::text` matching (not a defect); FK presence is evidenced by the +355 constraints and `prisma validate`.

## 3. Coverage matrix (per module)
Legend: A = isolated DB E2E · B = service/controller (mocked) tests · C = implemented, not verified · D = failed · E = external blocked.

| Module | Routes/Auth | Tenant isolation | RBAC/Entitlement | DTO validation | Service rules | Realtime/WS auth | Classification |
|---|---|---|---|---|---|---|---|
| Chat & Realtime | B | B (tenant-isolation) | B (entitlement-explain) | C | C | **B** (`realtime-gateway.security.spec`: conversation membership, no cross-tenant leak) | B (security) / C (CRUD) |
| Meetings | B | **B** (`tenant-isolation.spec`: undefined companyId throws) | B | C | C | n/a | B (isolation) / C (CRUD) |
| Real Estate | B | B | **B** (`entitlement-explain.spec`: real_estate GRANT/PLAN_NOT_INCLUDED) | C (DTO completed, not directly tested) | C | n/a | B (entitlement) / C (CRUD) |
| Facilities | B | B | B (unclassified; no guard) | **B** (`facilities-validation.spec`: whitelist/forbidNonWhitelisted/status) | C | n/a | B (validation) / C (CRUD) |
| Agency | B | B | **B** (agency entitlement via guard) | C (DTO completed, not directly tested) | C | n/a | B (entitlement) / C (CRUD) |
| Automation | B | B | B (unclassified) | C | C (idempotency implemented, not E2E) | n/a | C |
| Custom Modules | B | B | B (unclassified) | C (`validateRecordData` implemented, not directly tested) | C | n/a | C |
| Notifications | B | **B** (`tenant-isolation.spec` + crm `notifications-security`) | B | C | C | n/a | B (isolation) / C (CRUD) |

## 4. Tenant isolation results (Phase 3)
- **Missing company context fails closed**: verified by `tenant-isolation.spec` (Notifications/Meetings services throw `ForbiddenException`; never query Prisma) — **B**.
- **Cross-tenant access**: Prisma `where` always includes `companyId` (services); WS typing scoped to conversation participants — **B** (code+tests).
- **Platform Admin**: `PermissionsGuard` rejects users without active membership (no unrestricted bypass) — **B**.
- **Conversation access**: `realtime-gateway.security.spec` — non-participant/cross-tenant typing ignored — **B**.
- **Storage keys**: `s3-storage.adapter.spec` — traversal/absolute/encoded/repeated-slash rejected — **B**.
- **Entitlement denial server-side**: `entitlement-explain.spec` + `EntitlementGuard` — **B**.

## 5. Permission & entitlement results
- Core modules gated (`crm/tasks/hr_core/finance/projects`); Real Estate/Agency gated (fail-closed until granted); Facilities/Automation/Custom Modules unclassified (no guard, preserved).
- Deterministic precedence (DENY→GRANT→lifecycle→plan→toggle) verified by `entitlement-explain.spec` — **B**.

## 6. Remaining defects / not verified
- No failing tests (no D).
- Full CRUD/business workflows for all 8 modules are **C (implemented, not verified against DB)** because write-based isolated E2E was intentionally not run.
- Automation idempotency, Custom Modules field validation, and Real Estate/Agency DTO acceptance are implemented but lack direct DB E2E — **C**.
- External: live S3/R2 not configured (E) — storage adapter tested with mocked `fetch`.

## 7. Recommended next steps
1. Provide an **isolated** Neon TEST branch/database (or disposable schema) with guaranteed cleanup to run write-based E2E (A) for the 8 modules.
2. Add DB E2E for: Chat CRUD + WS, Meetings CRUD, Real Estate full lifecycle, Facilities work orders, Agency budget revisions, Automation idempotency, Custom Modules validation, Notifications ownership.
3. Configure live S3/R2 to verify storage E2E.
4. Re-run `prisma migrate status` before/after any E2E to ensure no drift.

## 8. Conclusion
- Post-migration DB is structurally compatible (6/6, 29 tables, validate PASS).
- Security/isolation/entitlement/DTO/WS behaviors verified via mocked tests (**B**); full DB CRUD workflows remain **C** (not E2E-verified) due to the no-write safety boundary.
- No failures, no external blockers except live S3. Awaiting an isolated DB for A-level E2E.