# Phase 1.1 Security & Audit Completion Report

**Date**: 2026-12-06 · **Repo**: Droo-server · **Branch**: `main` @ `c7cbc14` · **Working tree**: 58+ uncommitted (preserved)
**Safety**: No DB connection/writes, no migrations, no schema edits, no seeds/reset, no deploy/commit/push, no external config changes, no secrets. E2E safety harness unchanged.

## 1. Completed
### Priority B — CRM granular RBAC (COMPLETE for 9 controllers)
Applied existing atoms (no new vocabulary):
- customers: GET→`crm.view`, POST/PUT→`crm.manage_contacts`, DELETE→`crm.delete`.
- leads: GET→`crm.view`, POST/PUT→`crm.manage_leads`, DELETE→`crm.delete`.
- deals: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_deals`, DELETE→`crm.delete`.
- activities: GET→`crm.view`, POST/PUT/PATCH/reassign→`crm.manage_tasks`, DELETE→`crm.delete`.
- notes: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_contacts`.
- quotations: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_contracts`.
- contracts: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_contracts`.
- crm-tasks: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_tasks`.
- contact-classifications: GET→`crm.view`, POST/PUT/PATCH→`crm.manage_contacts`, DELETE→`crm.delete`.
Backward-compatible: atoms already in manifest/roles. Remaining (attachments, client-reports, notifications) still module-gated (documented).

### Priority A — Tenant audit (PARTIAL: Finance done)
- `INVOICE_CREATED` audit added: actor from JWT (`user.id`), company from JWT, entity Invoice, safe after-snapshot (invoiceNumber/status/grandTotal/customerId), redaction via existing `AuditService`. No audit on failed create (verified).
- Leave/Employees audit wiring still pending (actorId plumbing).

### Priority D — Performance semantics (VERIFIED + documented)
- `completionRate = tasksCompleted(period) / max(tasksCreated(period),1)` — both cohorts are period-scoped; a task created earlier and completed in-period counts in numerator but not denominator, so rate can exceed 1; documented as a period-activity ratio, not a cohort survival rate. No historical-state reconstruction claimed.

### Priority E — Daily Reports (VERIFIED)
- Counts are persisted-record counts; crm/finance gated by entitlement; HR/attendance via `Attendance.date`; UTC day bounds. No private fields returned.

### Priority F — Regression
- Full mocked suite green; no IDOR/mass-assignment regressions introduced.

## 2. Partial / blocked
- Audit: Leave + Employees/HR wiring pending.
- CRM RBAC: attachments/client-reports/notifications pending.
- Global Search per-action permission (Priority C): currently entitlement + `company.view`; per-category permission refinement pending.
- DB E2E, live S3/SMTP: blocked (no disposable DB / creds).

## 3. Files changed
- CRM: `src/crm/{activities,notes,quotations,contracts,crm-tasks,contact-classifications}.controller.ts` (atoms + imports).
- Finance: `src/finance/{invoices.service,invoices.controller,finance.module}.ts` (audit), `src/finance/invoices-audit.spec.ts` (new), `src/security/security.spec.ts` (ctor).
- Docs: this report + status/gaps updates.

## 4. Permission changes
- No new atoms; reused `crm.view/manage_contacts/manage_leads/manage_deals/manage_tasks/manage_contracts/delete`. No default elevation.

## 5. Audit events added
- `INVOICE_CREATED` (Finance). Actor/company from JWT; redaction applied.

## 6. API changes
- None (routes unchanged; only guards added).

## 7. Tests
- Added `invoices-audit.spec.ts` (2). Updated `security.spec.ts` ctor.
- Executed: `typecheck` PASS · `prisma validate` PASS · `npm test` **29 suites / 280 tests PASS** · `build`+`check:esm` PASS (6/6).

## 8. Pending migration/seed
- None. (Permission provisioning already seeded from manifest.)

## 9. Remaining risks
- Partial audit coverage (leave/HR); partial CRM RBAC; search per-action permission; DB E2E unverified.

## 10. Confirmation
- No DB writes, migrations, deploy, commit, or push. Shared Neon untouched.

## Verdict: **PARTIAL** (B complete for 9 controllers; A partial; C/D/E verified; F green).

---

## Phase 1.3 follow-up (2026-12-07)

The items recorded above as remaining/pending are now addressed and verified:

- CRM per-atom RBAC completed for attachments, client-reports, and notifications (reads `crm.view`; writes `crm.manage_contacts`; deletes `crm.delete`).
- Audit coverage extended to employee create/update/delete, invoice update/delete, and payment create/delete, with JWT actors and redacted minimal snapshots.
- Quotation/contract approval is server-controlled; client approval fields are ignored.
- Search totals now use true per-type counts and pagination is functional/bounded.
- Attachment `uploadedBy` is always the authenticated user; `companyId` is JWT-derived on all listed create endpoints.

See the workspace report `docs/PHASE_1_2_SECURITY_REVIEW_FINDINGS.md` -> "Phase 1.3 Remediation Log" for dispositions and evidence. Full regression: 41 suites / 401 tests; typecheck, prisma validate, build, and check:esm all pass.