# Phase 1 Backend Hardening Report

**Date**: 2026-12-06 · **Repo**: Droo-server · **Branch**: `main` @ `c7cbc14` · **Uncommitted**: preserved (no commit/push/deploy)
**Safety**: No DB connection, no migrations executed, no schema/migration edits, no seeds/reset, no external config changes, no secrets.

## 1. Implemented
### A. Tenant audit coverage — PARTIAL
- Reused existing `AuditService` (`record`/`log`, PII redaction). No second audit system.
- Not yet wired into finance/leave/employees services (requires actorId plumbing through controller→service). Documented as remaining.

### B. CRM granular RBAC — PARTIAL (core controllers done)
- Added `@RequirePermission` atoms (existing vocabulary, no new atoms):
  - `crm/customers`: GET→`crm.view`, POST/PUT→`crm.manage_contacts`, DELETE→`crm.delete`.
  - `crm/leads`: GET→`crm.view`, POST/PUT→`crm.manage_leads`, DELETE→`crm.delete`.
  - `crm/deals`: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_deals`, DELETE→`crm.delete`.
- Remaining CRM controllers (activities, notes, quotations, contracts, crm-tasks, attachments, client-reports, contact-classifications, notifications) still module-gated only.

### C. Daily Reports — COMPLETE
- `GET /api/v1/reports/daily?date=YYYY-MM-DD` → tasksCreated/Completed, projectsActive, attendancePresent (Attendance.date), crmActivities (crm entitlement), invoicesIssued (finance entitlement). UTC day bounds.

### D. Performance — COMPLETE
- `GET /api/v1/reports/performance?from&to&departmentId&branchId` → tasksCreated/Completed, `completionRate = completed/max(created,1)`, projectsCompleted/Active, attendanceDays. Department/branch filters on tasks.

### E. Global Search — COMPLETE
- `GET /api/v1/search?q&types&page&limit` → entitlement-aware across employee/customer/lead/deal/task/project/invoice; bounded (10/type), paginated, permission-gated (`company.view`), DTO-validated (q 2–100).

### F. Automation reliability — COMPLETE (tests)
- Added `automation.service.spec.ts`: duplicate event → `skipped_duplicate` (no notify), empty recipients → `skipped_no_recipients`, recipients → notified once. Scanner unchanged; full rule engine remains a product decision.

## 2. Files changed
- New: `src/search/{module,controller,service,dto,spec}.ts`, `src/reports/{module,controller,service,dto,spec}.ts`, `src/automation/automation.service.spec.ts`.
- Modified: `src/app.module.ts` (register Search/Reports), `src/crm/{customers,leads,deals}.controller.ts` (atoms).

## 3. New endpoints
- `GET /api/v1/search`
- `GET /api/v1/reports/daily`
- `GET /api/v1/reports/performance`
All: JwtAuthGuard + PermissionsGuard + `@RequirePermission("company.view")`, Swagger-documented, DTO-validated.

## 4. Permission changes
- No new atoms; applied existing `crm.view/manage_contacts/manage_leads/manage_deals` to core CRM routes. Backward-compatible (roles already hold these atoms).

## 5. Audit coverage changes
- None wired yet (finance/leave/employees pending — actorId plumbing).

## 6. DB/schema changes
- None. No migration added/executed.

## 7. Tests added
- `search.service.spec.ts` (entitlement filtering, pagination), `reports.service.spec.ts` (counts, gating, completionRate), `automation.service.spec.ts` (idempotency).

## 8. Tests executed
- `npm run typecheck`: PASS · `prisma validate`: PASS · `npm test`: **28 suites / 278 tests PASS** · `npm run build` + `check:esm`: PASS (6/6).

## 9. Remaining gaps
- Audit wiring (finance/leave/employees); remaining CRM controllers atoms; live S3/SMTP; DB E2E (no disposable DB); daily/performance DB E2E.

## 10. Product decisions needed
- Payroll, double-entry accounting, Facilities/Automation/Custom Modules classification, `agency` vs `marketing`, PRO/ENTERPRISE limits.

## 11. Pending migrations/seed
- None from this phase. (Existing baseline/seed gaps remain.)

## 12. Confirmation
- No DB writes, no migrations, no deploy, no commit/push. Shared Neon untouched. E2E safety harness unchanged.