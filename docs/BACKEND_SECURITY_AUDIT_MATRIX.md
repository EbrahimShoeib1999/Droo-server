# Backend Security Audit Matrix

Cross-cutting: JWT (`jwt.strategy.ts`), `PermissionsGuard` (authoritative active membership; rejects no-membership/Platform-Admin-without-company → fail closed), `EntitlementGuard`+`RequireModule`, global `ValidationPipe` (whitelist + forbidNonWhitelisted), rate limit, CORS, audit redaction. `companyId`/`actorId` always from JWT, never client.

| Controller | Auth | Permission | Entitlement | Tenant isolation | DTO validation | Notes |
|---|---|---|---|---|---|---|
| auth | ✅ (public routes explicit) | n/a | n/a | n/a | ✅ | refresh rotation; reset token hashed |
| companies | ✅ | ✅ | n/a | ✅ (id==companyId) | ✅ | one-membership invariant |
| branches | ✅ | ✅ | n/a | ✅ | ✅ | |
| users | ✅ | ✅ | n/a | ✅ | ✅ | role/status not self-escalation |
| settings | ✅ | ✅ | n/a | ✅ | ✅ | |
| employees | ✅ | ✅ | ✅ hr_core | ✅ | ✅ | |
| attendance | ✅ | ✅ | ✅ hr_core | ✅ | ✅ | geo-validated |
| leave-requests/balances | ✅ | ✅ | ✅ hr_core | ✅ | ✅ | self-approval blocked |
| work-locations | ✅ | ✅ | ✅ hr_core | ✅ | ✅ | |
| finance invoices/payments | ✅ | ✅ | ✅ finance | ✅ | ✅ | tx-safe; partial allocations |
| crm/* | ✅ | ✅ | ✅ crm | ✅ | ✅ | module-gated (atom depth partial) |
| tasks/comments/sprints | ✅ | ✅ | ✅ tasks | ✅ | ✅ | |
| projects | ✅ | ✅ | ✅ projects | ✅ | ✅ | membership-scoped |
| chat | ✅ | participant/tenant in service | shared | ✅ | ✅ | WS DB re-check; typing participant-scoped |
| meetings | ✅ | tenant via assertCompany | shared | ✅ | ✅ | undefined companyId throws |
| notifications | ✅ | tenant via assertCompany | shared | ✅ | ✅ | ownership on mark-read |
| automation | ✅ | tenant | unclassified | ✅ | ✅ | idempotent events |
| real-estate | ✅ | ✅ | ✅ real_estate | ✅ | ✅ | add-on fail-closed |
| agency | ✅ | ✅ | ✅ agency | ✅ | ✅ | add-on fail-closed |
| facilities | ✅ | ✅ | none (unclassified) | ✅ | ✅ | PATCH DTO whitelist |
| custom-modules | ✅ | ✅ | none (unclassified) | ✅ | ✅ | record data validated |
| platform | ✅ PA | ✅ PP | manages | platform scope | ✅ | audited; no tenant bypass |
| health | public | n/a | n/a | n/a | n/a | dependency-free |

**Verified by tests**: `tenant-isolation.spec` (undefined companyId fails closed), `entitlement-explain.spec` (precedence), `realtime-gateway.security.spec` (WS), `s3-storage.adapter.spec` (traversal), `controllers-rbac.spec`, `platform.security.spec`.
**Residual risks**: audit `POST /audit` is admin-only but admins can still self-author entries for their own company (no append-only/WORM/hash-chain guarantee); live S3 not configured.

## Phase 1.3 security remediation update (2026-12-07)

Findings F-01..F-09 from the workspace report `docs/PHASE_1_2_SECURITY_REVIEW_FINDINGS.md` are remediated and independently verified:

- **F-01**: `POST /audit` requires `company.manage`; tenant and actor are JWT-only and active membership is enforced. Residual admin self-authorship documented above.
- **F-02**: quotation/contract approval is server-controlled via `POST :id/approve` (`crm.manage_contracts`); client approval fields removed; create forces `pending`.
- **F-03/F-04/F-05**: attachments, client-reports, and CRM notifications now carry per-atom RBAC; notification creation is limited to `crm.manage_contacts` plus ADMIN/SUPER_ADMIN/MANAGER. Notification actor-id normalization fixed.
- **F-06**: employee create/update/delete, invoice update/delete, and payment create/delete are audited with JWT actors and redacted minimal snapshots.
- **F-07**: all listed HR/finance/CRM create endpoints override client `companyId` with the JWT company (verified by tests; DTO fields retained for frontend compatibility).
- **F-08**: attachment `uploadedBy` is always the authenticated user.
- **F-09**: search `total` is the true per-type count sum and pagination is functional and bounded.

Verified by: `rbac-controllers.spec`, `attachments.security.spec`, `attachments-uploadedby.spec`, `client-reports.security.spec`, `notifications-security.spec`, `company-id-override-crm.spec`, `company-id-override-hr-finance.spec`, `quotations-approval.spec`, `contracts-approval.spec`, `employees-audit.spec`, `invoices-audit.spec`, `invoice-payments-audit.spec`, `audit.controller.spec`, `search-pagination.spec`.

Full regression: `npm test` 41 suites / 401 tests pass; `npm run typecheck`, `npx prisma validate`, `npm run build`, and `npm run check:esm` all pass.