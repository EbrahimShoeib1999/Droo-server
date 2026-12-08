# Comprehensive Backend & API Audit — Droo-server

**Date**: 2026-12-06 · **Repo**: Droo-server · **Branch**: `main` @ `c7cbc14` · **Uncommitted**: 53 files (preserved)
**Type**: READ-ONLY. No source/schema/migration/DB/config changes, no DB connection, no deploy/commit. No secrets.
**DB**: previously verified `neondb` / `public`, 6/6 migrations applied (not reconnected here).

## Executive summary
- **Controllers**: 43 · **Endpoints**: 100+ (grep-capped; full list in `BACKEND_API_ENDPOINT_INVENTORY.md`).
- **Modules audited**: 30+ (core, shared, optional, platform).
- **Complete (A)**: 18 · **Partial (B/C)**: 8 · **Missing (D/E)**: 4 · **Unverified (F)**: 3.
- **Endpoints with auth (JwtAuthGuard)**: ~all except `health`, `auth/login|register|refresh|logout|invitation|forgot|reset`, `crm/public/client-reports/:token`.
- **Endpoints with authorization (PermissionsGuard)**: most tenant controllers; **not** on Chat/Meetings/Notifications/Automation (tenant-scoped via service + `assertCompany`).
- **Tenant isolation**: enforced via `companyId` from JWT (never client `companyId`); `PermissionsGuard` resolves authoritative membership; `assertCompany` fails closed on undefined `companyId` (Notifications/Meetings).
- **Tests**: mocked **25 suites / 270 tests PASS**; DB E2E **NOT VERIFIED** (no disposable DB; shared Neon untouched).
- **External**: SMTP (E), live S3/R2 (E), WebSocket (code B), scheduling (code B).

## A. Core company modules
| Module | Status | Evidence / gap |
|---|---|---|
| Companies/tenants | COMPLETE | `companies.controller.ts`, `companies.service.ts`; membership invariant (migration 1) |
| Registration/onboarding | COMPLETE | `auth.service.ts:register` → `ProvisioningService.provisionCompany` |
| Company settings | COMPLETE | `settings.controller.ts` |
| Memberships/users | COMPLETE | `users.controller.ts`, `PermissionsGuard` |
| Invitations | COMPLETE | `auth` invitation + `invites` FE |
| Branches/departments | COMPLETE | `branches.controller.ts`, `Department` model |
| Work locations | COMPLETE | `hr/work-locations.controller.ts` |
| HR employees | COMPLETE | `hr/employees.controller.ts` |
| Attendance | COMPLETE | `hr/attendance.controller.ts` (geo, late policies) |
| Leave | COMPLETE | `hr/leave-requests`, `leave-balances` |
| Payroll | NOT IN SCOPE (product decision) | no payroll module; Finance ≠ payroll |
| Finance (invoices/payments) | COMPLETE | `finance/invoices`, `invoice-payments` (partial allocations) |
| Full double-entry accounting | MISSING | no CoA/journal/ledger; only invoices/payments |
| CRM (customers/leads/deals/activities/notes/quotes/contracts) | COMPLETE | `crm/*` controllers |
| Tasks/comments/sprints | COMPLETE | `tasks/*` |
| Projects/milestones | COMPLETE | `projects/*` |

## B. Shared capabilities
| Capability | Status | Evidence / gap |
|---|---|---|
| Chat & realtime | COMPLETE (code) / B (DB E2E) | `chat.controller.ts`, `realtime-gateway.service.ts` (WS DB re-check, participant-scoped typing) |
| Meetings | COMPLETE (code) | `meetings.controller.ts` |
| Notifications | COMPLETE (code) | `notifications.controller.ts` |
| Files/storage | COMPLETE (code) / E (live) | `storage/*`, S3 `normalizeKey` traversal-safe; live S3 not configured |
| Reports/analytics | PARTIAL | `crm/client-reports`, `platform/analytics`; **Daily Reports & Performance MISSING** |
| Audit logs | COMPLETE | `audit.controller.ts`, `PlatformAuditService`; tenant audit coverage partial |
| Search | PARTIAL | per-module filters; no global search |
| Automation | PARTIAL | `automation.controller.ts` (event idempotency + overdue scanner); no full rule engine |

## C. Optional add-ons
| Module | Status | Evidence |
|---|---|---|
| Real Estate | COMPLETE (code) / B | `real-estate.controller.ts` (properties→units→leases→installments→payments→deposits→expenses→inspections); entitlement `real_estate` |
| Agency/Marketing | COMPLETE (code) / B | `agency.controller.ts` (campaigns, transitions, budget revisions, expenses, deliverables); entitlement `agency` |
| Facilities | COMPLETE (code) / B | `facilities.controller.ts` (facilities, assets, vendors, PM, work orders) |
| Custom Modules | COMPLETE (code) / B | `custom-modules.controller.ts` + `validateRecordData` |

## D. Platform admin
- COMPLETE: `platform.controller.ts` (plans CRUD, entitlements, overrides, company-modules, subscriptions, effective-access, subscription-history, sync-core, analytics, audit, staff, sessions, impersonation, onboarding, usage, invoices). `PlatformAdminGuard` + `RequirePlatformPermission`; audited via `PlatformAuditService`.
- Product rules: core-on-all-plans via `CORE_MODULE_KEYS` + `sync-core`; add-ons gated; provisioning idempotent. **Gaps**: no production plan/module seed (manual); PRO/ENTERPRISE limits/pricing = product decision.

## E. Auth & security
- JWT (`jwt.strategy.ts`), `PermissionsGuard` (authoritative membership, fail-closed), `EntitlementGuard` + `RequireModule`, global `ValidationPipe` (whitelist/forbidNonWhitelisted), rate limit, CORS, audit redaction. No client `companyId`/`actorId` trust. See `BACKEND_SECURITY_AUDIT_MATRIX.md`.

## F. Database & Prisma
- 6 migrations, all additive; **base tables absent from migration history** (db push baseline) → fresh DB needs generated baseline. Migration 6 applied to `neondb`. Details in `MIGRATION_READINESS_REVIEW.md` / `NEON_TEST_SCHEMA_VERIFICATION.md`.

## G. API inventory
- 43 controllers, 100+ endpoints; Swagger via `setupSwagger` (`/api/v1/docs`). See `BACKEND_API_ENDPOINT_INVENTORY.md`.

## H. Workflows
- See `BACKEND_WORKFLOW_COMPLETENESS.md` (registration→provisioning, invoice→payment, lead→deal→quote→contract, lease→installment→payment, etc.).

## I. Testing
- Mocked 25 suites/270 pass; E2E specs (8 modules) authored + compile-verified but **not executed** (no disposable DB). DB E2E = NOT VERIFIED.

## J. External integrations
- SMTP: code present, live not configured (E). S3/R2: code + mocked tests, live not configured (E). WebSocket: code (B). Scheduler: code (B). Payments: none.

## K. Fresh DB readiness
- NOT READY from migration history alone (base-table baseline missing) → needs generated baseline (Strategy C).

## L. Prioritized gaps
See `BACKEND_REMAINING_GAPS.md`.

## M. Final verdict
1. Core backend: **READY WITH GAPS** (Payroll/accounting = product; daily reports missing).
2. Shared capabilities: **READY WITH GAPS** (reports/search partial).
3. Optional modules: **READY WITH GAPS** (DB E2E unverified).
4. Platform admin: **READY** (seed = product).
5. API contract: **READY** (Swagger + envelopes).
6. Security: **READY WITH GAPS** (tenant audit coverage).
7. DB migration: **READY WITH GAPS** (existing DB ok; fresh needs baseline).
8. DB E2E: **NOT VERIFIED** (no disposable DB).
9. Production: **NOT READY** (DB E2E + SMTP + live S3 + seed pending).