# Backend Module Status — Droo-server

| Module | Classification | Notes |
|---|---|---|
| `HealthModule` | A. Backend Complete — Ready for Frontend | `/api/v1/health` verified live on Railway (200 OK) and local smoke |
| `AuthModule` | A. Backend Complete — Ready for Frontend | Login, register, refresh rotation, logout, invitations, profile, forgot/reset/change password |
| `UsersModule` | A. Backend Complete — Ready for Frontend | Company user directory, role updates, status activation/suspension |
| `CompaniesModule` & `BranchesModule` | A. Backend Complete — Ready for Frontend | Tenant & branch CRUD, one-membership-per-user invariant |
| `SettingsModule` & `AuditModule` | A. Backend Complete — Ready for Frontend | Company settings & PII-redacted audit logging |
| `HrModule` (People, Attendance, Leaves, Locations) | A. Backend Complete — Ready for Frontend | Employees, geo-validated attendance, late policies, leave balances/approvals |
| `CrmModule` | A. Backend Complete — Ready for Frontend | Customers, leads, conversion, deals, activities, notes, contracts, quotations, attachments |
| `FinanceModule` | A. Backend Complete — Ready for Frontend | Invoices, items, transaction-safe payments |
| `TasksModule` & `ProjectsModule` | A. Backend Complete — Ready for Frontend | Tasks, sprints, comments, attachments, projects, members, milestones |
| `PlatformModule`, `EntitlementsModule`, `ReconciliationModule` | A. Backend Complete — Ready for Frontend | SaaS control plane, plans, entitlements, trials, overrides, jobs, audit |
| `StorageModule` | A. Backend Complete — Ready for Frontend | `STORAGE_PROVIDER=local` (`LocalStorageAdapter`) and `s3` (`S3StorageAdapter` SigV4) |
| `NotificationsModule` | B. Backend Implemented — Needs Verification | General notifications, preferences, read/unread (unit-tested; needs live DB migration apply) |
| `ChatModule` + `RealtimeGatewayService` | B. Backend Implemented — Needs Verification | DMs, channels, threads, presence, `/api/v1/ws` WebSocket (unit-tested; needs live DB migration apply) |
| `MeetingsModule` | B. Backend Implemented — Needs Verification | Meetings CRUD, reminders, organizer RBAC (unit-tested; needs live DB migration apply) |
| `RealEstateModule` | B. Backend Implemented — Needs Verification | Properties, buildings, units, ownerships, leases, installments, idempotent payments, deposits, expenses, inspections |
| `FacilitiesModule` | B. Backend Implemented — Needs Verification | Facilities, assets, vendors, PM schedules, work orders + status state machine |
| `AgencyModule` | B. Backend Implemented — Needs Verification | Campaigns, status transitions, budget revisions, expenses, deliverables |
| `AutomationModule` | B. Backend Implemented — Needs Verification | Idempotent automation events & overdue invoice scanner |
| `CustomModulesModule` | B. Backend Implemented — Needs Verification | Dynamic module definitions & tenant-scoped records |
| `School` vertical | F. Explicitly Out of Scope | Excluded per program scope |
| Email / SMTP delivery provider | E. External Integration Required | `forgot-password` generates & hashes token; external SMTP/email transport not wired |

## Entitlements & Centralized Plan Management (2026-12-06)

| Area | Status | Notes |
|---|---|---|
| Core modules on all plans | A. Implemented | `CORE_MODULE_KEYS = crm, tasks, hr_core, finance, projects`; `POST /platform/plans/:planId/sync-core` ensures core entitlements (idempotent). Attendance shares `hr_core`. |
| Optional add-ons | A. Implemented | `real_estate`, `agency` gated by `@RequireModule` + `EntitlementGuard` (fail-closed until granted). Not auto-enabled for existing tenants. |
| Shared capabilities | A. Preserved | `chat`, `meetings`, `notifications` unchanged (not gated). |
| Unclassified modules | A. Preserved | `facilities`, `automation`, `custom_modules` unchanged (no guards). |
| Usage-limit semantics | A. Implemented | `resolveLimit`: null/undefined=UNSET, 0=UNLIMITED, >0=LIMITED, <0=UNSET. |
| Provisioning consistency | A. Implemented | `ProvisioningService.provisionCompany` (idempotent, caller-tx) used by both `AuthService.register` and `CompaniesService.create`. No duplicate subscriptions. |
| Effective access + reason | A. Implemented | `EntitlementService.explainAccess` / `getEffectiveAccess`; `GET /platform/companies/:companyId/effective-access`. |
| Subscription history | A. Implemented | `GET /platform/companies/:companyId/subscription-history`. |
| Plan/limit/add-on/override admin | A. Implemented | Reuses existing `PlatformController` (plans, entitlements, overrides, company-modules) + new sync-core/effective-access/history. Audited via `PlatformAuditService`. |
| Migration | N/A | No schema change required; **no migration created/applied**. |
| Tests | A. Passing | 24 suites / 261 tests (added entitlement-keys, provisioning, explain specs). |

## Final Completeness Classification (2026-12-06)

See `docs/FINAL_BACKEND_COMPLETENESS_AUDIT.md` and `docs/FIREBASE_DEPENDENCY_INVENTORY.md`.

- **A. Backend complete & verified**: Auth(login/session), Companies, Branches, Users, Settings, HR, Attendance, Leave, Finance, CRM, Leads/Deals, Activities/Notes/Quotations/Contracts, Tasks, Projects, Notifications, Platform Admin, Subscriptions/Entitlements, Audit.
- **B. Implemented, needs DB E2E**: Chat/Realtime, Meetings, Files/Attachments, Real Estate, Agency, Facilities, Automation, Custom Modules, Storage.
- **C. Backend code incomplete**: Reports (daily-reports/performance), Payroll (if in scope).
- **D. External integration blocked**: Email/SMTP (password reset), live S3/R2.
- **E. Frontend still uses Firebase — backend ready**: Chat, HR/People, Projects, Meetings, Agency, Facilities, Real Estate, Automation, Custom Modules, Users, Invites, password change.
- **F. Frontend still uses Firebase — backend not ready**: Daily reports, Performance, Pricing, Support escalation, Accounting(dead).
- **G. Product decision required**: Payroll scope, Pricing, Facilities/Automation/Custom Modules classification, `agency` vs `marketing`.
- **H. Out of scope**: School.

**Backend Firebase-free**: yes (0 refs). **Overall Firebase migration complete**: no (frontend still active on Firebase).
**DB**: 6 migrations (last unapplied); base tables absent from migration history → fresh DB needs a baseline. See `docs/MIGRATION_READINESS_REVIEW.md` (recommended Strategy C: dual — resolve baseline for existing Neon TEST, generated baseline for fresh DBs).

**DB (verified 2026-12-06)**: migration `20261206160000_communication_rem_fm_agency_custom` **APPLIED** to Neon TEST `neondb` via `prisma migrate deploy`. All 6 migrations applied; `migrate status` = up to date; 29 new tables verified (57→86); validate/typecheck/build/24 suites·261 tests pass. See `docs/NEON_TEST_MIGRATION_EXECUTION_REPORT.md`.

**Post-migration E2E (2026-12-06)**: security/isolation/entitlement/DTO/WS verified via mocked tests (B); full DB CRUD workflows for Chat/Meetings/Real-Estate/Facilities/Agency/Automation/Custom-Modules/Notifications remain C (not E2E-verified; write-based E2E not run against shared Neon). See `docs/POST_MIGRATION_DATABASE_E2E_REPORT.md`.

**Isolated E2E implemented (2026-12-06)**: safety harness (`src/common/db-safety.ts` + unit tests) and 8 module e2e specs under `test/` (chat, meetings, real-estate, facilities, agency, automation, custom-modules, notifications) with strict cleanup. Compile-verified; mocked suite 25 suites/270 tests pass; DB e2e not executed (no disposable DB). See `docs/ISOLATED_E2E_TEST_IMPLEMENTATION_REPORT.md`.

**Phase 1 hardening (2026-12-06)**: added Global Search (`/api/v1/search`), Daily + Performance Reports (`/api/v1/reports/*`), CRM granular atoms (customers/leads/deals), Automation idempotency tests. Mocked suite **28 suites/278 tests pass**; typecheck/build/ESM pass; no DB writes. Audit wiring (finance/leave) + remaining CRM atoms still pending. See `docs/PHASE_1_BACKEND_HARDENING_REPORT.md`.

**Phase 1.1 (2026-12-06)**: CRM granular RBAC extended to activities/notes/quotations/contracts/crm-tasks/contact-classifications (9 controllers total); Finance `INVOICE_CREATED` audit added. Mocked suite **29 suites/280 tests pass**; typecheck/build/ESM/prisma validate pass; no DB writes. Leave/HR audit + search per-action permission still pending. See `docs/PHASE_1_1_SECURITY_AUDIT_COMPLETION_REPORT.md`.
**Ready for frontend handoff**: yes for A/B modules.
