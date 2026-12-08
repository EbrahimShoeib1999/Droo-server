# Plan & Entitlement Admin API Contract

**Purpose**: Enable a future Platform Admin UI to manage plans, usage limits, add-ons, and company overrides **without hardcoded module lists or plan logic**. All endpoints are under the global prefix `/api/v1`, require a Platform Admin Bearer JWT, and are guarded by `PlatformAdminGuard` (+ `RequirePlatformPermission` where noted). Responses use the standard envelope `{ data, message }`.

Module keys are data-driven (`ModuleCatalog.key`); the UI must fetch them from `GET /platform/modules` rather than hardcoding.

---

## 1. Plans

### GET /api/v1/platform/plans
- **Permission**: Platform Admin (base gate).
- **Response**: `data: SubscriptionPlan[]` (each with `entitlements` and `_count.subscriptions`).
- **Example**:
```json
{ "data": [ { "id": "pl_1", "code": "STARTER", "name": "Starter", "maxUsers": 20, "maxBranches": 3, "storageQuotaMb": 5120, "isActive": true, "entitlements": [ { "moduleKey": "crm", "isIncluded": true } ] } ], "message": "ok" }
```

### POST /api/v1/platform/plans
- **Permission**: `plans.write`.
- **Request DTO (CreatePlanDto)**:
```json
{
  "code": "PRO", "name": "Pro", "nameAr": "احترافي", "description": "…",
  "currency": "SAR", "priceMonthly": 0, "priceYearly": 0,
  "maxUsers": 50, "maxBranches": 10, "storageQuotaMb": 20480, "trialDays": 14,
  "isPublic": true, "isActive": true,
  "moduleKeys": ["crm","tasks","hr_core","finance","projects"]
}
```
- **Validation**: `code` unique; numeric limits `>= 0` (0 = UNLIMITED, see §6); `moduleKeys` optional (creates entitlements).
- **Error**: `409` if `code` exists; `400` validation.

### PUT /api/v1/platform/plans/:id
- **Permission**: `plans.write`.
- **Request DTO (UpdatePlanDto)**: any subset of CreatePlanDto fields (limits, pricing, `isActive`, etc.).
- **Notes**: `isActive=false` deactivates the plan for new subscriptions (existing subscriptions unaffected).

### POST /api/v1/platform/plans/:planId/sync-core
- **Permission**: `plans.write`.
- **Effect**: Idempotently ensures all **core** modules (`crm, tasks, hr_core, finance, projects`) are `isIncluded=true` on the plan. Does not remove add-on entitlements.
- **Response**: `data: { planId, planCode, coreModules: string[] }`.

### POST /api/v1/platform/plans/:planId/entitlements/:moduleKey
### DELETE /api/v1/platform/plans/:planId/entitlements/:moduleKey
- **Permission**: `plans.write`.
- **Effect**: Add/remove a module entitlement on the plan (used for optional add-ons at plan level).

---

## 2. Company effective access & history

### GET /api/v1/platform/companies/:companyId/effective-access
- **Permission**: Platform Admin (base gate).
- **Response**: `data: Array<{ moduleKey, allowed, reason }>` for every active catalog module.
- **Reason values**: `ALLOWED`, `PLATFORM_GRANT`, `NO_SUBSCRIPTION`, `PLATFORM_DENY`, `SUBSCRIPTION_SUSPENDED`, `SUBSCRIPTION_EXPIRED`, `PLAN_NOT_INCLUDED`, `COMPANY_DISABLED`.
- **Example**:
```json
{ "data": [ { "moduleKey": "crm", "allowed": true, "reason": "ALLOWED" }, { "moduleKey": "real_estate", "allowed": false, "reason": "PLAN_NOT_INCLUDED" } ], "message": "ok" }
```

### GET /api/v1/platform/companies/:companyId/subscription-history
- **Permission**: Platform Admin (base gate).
- **Response**: `data: SubscriptionHistory[]` (old/new plan/status, reason, actor, createdAt).

---

## 3. Per-company overrides (add-ons)

### POST /api/v1/platform/overrides
- **Permission**: `overrides.write`.
- **Request DTO (PlatformOverrideDto)**:
```json
{ "companyId": "c_1", "moduleKey": "real_estate", "overrideType": "GRANT", "reason": "approved add-on", "expiresAt": null }
```
- **Validation**: `overrideType` ∈ {`GRANT`,`DENY`}; `moduleKey` must exist in catalog; `expiresAt` optional ISO date.
- **Precedence**: active `DENY` > active `GRANT` > plan entitlement > CompanyModule toggle.
- **Example error**: `404` module not in catalog; `403` missing `overrides.write`.

### GET /api/v1/platform/overrides
- **Permission**: Platform Admin (base gate). Paginated (`page`,`limit`).

### POST /api/v1/platform/company-modules/:companyId/:moduleKey/enable
### POST /api/v1/platform/company-modules/:companyId/:moduleKey/disable
- **Permission**: Platform Admin (base gate).
- **Effect**: Tenant operational toggle (`CompanyModule.isEnabled`). Enable requires plan entitlement OR an active GRANT override; disable is always allowed (except active DENY).

---

## 4. Catalog

### GET /api/v1/platform/modules
- **Permission**: Platform Admin. Returns `ModuleCatalog[]` (the UI's source of truth for module keys).

### POST /api/v1/platform/modules  (UpsertModuleDto: key,name,nameAr,description,category,icon,isActive)
### PUT /api/v1/platform/modules/:id
### DELETE /api/v1/platform/modules/:id
- **Permission**: Platform Admin (base gate). Deletion blocked if plan entitlements exist.

---

## 5. Subscription management (existing)
- Subscription plan/status change and history are managed via the existing platform subscription endpoints (plan change writes `SubscriptionHistory`). Use `GET /companies/:companyId/subscription-history` to view transitions.

---

## 6. Usage-limit semantics (contract)
- `null` / omitted → **UNSET** (not configured; UI must show "not configured", must not imply unlimited).
- `0` → **UNLIMITED** (explicit).
- `> 0` → **LIMITED** to that number.
- Negative values are invalid (treated as UNSET).

## 7. Common error shape
```json
{ "statusCode": 403, "message": "Not platform staff or missing required permission" }
```