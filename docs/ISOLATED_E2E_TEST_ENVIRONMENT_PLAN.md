# Isolated E2E Test Environment Plan

**Date**: 2026-12-06
**Type**: READ-ONLY plan. No DB/branch created, no writes, no schema/migration changes, no S3 config, no deploy/commit. No secrets.
**Goal**: Safe, reproducible DB E2E for the 8 new modules without touching shared Neon `neondb`.

## 1. Current test infrastructure (inspected)
- **Unit/controller (mocked)**: `jest.config.cjs` → `testMatch ["**/*.spec.ts"]`, `roots src`, Prisma mocked. `npm test` = 24 suites / 261 tests, **no DB**.
- **E2E (DB)**: `test/jest-e2e.json` → `rootDir ..`, `roots test`, `testMatch ["**/*.e2e-spec.ts"]`, ts-jest `tsconfig.json`, 60s timeout. Specs boot full `AppModule` via `@nestjs/testing` + `supertest`, connect to **`DATABASE_URL`** (currently shared Neon), and:
  - Guard: `NODE_ENV === "production" ? describe.skip`.
  - Setup: create tenants A/B with unique `Date.now()` suffixes; create plan/module/entitlement/subscription/companyModule.
  - Cleanup: `afterAll` `deleteMany` by `companyId`/`planId`/`userIds` (manual, not transaction-rollback).
- **Existing e2e specs** (`test/`): app, auth-profile, users, work-locations, tasks(+security,+concurrency), projects, hr(+gaps), finance(+payments), crm-(customers/leads/deals/activities/notifications), attendance-(current/domain/geo), platform, one-account-one-company.
- **Storage**: `S3StorageAdapter` (SigV4) unit-tested with **mocked `fetch`** (`s3-storage.adapter.spec.ts`); no live provider.
- **No** shared fixtures/factories or global cleanup utility; each spec self-provisions and self-cleans.

**Gap**: the 8 new modules have **no** e2e specs; existing e2e specs write to whatever `DATABASE_URL` points to (shared Neon).

## 2. Recommended test environment
- **Primary**: a **disposable Neon branch** (separate branch/database, e.g. `neondb_e2e`) created by the operator, with its **own** `DATABASE_URL`. Never the shared `neondb`.
- **Alternative**: a local/temporary PostgreSQL (Docker) for full isolation.
- The E2E run uses a **separate env file** (e.g., `.env.e2e`) so the shared `.env` is never used for writes.
- Target is verified **before every run** (identity gate, §3).

## 3. Safety controls
1. **Identity gate**: before any test, connect and assert `current_database()` equals the expected disposable name (from `E2E_EXPECTED_DB`); abort if mismatch or if it equals `neondb`/production.
2. **Explicit opt-in**: tests refuse to run unless `E2E_ALLOW_DB_WRITES=true` **and** `E2E_DISPOSABLE_DB=true`.
3. **NODE_ENV=test** (never production); keep the existing `describe.skip` guard.
4. **Unique suffixes** per run (existing pattern) to avoid collisions.
5. **Cleanup**: per-spec `afterAll` `deleteMany` (existing) + optional global `afterAll` that truncates only the disposable DB's test tables.
6. **Schema reset on disposable only**: `prisma migrate deploy` (or `migrate reset` **only** on the disposable DB) before the run — never on shared.
7. **No secrets**: credentials only in `.env.e2e` (gitignored); never printed.
8. **Refuse shared target**: hard block if `current_database()` is `neondb` or host contains `neon.tech` **and** db is `neondb`.

## 4. Required configuration variables (names only)
- `DATABASE_URL` — **disposable** test DB connection (separate from shared).
- `E2E_DISPOSABLE_DB` — boolean gate (must be true).
- `E2E_ALLOW_DB_WRITES` — boolean gate (must be true).
- `E2E_EXPECTED_DB` — expected `current_database()` value for the identity gate.
- `NODE_ENV` — `test`.
- `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS` — test values.
- `CORS_ALLOWED_ORIGINS`, `CORS_CREDENTIALS` — test values.
- `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS` — test values.
- `STORAGE_PROVIDER`, `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` — only for live storage tests (optional).

## 5. Test matrix (8 modules)
Each row: Setup → Assertions → Cleanup. All use tenants A & B (unique suffix), auth tokens, and per-company plan/entitlement.

| Module | Setup | Key assertions | Cleanup |
|---|---|---|---|
| **Chat & Realtime** | A/B users+memberships; create DM conversation (A) with participants A1,A2; entitlement `chat` (shared) | create conversation; participant list; send message; read state; **B cannot read A conversation** (403/404); WS typing only to participants; cross-tenant WS upgrade rejected | delete messages/participants/conversations/presence |
| **Meetings** | A/B; create meeting (A) with attendees | create; list (tenant-scoped); update; cancel; **B cannot access A meeting**; attendee RBAC | delete meetings |
| **Real Estate** | A/B; entitlement `real_estate` (GRANT) for A only | property→building→unit→lease→installment→payment (idempotent)→deposit→expense→inspection; **B (no entitlement) 403**; tenant scoping; payment idempotency | delete rem_* by companyId |
| **Facilities** | A/B; create facility/asset/vendor/pm/work-order | CRUD; work-order status state machine; **B cannot access A**; DTO rejects unknown fields | delete fm_* by companyId |
| **Agency** | A/B; entitlement `agency` for A only | campaign create; budget revision; expense; deliverable; status transitions; **B 403**; tenant scoping | delete mkt_* by companyId |
| **Automation** | A/B; create rule/event | event idempotency (unique `companyId,eventKey`); overdue-invoice scanner (dry, no external); tenant scoping | delete automation_* |
| **Custom Modules** | A/B; create definition (fields) | create record; **field validation** (required/type/unknown); tenant-scoped records; update validation | delete custom_module* |
| **Notifications** | A/B; create notifications for A user | list (own only); unread count; mark read (ownership); **B cannot mark A's**; preferences | delete AppNotification/NotificationPreference |

Cross-cutting (every module): unauthenticated → 401; missing company context → fail closed; RBAC atom denial → 403; entitlement denial → 403; DTO forbidNonWhitelisted → 400; tenant A↔B isolation.

## 6. Setup & cleanup strategy
- **Per run**: on the **disposable** DB only → `prisma migrate deploy` (schema current); identity gate; then run `jest --config test/jest-e2e.json`.
- **Per spec**: unique `suffix`; provision tenants A/B + plan/module/entitlement/subscription/companyModule; `afterAll` deletes by `companyId`/`planId`/`userIds` (existing pattern).
- **Global safety net** (optional): `afterAll` truncates the disposable DB test tables (never shared).
- **Repeatability**: unique suffixes + full cleanup → idempotent re-runs.

## 7. Storage integration test plan (no external config now)
- **Mocked (default)**: extend `s3-storage.adapter.spec` — upload returns key/url; download returns buffer; delete; **invalid keys** (traversal/absolute/encoded/repeated slash) rejected; missing object → NotFound; provider failure → InternalServerError.
- **Live (optional, operator-configured)**: with `STORAGE_*` set to a test bucket → upload→download→delete round-trip; tenant/object key ownership (keys namespaced per company); missing object 404; forced provider error handling. **Not configured in this task.**

## 8. Exact execution sequence (requires approval; not executed)
1. Operator creates a **disposable** Neon branch/DB (or local Postgres) and `.env.e2e` with the §4 names.
2. `E2E_DISPOSABLE_DB=true E2E_ALLOW_DB_WRITES=true E2E_EXPECTED_DB=<disposable> npx prisma migrate deploy` (disposable only).
3. Add e2e specs for the 8 modules under `test/` following the §5 matrix.
4. `E2E_DISPOSABLE_DB=true E2E_ALLOW_DB_WRITES=true npx jest --config test/jest-e2e.json`.
5. Verify cleanup (read-only count = 0 for test tenants) and `prisma migrate status` unchanged on shared.

## 9. Blockers
- **No disposable DB/branch or credentials** provided (must be created by operator; not done here).
- 8 module e2e specs **do not exist yet** (to be authored).
- Live S3/R2 **not configured** (storage E2E limited to mocked).
- Shared `neondb` must remain untouched — enforced by the identity gate + separate env.

## 10. Conclusion
Use a **disposable Neon branch/DB with a separate `.env.e2e`**, gated by `E2E_DISPOSABLE_DB`/`E2E_ALLOW_DB_WRITES` and a `current_database()` identity check; keep the existing unique-suffix + `afterAll` cleanup; add 8 module e2e specs per the matrix. Shared Neon is never used for writes. Awaiting approval and a provisioned disposable DB.