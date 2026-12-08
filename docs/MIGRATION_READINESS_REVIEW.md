# Migration Readiness Review

**Date**: 2026-12-06
**Type**: READ-ONLY. No schema/migration/DB/deploy/commit changes. No DB connection. No secrets.
**Scope**: `Droo-server` Prisma migration history vs `schema.prisma`; readiness for existing Neon TEST, fresh DB, and the unapplied migration `20261206160000_communication_rem_fm_agency_custom`.

## 1. Current migration inventory
`prisma/migrations/migration_lock.toml` → `provider = "postgresql"`.

| # | Directory | Creates (delta) | Destructive? |
|---|---|---|---|
| 1 | `20261112135100_enforce_one_membership_per_user` | unique index on `CompanyMembership(userId)` | No |
| 2 | `20261121154000_saas_schema_foundation` | enums (CompanyStatus, SubscriptionStatus, BillingInterval, PlatformOverrideType, TrialClaimStatus); tables ModuleCatalog, SubscriptionPlan, PlanEntitlement, Subscription, SubscriptionHistory, PlatformModuleOverride, CompanyModule, StorageReservation, ImpersonationSession, PlatformAuditLog, TrialClaim; `Company` ADD code/status | No |
| 3 | `20261202100000_hr_finance_gaps` | enums WorkMode, PaymentMethod; tables EmployeeLeaveBalance, AttendanceLatePolicy, InvoicePayment; `Employee` ADD columns | No |
| 4 | `20261202130000_projects_core` | tables Project, ProjectMember, Milestone, ProjectAttachment; ModuleCatalog seed (ON CONFLICT) | No |
| 5 | `20261202160000_people_domain_foundation` | enum AttendanceCheckMode; tables WorkLocation, EmployeeWorkLocation; `Employee`/`Attendance` ADD columns | No |
| 6 | `20261206160000_communication_rem_fm_agency_custom` (**unapplied**) | PasswordResetToken, AppNotification, NotificationPreference, Chat*, UserPresence, Meeting, Rem* (10), Fm* (5), Mkt* (3), AutomationEvent, CustomModule* | No |

**All six are additive and non-destructive** (no DROP/DELETE/TRUNCATE/ALTER COLUMN/SET NOT NULL).

## 2. Missing baseline objects (critical)
The migration set is a **delta layer**; it does **not** create the foundational tables. Missing from migration history (present in `schema.prisma`):

- Core/tenancy: **Company, User, CompanyMembership, Branch, Department, AuditLog**
- HR: **Employee, Attendance, LeaveRequest** (and LeaveType/LeaveBalance base)
- CRM: **Customer, Lead, Deal, CrmActivity, CrmNote, CrmQuotation, CrmContract, CrmClientReport, CrmNotification, CrmContactClassification**
- Tasks: **DepartmentTask, TaskComment, Sprint**
- Finance: **Invoice, InvoiceItem** (InvoicePayment is in migration 3)
- Plus base enums (UserRole, MembershipStatus, LeaveStatus, etc.)

Evidence they were created outside migrations: migration 2's header states the dev DB was provisioned via `prisma db push` and lacks `_prisma_migrations` baseline; migrations 1/2/3/5 `ALTER TABLE`/FK-reference these base tables (e.g., `Company(id)`, `User(id)`, `Employee`) without creating them.

**Consequences**
- **Fresh DB from migration history alone: NOT possible.** `migrate deploy` fails at migration 1/2/6 (missing `Company`/`User`/`Employee`).
- **Migration history does NOT represent the complete schema** (deltas only).
- Missing from migration SQL (relative to schema): the base tables, their FKs, indexes, enums, defaults. The delta migrations themselves carry their own FKs/indexes/defaults correctly.

## 3. Pending migration dependency analysis (`..._communication_rem_fm_agency_custom`)
- **Additive/safe**: yes; only CREATE TABLE/INDEX + ADD CONSTRAINT FK. No data-loss SQL.
- **Dependencies**: every table FKs `Company(id)` and/or `User(id)` (base tables) plus the new tables. `PasswordResetToken.userId → User(id)`; all `companyId → Company(id)`.
- **Ordering**: correct — timestamp `20261206160000` is last.
- **Conflicts**: none (new table/enum names distinct from prior migrations).
- **Fresh DB**: runs **only if** base tables (`Company`, `User`) already exist (i.e., after a baseline). Fails on a truly empty DB.
- **Existing DB (properly baselined)**: runs cleanly (all referenced base tables present).
- **Destructive**: none.

## 4. Baseline strategy comparison

| Strategy | Steps | Risks | Avoid duplicate creation | Preserve data | Verify | Rollback |
|---|---|---|---|---|---|---|
| **A. Complete baseline migration for fresh DBs** | Generate one squashed migration from `schema.prisma` (`prisma migrate diff` from empty → schema) and use it for new DBs; keep deltas for existing | Two histories to maintain; drift if schema changes | Fresh DB uses only the squashed baseline (no deltas) | N/A (fresh) | `migrate diff` empty vs schema | Drop DB / restore snapshot |
| **B. Resolve existing DB** | On Neon TEST: `migrate resolve --applied` for the 5 historical deltas already reflected, then `migrate deploy` for #6 | `resolve` writes `_prisma_migrations` (metadata only); wrong baseline if DB drifted | Base tables already exist (db push) → deltas don't recreate them | Yes (no DDL on base) | `migrate status` + read-only schema compare | `_prisma_migrations` is metadata; DB untouched |
| **C. Dual (A + B)** | Fresh → A; Existing → B | More process, but each path is safe | Each path uses the right mechanism | Yes | Both verify via `migrate diff`/`status` | Snapshot per path |

**Recommendation: Strategy C (dual).**
- **Fresh installs**: use a single generated baseline migration (A) — the 6 deltas cannot bootstrap base tables.
- **Existing Neon TEST**: use resolution (B) — mark the 5 already-applied deltas as applied (base tables already exist from the earlier `db push`), then `migrate deploy` applies only #6.
- Reasoning: preserves existing data, avoids duplicate table creation (base tables exist; deltas are marked applied, not re-run), and gives a reproducible path for new environments. Do **not** attempt to run the 6 deltas on an empty DB.

## 5. Target database safety
- **No DB connection performed.** Live verification is **blocked** (this review did not establish the target from configuration, per rules).
- A prior read-only check (separate task) reported `current_database() = neondb`; **not re-verified here**. Do not treat as current proof.
- No URLs/credentials printed. Production not accessed.

## 6. Risks & blockers
- **Blocker**: base-table baseline gap → fresh DB not buildable from current history.
- **Blocker**: live Neon TEST verification not performed (no connection).
- Risk: non-idempotent deltas if objects pre-exist (only relevant if resolution is skipped).
- Risk: migration 1 unique index fails on duplicate `CompanyMembership.userId` (data-dependent).
- Risk: schema drift between `db push` baseline and `schema.prisma` (must verify with `migrate diff`).

## 7. Exact proposed execution sequence (requires approval; NOT executed)
**Existing Neon TEST (Strategy B):**
1. Read-only: confirm target is `neondb`; run `prisma migrate status` and a read-only `migrate diff` (schema vs DB) to detect drift.
2. `prisma migrate resolve --applied 20261112135100_enforce_one_membership_per_user` (and the other 4 historical deltas already reflected) — **metadata only**.
3. `prisma migrate deploy` → applies only `20261206160000_communication_rem_fm_agency_custom`.
4. Verify: `migrate status` (all applied), read-only schema diff empty.

**Fresh DB (Strategy A):**
1. Generate baseline: `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` → save as a new baseline migration.
2. `prisma migrate deploy` on the empty DB (baseline only).
3. Verify `migrate status` + read-only diff.

## 8. Actions requiring explicit approval
- Running `prisma migrate resolve` (writes `_prisma_migrations`).
- Running `prisma migrate deploy` against Neon TEST.
- Generating/adding a new baseline migration file.
- Any read-only DB connection to Neon TEST.
- (Never) `db push`/`migrate reset`/seed on any DB.

## 9. Conclusion
- Existing Neon TEST: **ready after a resolve baseline** (base tables already present); pending migration #6 is safe to apply then.
- Fresh DB: **not ready** from current history — needs a generated complete baseline (Strategy A).
- Pending migration: additive, non-destructive, correctly ordered, no conflicts; depends on base `Company`/`User`.
- **Recommended**: Strategy C (dual). **Live verification blocked** (no DB connection). Awaiting approval before any execution.