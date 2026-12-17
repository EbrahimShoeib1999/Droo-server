# D-Arrow Backend (NestJS)

The target backend of the D-Arrow platform transformation — a NestJS modular monolith (REST now, WebSockets later) over PostgreSQL/Prisma. This package is the **Phase 2 foundation** (tasks T2.1–T2.4). Governing design: `../docs/transformation/phase-1/` (owner-approved 2026-11-11).

## Setup from a fresh checkout

Run these in order. `prisma generate` comes **before** `npm run build`: the Prisma
client in `node_modules` is generated from `prisma/schema.prisma`, and a stale
client fails `tsc` on the fields the schema added (for example
`src/finance/invoices.service.ts` assigning a nullable `invoiceNumber`).

```bash
cp .env.example .env          # then set DATABASE_URL (and DATABASE_TEST_URL for the tests)
npm ci                        # .npmrc sets legacy-peer-deps, so a plain npm ci resolves
npx prisma generate           # generates the client from prisma/schema.prisma
npx prisma migrate deploy     # applies every committed migration, in order
npm run build                 # tsc + the ESM entry-point check
npm run start                 # or: npm run dev
```

- **`prisma db push` is forbidden.** The migrations in `prisma/migrations/` are the
  source of truth for the schema; `db push` writes a schema that no migration
  describes, so a fresh database built from the migrations stops matching the one
  that was pushed. Schema changes land as a new migration committed with the code.
- `npx prisma migrate deploy` is the only way to build a database. It is safe to run
  on an existing database: it applies what is missing and changes nothing else.
- Optional demo data: `npm run seed:demo` builds one Saudi company (SAR,
  Asia/Riyadh, 15% VAT, ZATCA VAT numbers on the company and its business
  customers) with users, chart of accounts, journals, customers, vendors,
  products, employees, projects, invoices and a posted payroll run. It is
  idempotent, so running it twice changes nothing. `npm run db:seed` is a
  different script: it syncs the RBAC manifest into the database.

## ZATCA (Saudi e-invoicing, phase 1)

- A tax invoice is issued only for a company that has a VAT number (15 digits,
  starting and ending with 3) and a commercial register or Baladi licence. Post
  answers 400 with the missing field when either is absent, instead of printing a
  document with no seller identity.
- The QR is generated on the server when the invoice is issued
  (`POST /finance/invoices/:id/post` or `/finance/documents/invoices/:id/post`),
  in the same transaction that assigns the invoice number, and stored on the
  invoice row with the seller identity and the moment it was made from.
- The post response carries `qrCode` (Base64), also aliased as `zatcaQr` and
  `qr`. `GET /finance/invoices/:id/qr` returns the code with its five tags
  decoded and `verified: true` when re-generating it from the stored invoice
  gives the same string.
- Format: Base64 over TLV, one length byte per value, UTF-8. Tag 1 seller name,
  2 seller VAT number, 3 issue timestamp (`2022-02-21T12:13:57Z`), 4 invoice
  total including VAT, 5 VAT total. Amounts carry two decimals. Tags 6-9 belong
  to phase 2 and are not produced.
- The readable seller identity travels with the invoice: `sellerName`,
  `sellerVatNumber`, `sellerAddress`, `sellerCrNumber`. They are snapshotted on
  the row when it is issued, from the same company row the QR was made from, and
  returned by `GET /finance/invoices/:id`, the list, and the post response. A
  draft shows the company's current values instead.
- Posting is refused when the company has no address: the printed tax invoice
  has to show one.
- `npm run check:date-bounds` and the QR helpers live in
  `src/finance/zatca-qr.ts`; `encodeZatcaQr`/`decodeZatcaQr` are what the tests
  and the demo seed use.

## Commands

| Command | Purpose |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Run the API locally with watch reload (`tsx watch`) |
| `npm run build` | Compile with strict TypeScript to `dist/` (run `npx prisma generate` first) |
| `npm run start` | Run the compiled build |
| `npm run typecheck` | Type-check without emitting (includes `prisma/seed.ts`) |
| `npm run test` | Unit tests (`src/**/*.spec.ts`) |
| `npm run test:e2e` | End-to-end tests (`test/**/*.e2e-spec.ts`) |
| `npm run db:generate` | Generate the Prisma client from `prisma/schema.prisma` |
| `npm run db:migrate` | Create/apply a dev migration (`prisma migrate dev`) |
| `npm run db:deploy` | Apply committed migrations (`prisma migrate deploy`) |
| `npm run db:seed` | Sync the RBAC manifest into the DB (`prisma/seed.ts`) |

### Platform notes (verified on Node 24)

- **NestJS 12 packages are ESM-only** (`"type": "module"`). Node ≥ 22.12 loads them from CommonJS output via native `require(esm)`, so the app runs as plain CommonJS — but Jest implements its own module registry and needs Node's `--experimental-vm-modules` capability to do the same. Both test scripts invoke Jest through `node --experimental-vm-modules` (the "VM Modules is an experimental feature" warning on test runs is expected).
- **`class-validator` + `class-transformer` are required peers** of `ValidationPipe` (not auto-installed by Nest) — both are declared as direct dependencies.
- This package requires Node ≥ 20 in general, but the test scripts assume Node ≥ 22.12 (native `require(esm)`).

## Configuration

All configuration is validated by Zod at boot (`src/config/env.ts`) — invalid values fail fast with a list of every problem; nothing starts half-configured. Copy `.env.example` to `.env` for local values (gitignored); real environment variables always win over the file.

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PORT` | `3001` | API listen port |
| `DATABASE_URL` | — | PostgreSQL connection string; required from T2.2 onward (see below) |

## Local database (owner decision, revised 2026-11-11)

Development and testing use the owner's **existing local PostgreSQL 18 service** (`postgresql-x64-18`, `localhost:5432`; `psql` lives at `C:\Program Files\PostgreSQL\18\bin`, not on `PATH`). An earlier isolated-Docker design was superseded before any container was ever started — no Docker, Neon, or any other external database is used anywhere in this repo.

- a dedicated `darrow` role: login, **non-superuser**, with `CREATEDB` (used only by Prisma `migrate dev` for its ephemeral shadow database)
- two databases owned by `darrow`: `darrow_dev` (app + migrations) and `darrow_test` (test harness)
- the test harness (T2.3) hard-asserts before connecting that the test URL points at `darrow_test` on `localhost:5432` — anything else aborts all tests

Credentials live **only** in `backend/.env` (gitignored — verified via `git check-ignore`): `DATABASE_URL` (→ `darrow_dev`) and `DATABASE_TEST_URL` (→ `darrow_test`). No committed file ever contains a credential, and credentials are never printed.

**Standing rule:** this server also hosts the owner's unrelated `dearrow` database. D-Arrow tooling must never connect to, modify, or drop `dearrow` (or `postgres`); migrations and seeds run only against `darrow_dev` / `darrow_test`. A full local reset means dropping and recreating the two `darrow_*` databases (owner-invoked only).

## Wire contract

The API matches the frontend's existing contract in `../src/types/api.types.ts` **exactly** — this is the preservation requirement. (Design doc 01 sketched a `{ success, data | error }` envelope from an inaccurate description of that file; the implemented contract follows the real types. See the Phase 2 report, erratum 2.)

- Base path: **`/api/v1`**
- Success: `{ "data": <payload>, "message": <string> }` — `ApiResponse<T>`; the message comes from the `@ResponseMessage()` route decorator (default `"OK"`)
- Error: `{ "message": <string>, "statusCode": <number>, "errors"?: Record<string, string[]> }` — `ApiError`; internal details never leave the server (5xx details are logged server-side only)
- Paginated payloads are `PaginatedResponse<T>` (`{ data, total, page, pageSize, totalPages }`) carried inside `data`
- Every response carries an `x-request-id` header (echoed from the request when the client sends one); request logs include it

## Layout

```
prisma/
  schema.prisma     DB schema (identity, tenancy, RBAC, invitations, audit) — versioned migrations
  seed.ts           RBAC manifest sync (D8) — rebuilds Permission/RolePermission, records checksum
src/
  main.ts            boot entry — exported bootstrap(), require.main guard, fail-fast env
  app-setup.ts       single place defining runtime conventions (used by prod AND tests)
  app.module.ts      root module
  config/            Zod env validation + global ENV provider (ENV_TOKEN)
  permissions/       manifest.ts — verbatim port of the frontend permission manifest (70 atoms, 320 grants)
  common/
    decorators/      @ResponseMessage() — sets the ApiResponse message
    filters/         HttpExceptionFilter → ApiError envelope
    interceptors/    request logging (x-request-id) + ApiResponse envelope
    request-id.ts    shared x-request-id resolution (interceptor + filter)
  health/            GET /api/v1/health (liveness)
test/
  app.e2e-spec.ts    e2e: health envelope, 404 envelope, boot-fail on poisoned env
```

## Deliberate Phase 2 boundaries

- **No auth guards and no database access yet** — the guard/tenant/permissions skeletons arrive in T2.4 and are hardened with real auth in Phase 3. Nothing here trusts or reads client-supplied company/user identity.
- The full pipeline order (validation → auth → tenant → permissions → entitlement → audit, doc 01 §4) is assembled in `configureApp` as those pieces land.
