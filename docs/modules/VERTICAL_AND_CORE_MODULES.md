# Business Vertical & Core Modules Contract

## Real Estate (`/api/v1/real-estate`)
- `POST /real-estate/leases/:id/activate`: Atomically verifies no overlapping `active` lease on the unit, generates `RemInstallment` rows, creates `RemDeposit` if `depositAmount > 0`, marks unit `occupied`, and activates lease.
- `POST /real-estate/payments`: Supports `idempotencyKey` (`@@unique([companyId, idempotencyKey])`) and allocates payment across unpaid installments in a single DB transaction.

## Facilities (`/api/v1/facilities`)
- `POST /facilities/work-orders/:id/transition`: Enforces valid status state machine (`requested -> assigned -> in_progress -> on_hold -> completed | cancelled`) and rolls over `FmPmSchedule.nextDueDate` when a scheduled work order completes.

## Agency (`/api/v1/agency`)
- `POST /agency/campaigns/:id/transition`: Enforces `draft -> approved -> active -> paused -> completed | cancelled`.
- `POST /agency/campaigns/:id/budget-revisions`: Appends auditable revision history entry.

## Custom Modules (`/api/v1/custom-modules`)
- `PUT /custom-modules/definitions`: Configures per-company dynamic module schema (`fields`, `stages`, `roleGrants`, `listConfig`).
- `POST /custom-modules/:moduleKey/records`: Creates tenant-scoped record validated against active module definition.
