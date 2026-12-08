# Entitlement Implementation Report

**Date**: 2026-12-06
**Scope**: `Droo-server` backend only. Frontend (`New-Droo`) untouched.
**Safety**: No DB writes; no migration created or applied; no `db push`/seed/reset; no deploy; no commit/push; no secrets.

## 1. Implemented architecture

| Piece | File |
|---|---|
| Module taxonomy + limit semantics | `src/entitlements/entitlement-keys.ts` |
| Idempotent provisioning | `src/entitlements/provisioning.service.ts` |
| Access explanation | `src/entitlements/entitlement.service.ts` (`explainAccess`, `getEffectiveAccess`) |
| Enforcement | `src/entitlements/entitlement.guard.ts` + `require-module.decorator.ts` |
| Admin API | `src/platform/platform.controller.ts` (reused + 3 new endpoints) |
| Provisioning callers | `src/auth/auth.service.ts`, `src/companies/companies.service.ts` |
| Add-on enforcement | `src/real-estate/real-estate.controller.ts`, `src/agency/agency.controller.ts` |

## 2. Exact module keys
- **Core** (all plans): `crm`, `tasks`, `hr_core` (HR/People + Attendance), `finance`, `projects`.
- **Optional add-ons**: `real_estate`, `agency`.
- **Shared** (unchanged): `chat`, `meetings`, `notifications`.
- **Unclassified** (unchanged, no guards): `facilities`, `automation`, `custom_modules`.
- Attendance has **no separate key**; it shares `hr_core`.

## 3. Plan configuration model
- Plans are `SubscriptionPlan` rows (`code` STARTER/PRO/ENTERPRISE, `maxUsers`, `maxBranches`, `storageQuotaMb`, `trialDays`, pricing, `isActive`).
- Limits use explicit semantics (`resolveLimit`): `null`/undefined = **UNSET**, `0` = **UNLIMITED**, `>0` = **LIMITED**, `<0` = UNSET. Missing is never treated as unlimited.
- All three plans include the same **core** modules; differences are limits/capabilities only (no core removal).
- `POST /platform/plans/:planId/sync-core` idempotently ensures core entitlements on a plan.

## 4. Company override behavior (deterministic precedence)
`explainAccess` order: **active DENY** → **active GRANT** (subject to CompanyModule toggle + lifecycle) → **subscription lifecycle** → **plan entitlement** → **CompanyModule toggle** → ALLOWED. Reasons: `ALLOWED`, `PLATFORM_GRANT`, `NO_SUBSCRIPTION`, `PLATFORM_DENY`, `SUBSCRIPTION_SUSPENDED`, `SUBSCRIPTION_EXPIRED`, `PLAN_NOT_INCLUDED`, `COMPANY_DISABLED`.
- Add-ons are **not** auto-enabled; an existing tenant needs an explicit GRANT override (or plan entitlement) to use Real Estate/Agency.

## 5. Provisioning flow
`ProvisioningService.provisionCompany(tx, companyId, planCode?)`:
- Resolves plan (explicit → STARTER → first active); if none → `NO_ACTIVE_PLAN` (no throw).
- If a `Subscription` already exists → `ALREADY_PROVISIONED` (idempotent, no duplicate).
- Else creates one `Subscription` (TRIALING) + `CompanyModule` rows from the plan's entitlements (upsert). Never grants add-ons.
Used by **both** `AuthService.register` and `CompaniesService.create` (same rules, caller transaction).

## 6. New endpoints
- `GET /api/v1/platform/companies/:companyId/effective-access`
- `GET /api/v1/platform/companies/:companyId/subscription-history`
- `POST /api/v1/platform/plans/:planId/sync-core` (`plans.write`)
(Existing plan/entitlement/override/company-module endpoints reused.)

## 7. Security & audit
- Platform endpoints require `PlatformAdminGuard` (+ `RequirePlatformPermission` for writes).
- Add-on controllers use `JwtAuthGuard` + `EntitlementGuard` + `PermissionsGuard`; tenant isolation preserved; unknown modules fail closed.
- Sensitive ops audited via `PlatformAuditService` (`PLAN_CORE_SYNCED`, `OVERRIDE_CREATE`, `MODULE_ENABLED/DISABLED`, plan CRUD). No secrets recorded.

## 8. Migration
- **No schema change** → **no migration file created or applied**. Existing tenants/subscriptions/entitlements untouched.

## 9. Tests & results
- Added: `entitlement-keys.spec.ts`, `provisioning.spec.ts`, `entitlement-explain.spec.ts`.
- `prisma validate`: PASS · `typecheck`: PASS · `npm test`: **24 suites / 261 tests PASS** · `build` + `check:esm`: PASS (6/6).

## 10. Remaining product decisions
- PRO/ENTERPRISE numeric limits & pricing (not invented).
- Final add-on key: `agency` vs `marketing`.
- Classification of Facilities / Automation / Custom Modules.
- Default plan when `CompaniesService.create` runs with no active plan (currently `NO_ACTIVE_PLAN`).

## 11. Remaining blockers
- No production seed for plans/modules (manual provisioning via Platform Admin required).
- Live DB verification blocked (migration `20261206160000_communication_rem_fm_agency_custom` remains unapplied; no DB access performed).
- Email/SMTP for password reset (external).