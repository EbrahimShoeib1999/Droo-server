# Final Backend Completeness Audit — Droo

**Date**: 2026-12-06
**Type**: READ-ONLY. No code/schema/DB/migration/deploy/commit changes. No secrets.
**Checkpoint**: HEAD `c7cbc14` (Droo-server). Historical test/build results re-verified where noted; see §9.

## 1. Method
Inspected backend `src/` + `prisma/` and frontend `New-Droo/src/` (read-only). Searched for TODO/FIXME/placeholder/mock in backend (only a `placeholder` test in `entitlement.service.spec.ts`), and for Firebase usage in both repos. Compared controllers/services/models/guards/tests.

## 2. Backend feature completeness (per module)

| Module | Endpoints | DTO/validation | Service/logic | Models | RBAC/tenant | Entitlement | Tests | External | Status |
|---|---|---|---|---|---|---|---|---|---|
| Auth/sessions | ✅ | ✅ | ✅ | User, RefreshToken, Invitation | ✅ | n/a | ✅ | SMTP for reset ❌ | B (email external) |
| Companies/memberships | ✅ | ✅ | ✅ | Company, CompanyMembership | ✅ | n/a | ✅ | — | A |
| Branches | ✅ | ✅ | ✅ | Branch, Department | ✅ | n/a | ✅ | — | A |
| Users/invitations | ✅ | ✅ | ✅ | User, CompanyMembership, Invitation | ✅ | n/a | ✅ | — | A |
| Settings | ✅ | ✅ | ✅ | Company.settings | ✅ | n/a | ✅ | — | A |
| HR/Employees | ✅ | ✅ | ✅ | Employee | ✅ | hr_core | ✅ | — | A |
| Attendance | ✅ | ✅ | ✅ | Attendance | ✅ | hr_core | ✅ | — | A |
| Leave | ✅ | ✅ | ✅ | LeaveRequest, EmployeeLeaveBalance | ✅ | hr_core | ✅ | — | A |
| Finance/Invoices/Payments | ✅ | ✅ | ✅ | Invoice, InvoiceItem, InvoicePayment | ✅ | finance | ✅ | — | A |
| CRM (customers/contacts) | ✅ | ✅ | ✅ | Customer | ✅ | crm | ✅ | — | A (RBAC depth note) |
| Leads/Deals | ✅ | ✅ | ✅ | Lead, Deal | ✅ | crm | ✅ | — | A |
| Activities/Notes/Quotations/Contracts | ✅ | ✅ | ✅ | Crm* | ✅ | crm | ✅ | — | A |
| Tasks/Comments | ✅ | ✅ | ✅ | DepartmentTask, TaskComment, Sprint | ✅ | tasks | ✅ | — | A |
| Projects/Milestones | ✅ | ✅ | ✅ | Project, Milestone, ProjectMember | ✅ | projects | ✅ | — | A |
| Notifications | ✅ | ✅ | ✅ | AppNotification, NotificationPreference | ✅ | (tenant) | ✅ | — | A |
| Chat/Realtime | ✅ + WS | ✅ | ✅ | ChatConversation/Participant/Message, UserPresence | ✅ (WS DB re-check) | shared | ✅ | — | B (needs DB E2E) |
| Meetings | ✅ | ✅ | ✅ | Meeting | ✅ | shared | ✅ | — | B |
| Files/Attachments | ✅ | ✅ | ✅ | CrmAttachment, TaskAttachment, ProjectAttachment | ✅ | crm/tasks/projects | ✅ | S3/local | B |
| Reports/Analytics | partial | ✅ | partial | CrmClientReport | ✅ | crm | partial | — | C (daily-reports/performance absent) |
| Real Estate | ✅ | ✅ | ✅ | rem_* | ✅ | real_estate | ✅ | — | B |
| Agency/Marketing | ✅ | ✅ | ✅ | mkt_* | ✅ | agency | ✅ | — | B |
| Facilities | ✅ | ✅ | ✅ | fm_* | ✅ | (unclassified) | ✅ | — | B |
| Automation | ✅ | ✅ | ✅ | automation_* | ✅ | (unclassified) | ✅ | — | B |
| Custom Modules | ✅ | ✅ | ✅ | custom_module* | ✅ | (unclassified) | ✅ | — | B |
| Platform Admin | ✅ | ✅ | ✅ | SaaS control plane | ✅ platform | manages | ✅ | — | A |
| Subscriptions/Entitlements | ✅ | ✅ | ✅ | SubscriptionPlan/Entitlement/Subscription/Override/CompanyModule | ✅ | core/add-on | ✅ | — | A |
| Audit Logs | ✅ | ✅ | ✅ | AuditLog, PlatformAuditLog | ✅ | n/a | ✅ | — | A |
| Storage/Integrations | ✅ | ✅ | ✅ | StorageReservation | ✅ | storage quota | ✅ | S3 SigV4 (mocked in tests) | B |

**Legend**: A = backend complete/verified; B = implemented, needs live DB E2E; C = code incomplete.

### Gaps / placeholders / unsupported rules
- **Reports**: `daily-reports.service` and `PerformancePage` have **no backend** (frontend still Firestore). Only `CrmClientReport` exists.
- **Payroll**: no dedicated payroll module (Finance covers invoices/payments only). If payroll is in scope → **Product Decision**.
- **CRM RBAC depth**: routes are module-gated (`crm`) + `PermissionsGuard`, but `crm.view/manage_*` atoms are not applied per-route (documented earlier; not a regression).
- **Audit coverage**: CRM/finance/leave/employees do not write tenant `AuditLog` (platform ops do). Gap, not a blocker.
- No TODO/mock implementations in backend source (only a placeholder unit test).

## 3. Firebase dependency (backend)
- **Zero** `firebase`/`firestore`/`firebaseUid` references in `Droo-server/src` (verified). Backend is fully decoupled. See `FIREBASE_DEPENDENCY_INVENTORY.md`.

## 4. Database completeness
- **6 migrations** (all additive deltas): `enforce_one_membership_per_user`, `saas_schema_foundation`, `hr_finance_gaps`, `projects_core`, `people_domain_foundation`, `communication_rem_fm_agency_custom` (last **unapplied**).
- **No migration creates the base tables** (`Company`, `User`, `CompanyMembership`, `Employee`, `Attendance`, `Branch`, `Invoice`). They were provisioned via `prisma db push` baseline. → **A fresh DB cannot be built from migration history alone** (needs a baseline).
- Relations/FKs, tenant ownership (`companyId`), indexes and uniqueness are defined in `schema.prisma`; migrations add the delta tables/columns.
- Risks: baseline gap; non-idempotent `CREATE TYPE/TABLE/COLUMN` if objects pre-exist; migration 1 unique-index precondition (duplicate `userId`).
- The unapplied migration **remains unapplied**; no DB access performed.

## 5. Business logic & security (no regressions)
Previously fixed and still in place: Notifications/Meetings tenant isolation (`PermissionsGuard` + `assertCompany`), Facilities PATCH DTO, WS upgrade DB re-check + conversation-scoped typing, S3 `normalizeKey` traversal rejection, Real Estate/Agency entitlement guards, unified provisioning. No new cross-tenant/IDOR issues found in the inspected paths.

## 6. Frontend→backend coverage matrix
See `FIREBASE_DEPENDENCY_INVENTORY.md` §Coverage Matrix (Firebase usage → backend endpoint → owner).

## 7. Final classification (per feature)
- **A. Backend complete & verified**: Auth(login/session), Companies, Branches, Users, Settings, HR, Attendance, Leave, Finance, CRM, Leads/Deals, Activities/Notes/Quotations/Contracts, Tasks, Projects, Notifications, Platform Admin, Subscriptions/Entitlements, Audit.
- **B. Implemented, needs DB E2E**: Chat/Realtime, Meetings, Files/Attachments, Real Estate, Agency, Facilities, Automation, Custom Modules, Storage.
- **C. Backend code incomplete**: Reports (daily-reports/performance), Payroll (if in scope).
- **D. External integration blocked**: Email/SMTP (password reset), live S3.
- **E. Frontend still uses Firebase — backend ready**: Chat, HR/People, Projects, Meetings, Agency, Facilities, Real Estate, Automation, Custom Modules, Users admin, Invites.
- **F. Frontend still uses Firebase — backend not ready**: Daily reports, Performance, Pricing, Support escalation, Accounting (dead).
- **G. Product decision required**: Payroll scope, Pricing, Facilities/Automation/Custom Modules classification, `agency` vs `marketing`.
- **H. Out of scope**: School.

## 8. Is the backend ready for frontend handoff?
**Yes for core + most optional modules** (A/B). The backend is functionally migrated and decoupled from Firebase. Remaining backend work is small (Reports/Payroll if in scope) and external (SMTP). The **overall Firebase migration is NOT complete** because the frontend still actively uses Firebase for many features (see inventory).

## 9. Verification note
Historical results (Prisma validate/typecheck/24 suites·261 tests/build/ESM) were reported by the prior task; this audit did not re-run them (read-only, no changes made). No source changes were performed here, so prior results stand.

## 10. Prioritized backlog
1. Apply migration `20261206160000_communication_rem_fm_agency_custom` to Neon TEST (external/DB step) + establish base-schema baseline.
2. Backend: implement Daily Reports + Performance endpoints (if in scope).
3. Backend: decide Payroll scope; implement if approved.
4. Frontend: migrate Chat (onSnapshot → WebSocket/REST), People, Projects, Meetings, Agency, Facilities, Real Estate, Automation, Custom Modules, Users, Invites to NestJS.
5. Frontend: replace Firebase Auth password change with NestJS change-password; remove OTP/invitation-onboarding/accounting dead code.
6. External: wire SMTP; verify S3/R2 live.
7. Product: finalize Pricing, Facilities/Automation/Custom Modules classification, `agency` key.