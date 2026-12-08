# Backend Workflow Completeness

| Workflow | Implementation | Status | Missing steps |
|---|---|---|---|
| Register → subscription + core modules | `auth.service.ts:register` → `ProvisioningService.provisionCompany` | COMPLETE | production plan seed |
| Company create → provisioning | `companies.service.ts:create` → `provisionCompany` | COMPLETE | default plan when none active |
| Employee → dept/branch | `hr/employees.controller.ts` | COMPLETE | — |
| Attendance check-in/out → policy | `hr/attendance.controller.ts` (geo, late policies) | COMPLETE | DB E2E |
| Leave → approve/reject → balance | `hr/leave-requests` + `leave-balances` | COMPLETE | DB E2E |
| Invoice → items → payment → balance | `finance/invoices` + `invoice-payments` | COMPLETE | DB E2E |
| Partial payment → remaining | `invoice-payments.service.ts` (allocations) | COMPLETE | DB E2E |
| Lead → deal → quotation → contract | `crm/leads|deals|quotations|contracts` | COMPLETE (linked) | DB E2E |
| Task → assign → status → notifications | `tasks/*` + notifications | COMPLETE | DB E2E |
| Project → members → milestones → tasks → progress | `projects/*` (stats) | COMPLETE | DB E2E |
| Chat message → auth → realtime | `chat.controller` + `realtime-gateway` | COMPLETE (code) | WS DB E2E |
| Meeting → participants → notifications | `meetings.controller` | COMPLETE (code) | DB E2E |
| Lease → installment → rent payment | `real-estate.controller` | COMPLETE (code) | DB E2E |
| Campaign → budget revision → expenses → deliverables | `agency.controller` | COMPLETE (code) | DB E2E |
| Automation trigger → idempotency | `automation.controller` | PARTIAL (scanner) | full rule engine |
| Custom module def → record → validation | `custom-modules` + `validateRecordData` | COMPLETE (code) | DB E2E |
| Plan update → entitlement sync → effective access | `platform.controller` (sync-core, effective-access) | COMPLETE | — |

**Note**: all "COMPLETE (code)" workflows lack DB-backed E2E (no disposable DB). No workflow was found to be BROKEN by source review.