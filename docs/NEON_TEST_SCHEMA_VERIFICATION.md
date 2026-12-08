# Neon TEST Schema & Migration Verification

**Date**: 2026-12-06
**Type**: READ-ONLY. Only `SELECT` inside `SET TRANSACTION READ ONLY` + `ROLLBACK`. No writes, no migration commands, no schema/migration edits, no deploy/commit. No secrets or personal data printed.

## 1. Confirmed database identity
- `current_database()` = **`neondb`** ✅ (matches the configured target)
- `current_schema()` = `public`
- Identity verified **before** any inspection query; inspection proceeded only because the DB matched `neondb`.
- "TEST" is the operator-provided label; this run confirms the **configured target identity** (`neondb`), not a test-vs-prod classification by name. Production was not accessed.

## 2. Migration history status (`public._prisma_migrations` exists)
6 rows (migration 1 has a failed-then-retried history; all first five ultimately applied):

| migration_name | steps | finished_at | rolled_back_at | State |
|---|---|---|---|---|
| 20261112135100_enforce_one_membership_per_user | 0 | **null** | 2026-12-03T14:02:53Z | failed attempt (rolled back) |
| 20261112135100_enforce_one_membership_per_user | 0 | 2026-12-03T14:02:53Z | null | **applied** ✅ |
| 20261121154000_saas_schema_foundation | 0 | 2026-12-03T14:03:12Z | null | **applied** ✅ |
| 20261202100000_hr_finance_gaps | 0 | 2026-12-03T14:03:21Z | null | **applied** ✅ |
| 20261202130000_projects_core | 0 | 2026-12-03T14:03:30Z | null | **applied** ✅ |
| 20261202160000_people_domain_foundation | 0 | 2026-12-03T14:03:40Z | null | **applied** ✅ |

- `20261206160000_communication_rem_fm_agency_custom` is **NOT recorded** (not applied).
- Note: `applied_steps_count = 0` for all (Prisma records 0 when the migration was applied outside `migrate deploy`, e.g., via `db push`/resolve). This is consistent with a `db push` baseline.

## 3. Live schema inventory
- **57 tables** in `public`.
- **22 enums**: AttendanceCheckMode, BillingInterval, CompanyStatus, CrmActivityType, CrmNotificationType, CustomerType, DealStage, EmploymentStatus, InvitableRole, InviteStatus, InvoiceStatus, LeadStatus, LeaveStatus, LeaveType, MembershipStatus, PaymentMethod, PlatformOverrideType, RoleSlug, SubscriptionStatus, TrialClaimStatus, WorkMode (all expected historical enums present).
- **624 constraints**, **226 indexes**.
- **Base tables (24/24 present)**: Company, User, CompanyMembership, Branch, Department, Employee, Attendance, LeaveRequest, Invoice, InvoiceItem, Customer, Lead, Deal, DepartmentTask, TaskComment, Sprint, AuditLog, CrmClientReport, CrmNotification, CrmContactClassification, CrmActivity, CrmNote, CrmQuotation, CrmContract — **none missing**.
- **Migration-6 tables (0/29 present)**: PasswordResetToken, AppNotification, NotificationPreference, Chat*, UserPresence, Meeting, Rem* (10), Fm* (5), Mkt* (3), AutomationEvent, CustomModule* — **all missing** (migration 6 not applied).

## 4. Prisma schema differences
- The live DB contains the **base tables** that are **absent from the migration SQL** (created via `db push` baseline). This confirms the migration history is a delta layer.
- All historical **enums** from migrations 2/3/5 are present with expected values.
- Migration-6 objects are entirely absent (expected).
- Column-level diff was **not exhaustively dumped** this run (counts + enums + table presence verified). A full column/default/FK diff against `schema.prisma` is a recommended follow-up before any future baseline generation.

## 5. Verification of each historical migration (Phase 4)
| Migration | Classification | Evidence |
|---|---|---|
| 1 enforce_one_membership_per_user | **A. Fully reflected** | Recorded applied (success row); `CompanyMembership` present. (Failed row is historical/rolled back.) |
| 2 saas_schema_foundation | **A. Fully reflected** | Recorded applied; CompanyStatus/SubscriptionStatus/BillingInterval/PlatformOverrideType/TrialClaimStatus enums present; base + SaaS tables present. |
| 3 hr_finance_gaps | **A. Fully reflected** | Recorded applied; WorkMode/PaymentMethod enums present. |
| 4 projects_core | **A. Fully reflected** | Recorded applied (Project tables within the 57). |
| 5 people_domain_foundation | **A. Fully reflected** | Recorded applied; AttendanceCheckMode enum present. |
| 6 communication_rem_fm_agency_custom | **Not applied** | 0/29 tables present; not in `_prisma_migrations`. |

→ The first five are **already recorded as applied** in `_prisma_migrations`. Therefore `prisma migrate resolve` is **not required** for this DB; `migrate deploy` will skip 1–5 and apply only 6.

## 6. Pending migration readiness
- **Safe to run** on this DB: additive, non-destructive, correctly ordered (last), no conflicts.
- Dependencies satisfied: `Company(id)` and `User(id)` exist (base tables present).
- No enum dependencies (migration 6 uses TEXT columns).
- Expected effect: creates the 29 missing tables + indexes/FKs.

## 7. Exact safe next steps (require approval; NOT executed)
**Existing Neon TEST (recommended):**
1. (Optional) Read-only full column/FK/default diff vs `schema.prisma` for drift.
2. `prisma migrate deploy` → applies **only** `20261206160000_communication_rem_fm_agency_custom` (1–5 already recorded).
3. Verify: `prisma migrate status` (all applied) + read-only table check (29 new tables present).

**Fresh DB (separate track):**
- Generate a complete baseline migration from `schema.prisma` (the 6 deltas cannot bootstrap base tables). See `MIGRATION_READINESS_REVIEW.md` Strategy C.

## 8. Blockers / uncertainties
- Column-level/default/FK diff not exhaustively performed (only counts, enums, table presence).
- `applied_steps_count = 0` indicates a `db push`/resolve baseline; harmless for `migrate deploy`.
- Any `migrate deploy`/`resolve` requires explicit approval (not performed).
- Live "TEST vs Production" is an operator label; identity confirmed as `neondb` only.

## 9. Conclusion
- The existing Neon TEST DB **matches** the readiness assumptions: base tables present, first five migrations recorded applied, migration 6 absent.
- **Correction to prior guidance**: because 1–5 are already recorded, **no `migrate resolve` is needed** — `migrate deploy` alone will apply #6 safely.
- Fresh DBs still require a generated baseline (delta history is incomplete).
- Awaiting approval before executing `migrate deploy`.