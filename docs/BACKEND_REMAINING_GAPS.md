# Backend Remaining Gaps (prioritized)

> Phase 1 (2026-12-06) closed: Global Search (#9), Daily/Performance Reports (#6), Automation idempotency tests (#12 partial), CRM atoms for customers/leads/deals (#11 partial).
> Phase 1.1 (2026-12-06) closed: CRM atoms for activities/notes/quotations/contracts/crm-tasks/contact-classifications (#11 partial), Finance INVOICE_CREATED audit (#10 partial). Remaining: leave/HR audit, search per-action permission, attachments/client-reports/notifications atoms.

| # | Gap | Severity | Dependencies | Owner |
|---|---|---|---|---|
| 1 | DB-backed E2E for 8 modules (no disposable DB) | High | disposable Neon branch + `.env.e2e` | External/Backend |
| 2 | Fresh-DB baseline migration (base tables absent from history) | High | `prisma migrate diff` baseline | Backend |
| 3 | Production plan/module seed (STARTER/PRO/ENTERPRISE + core entitlements) | High | product limits/pricing | Product/Backend |
| 4 | SMTP email delivery (password reset) | High | SMTP provider creds | External |
| 5 | Live S3/R2 configuration + E2E | Medium | bucket creds | External |
| 6 | Daily Reports + Performance endpoints | Medium | product spec | Backend |
| 7 | Full double-entry accounting (CoA/journal/ledger) | Medium | product decision | Product |
| 8 | Payroll module | Medium | product decision | Product |
| 9 | Global search endpoint | Low | design | Backend |
| 10 | Tenant `AuditLog` coverage (CRM/finance/leave/employees) | Medium | — | Backend |
| 11 | CRM per-atom RBAC depth | Medium | — | Backend |
| 12 | Automation full rule engine (vs scanner) | Low | design | Backend |
| 13 | Classify Facilities/Automation/Custom Modules; `agency` vs `marketing` | Medium | product decision | Product |
| 14 | Legacy e2e specs use extensionless imports (NodeNext) | Low | — | Backend |

**Recommended order**: 1 → 2 → 3 → 4 → 5 → 6 → 10 → 11 → 7/8 (product) → 9/12 → 13/14.

**Do not** mark production-ready until 1–5 are closed (DB E2E, baseline, seed, SMTP, live storage).