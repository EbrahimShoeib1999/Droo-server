# Entitlement Provisioning Audit — Droo-server

**Date**: 2026-12-06
**Type**: READ-ONLY audit. No code/schema/DB/plan/subscription changes; no migration applied; no deploy/commit; no secrets.
**Rule honored**: A module is only marked "entitled/provisioned" where verified in source. Unknowns are flagged `PRODUCT DECISION REQUIRED`.

---

## 1. Existing architecture (exact source paths)

| Concern | File |
|---|---|
| `ModuleCatalog` model | `prisma/schema.prisma:1270` (fields: `key @unique`, `name`, `nameAr`, `description`, `category`, `isActive`) |
| `SubscriptionPlan` model | `prisma/schema.prisma:1288` (`code @unique` e.g. STARTER/PRO/ENTERPRISE/LEGACY_GRANDFATHERED, `maxUsers`, `maxBranches`, `storageQuotaMb`, `trialDays`, `isActive`, `isPublic`) |
| `PlanEntitlement` model | `prisma/schema.prisma:1312` (`planId`, `moduleKey`, `isIncluded`, `@@unique([planId,moduleKey])`) |
| `Subscription` model | `prisma/schema.prisma:1327` (`companyId @unique`, `planId`, `status`, `currentPeriodEnd`, …) |
| `PlatformModuleOverride` | `prisma/schema.prisma:1370` (GRANT/DENY per company+module) |
| `CompanyModule` | `prisma/schema.prisma:1390` (tenant operational toggle `isEnabled`) |
| `RequireModule` decorator | `src/entitlements/require-module.decorator.ts` (`REQUIRE_MODULE_KEY = "requireModule"`) |
| `EntitlementGuard` | `src/entitlements/entitlement.guard.ts` (no-op if no `@RequireModule`; else `hasModuleAccess`) |
| `EntitlementService.hasModuleAccess` | `src/entitlements/entitlement.service.ts:21` (fail-closed; **no cache** — queries DB live) |
| Platform plan/module/entitlement admin | `src/platform/platform.controller.ts` (plans CRUD ~695-830, `POST/DELETE plans/:planId/entitlements/:moduleKey` ~845-892, subscription plan change ~950-990, module catalog CRUD ~1030-1140, overrides ~1190-1360) |
| New company via registration | `src/auth/auth.service.ts:101` (assigns STARTER, else first active plan; creates `Subscription` + `CompanyModule` from entitlements) |
| New company via Companies API | `src/companies/companies.service.ts:28` (**creates NO subscription/plan**) |
| Reconciliation backfill | `src/reconciliation/reconciliation.service.ts:37` (LEGACY_GRANDFATHERED, else first active) |
| Only plan/module seed | `seed-platform-data-v2.ts` (**dev-only**, hardcoded `postgresql://…localhost…` at line 13; uses stale fields `nameEn`/`minPlanCode`/`dependencies` not in current model) |

**Key facts**
- `hasModuleAccess` returns **false** when: no `Subscription`, subscription lifecycle not active, plan lacks the `moduleKey`, tenant `CompanyModule.isEnabled=false`, or an active `DENY` override. → **fail-closed**.
- `EntitlementService` has **no cache**; every check hits the DB, so plan/override/toggle changes take effect immediately (no invalidation needed).
- There is **no committed production seed** that provisions `ModuleCatalog` + `SubscriptionPlan` (STARTER/PRO/ENTERPRISE) + `PlanEntitlement`. Plans/modules are created manually via the platform admin API (or the outdated dev seed).

## 2. Actual module keys in the system

Module keys **referenced by backend code** (via `@RequireModule`): `crm`, `tasks`, `hr_core`, `finance`, `projects`.
Module keys **referenced only by the dev seed**: `custom_modules`, `hr_attendance` (the latter is not used by any guard).
Module keys **documented** in `ModuleCatalog.key` comment: `crm`, `tasks`, `hr_core`, `finance`, `custom_modules`.
**No catalog key is referenced in code** for: real estate, facilities, agency/marketing, automation, chat, meetings, notifications.

## 3. Actual plan assignments (verified in source)

The only source that assigns plan→module access is the **dev-only** `seed-platform-data-v2.ts`:
- `FREE` → `crm`, `tasks`
- `STARTER` → `crm`, `tasks`, `hr_core`
- **No `PRO` / `ENTERPRISE` plan is defined anywhere in source.**

`AuthService.register` assigns **STARTER** (fallback: first active plan) and copies that plan's entitlements into `CompanyModule`. `CompaniesService.create` assigns **no** plan. `reconciliation` assigns **LEGACY_GRANDFATHERED** (fallback: first active).

> Any statement about PRO/ENTERPRISE access is **not verifiable in source** → `PRODUCT DECISION REQUIRED`.

## 4. Missing catalog entries

No `ModuleCatalog` rows are provisioned by committed migrations/seeds for: `real_estate`, `facilities`, `agency` (or `marketing`), `automation`, `chat`, `meetings`, `notifications`, `projects`, `finance` (only the dev seed), `custom_modules` (only the dev seed). A fresh production DB has an empty catalog until an admin creates entries.

## 5. Current enforcement coverage

| Controller group | `@RequireModule` | `EntitlementGuard` |
|---|---|---|
| CRM (all) | `crm` | ✅ |
| Tasks (all) | `tasks` | ✅ |
| HR (employees, attendance, leave, work-locations, late-policies, balances) | `hr_core` | ✅ |
| Finance (invoices, invoice-payments) | `finance` | ✅ |
| Projects (projects, project-attachments) | `projects` | ✅ |
| Real Estate / Facilities / Agency / Custom Modules / Automation / Chat / Meetings / Notifications | ❌ none | ❌ (no-op) |

## 6. Existing tenant compatibility risks

- **Companies created via `CompaniesService.create` have no `Subscription`** → every `@RequireModule` endpoint returns 403 today (pre-existing, fail-closed; no data leak but broken UX).
- **Registration** creates a subscription only if an active plan exists; if none, the company has no subscription (403 on gated modules).
- **No production plan/module seed** → a fresh DB must be provisioned manually before any gated module works.
- **Plan downgrade / entitlement removal** takes effect immediately (fail-closed) because there is no cache — good for security, but can surprise tenants mid-session.
- **Enabling `@RequireModule` on the new verticals now would 403 all existing tenants** (no catalog/entitlement rows) — this is why it was deferred.
- **Dev seed is stale** (wrong fields, localhost URL, missing PRO/ENTERPRISE) — must not be used for production provisioning.

## 7. Proposed provisioning matrix

`PRODUCT DECISION REQUIRED` = not defined in source.

| Module | Classification | Actual Catalog Key | STARTER | PRO | ENTERPRISE | Existing Tenant Impact |
|---|---|---|---|---|---|---|
| Projects | Core (product) | `projects` | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Gated; tenants w/o entitlement 403 |
| CRM | Core (product) | `crm` | ✅ (dev seed) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Gated |
| Tasks | Core (product) | `tasks` | ✅ (dev seed) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Gated |
| HR / People | Core (product) | `hr_core` | ✅ (dev seed) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Gated |
| Attendance | Core (product) | `hr_core` (shares) | ✅ (via hr_core) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Gated |
| Finance | Core (product) | `finance` | ❌ (not in STARTER seed) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Gated; STARTER lacks finance |
| Core company admin | Core (product) | (no key; not gated) | n/a | n/a | n/a | Not gated |
| Real Estate | Optional vertical (product) | `real_estate` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Agency / Marketing | Optional vertical (product) | `agency`/`marketing` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Facilities | **PRODUCT DECISION REQUIRED** (core vs optional) | `facilities` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Automation | **PRODUCT DECISION REQUIRED** | `automation` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Custom Modules | **PRODUCT DECISION REQUIRED** (core vs optional) | `custom_modules` (dev seed only) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Chat | **PRODUCT DECISION REQUIRED** (core/platform vs optional) | `chat` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Meetings | **PRODUCT DECISION REQUIRED** (core/platform vs optional) | `meetings` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |
| Notifications | **PRODUCT DECISION REQUIRED** (platform capability vs optional) | `notifications` (not provisioned) | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | PRODUCT DECISION REQUIRED | Not gated today |

## 8. Product decisions required

1. Final module key for Agency/Marketing (`agency` vs `marketing`) and whether Facilities/Automation/Custom Modules/Chat/Meetings/Notifications are **core**, **optional**, or **platform** capabilities.
2. Exact STARTER/PRO/ENTERPRISE → module assignments (no source evidence for PRO/ENTERPRISE).
3. Whether Finance is included in STARTER (currently not in the dev seed).
4. Default plan for `CompaniesService.create` (currently none) and whether registration should fail if no active plan exists.
5. Whether existing tenants with no subscription should be backfilled (reconciliation) or left fail-closed.

## 9. Recommended implementation sequence

1. **Provision catalog + plans** (via platform admin API or a reviewed, idempotent production seed): create `ModuleCatalog` rows and STARTER/PRO/ENTERPRISE plans with `PlanEntitlement` rows per the approved matrix.
2. **Backfill** `Subscription` + `CompanyModule` for existing companies (reconciliation) so current tenants keep working.
3. **Fix `CompaniesService.create`** to assign the default plan (or require platform provisioning).
4. **Enable `@RequireModule` + `EntitlementGuard`** on Real Estate and Agency (optional verticals) first — lowest blast radius.
5. Then enable on Facilities/Automation/Custom Modules/Chat/Meetings/Notifications once classified.
6. Add a **production seed** (idempotent, env-driven) and retire the stale dev seed.

## 10. Tests required before enabling new guards

- Unit: `EntitlementService.hasModuleAccess` matrix (no sub / wrong lifecycle / plan lacks key / CompanyModule disabled / GRANT / DENY / expired override).
- Integration: each newly gated controller returns 403 without entitlement and 200 with entitlement (per module).
- Regression: existing tenants (STARTER) retain access to `crm`/`tasks`/`hr_core`; Finance 403 for STARTER unless granted.
- Provisioning: registration and `CompaniesService.create` produce a subscription + correct `CompanyModule` rows.
- Plan change: upgrade grants / downgrade revokes immediately (no cache).
- Tenant isolation: cross-tenant module access denied.

## 11. Firebase cross-check

- Backend `src/` contains **zero** `firebase`/`firestore`/`firebaseUid` references (verified by search). Module access and subscription checks are **100% PostgreSQL/Prisma**; no Firebase dependency exists for entitlements. (Frontend Firebase usage is out of scope for this task.)

---

### Unknowns (explicitly not claimed)
- PRO/ENTERPRISE module assignments — **not defined in source**.
- Catalog existence for the new verticals — **not provisioned** by any committed migration/seed.
- Classification of Facilities/Automation/Custom Modules/Chat/Meetings/Notifications — **product decision required**.
- Live tenant subscription state — **not queried** (read-only; no DB access performed).

---

## 12. Implementation Status (2026-12-06)

Approved decisions implemented (backend only; no DB writes; no migration):

- **Core modules** (`crm, tasks, hr_core, finance, projects`) defined in `src/entitlements/entitlement-keys.ts`; `POST /platform/plans/:planId/sync-core` ensures them on any plan (idempotent). Attendance shares `hr_core` (no separate key).
- **Optional add-ons** `real_estate`, `agency` now enforced via `@RequireModule` + `EntitlementGuard` on their controllers (fail-closed until a plan entitlement or GRANT override exists). Not auto-enabled for existing tenants.
- **Shared** (`chat`, `meetings`, `notifications`) and **unclassified** (`facilities`, `automation`, `custom_modules`) left unchanged (no guards).
- **Usage limits**: `resolveLimit` (UNSET/UNLIMITED/LIMITED) in `entitlement-keys.ts`.
- **Provisioning**: `ProvisioningService` (`src/entitlements/provisioning.service.ts`) used by `AuthService.register` and `CompaniesService.create` — consistent, transactional, idempotent; no duplicate subscriptions; never grants add-ons.
- **Explainability**: `EntitlementService.explainAccess` / `getEffectiveAccess`; endpoints `GET /platform/companies/:companyId/effective-access` and `.../subscription-history`.
- **Audit**: new admin ops use existing `PlatformAuditService` (`PLAN_CORE_SYNCED`, override/module actions).
- **No schema change** → no migration.
- **Tests**: 24 suites / 261 pass. **Typecheck/build/ESM/prisma validate pass.**

Remaining product decisions (unchanged): PRO/ENTERPRISE limits & pricing; final `agency` vs `marketing` key; classification of Facilities/Automation/Custom Modules; default plan for `CompaniesService.create` if no active plan.