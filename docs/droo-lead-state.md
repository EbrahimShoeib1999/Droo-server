# Droo — state of `feat/module-platform` (merged to `main`)

Updated: 2026-12-18 19:16 (Africa/Cairo)

## Merged to `main` and pushed
- Droo-server `main` = `7b92e647e7ec20081971fc3b09ac0cd07f0b0037`
- New-Droo `main` = `012a2352a54617d7dbd77b51d7cf5faa5004bc4e`
- `git status` clean in both. `feat/retail-module` is **not** included (still in progress).

## Measured green
- Suspended/trial screen: one honest screen, shell hidden, **0 module requests after sign-in**; subscription panel (plan, account state, period end); support button is a real `wa.me` link from platform settings, and disappears with «كلّم مسؤول الشركة عندك» when unconfigured.
- Module switch both directions: disable writes the platform DENY; **enable clears it even when the module is not on the plan**; the tenant stays closed with `PLAN_NOT_INCLUDED`.
- Old invoice with `customerId = null` (set by SQL) → `400 INVOICE_CUSTOMER_REQUIRED`, stays DRAFT.
- Payroll: empty period → `400 PAYROLL_RUN_EMPTY`; zero-total run → `400 PAYROLL_RUN_ZERO`; normal run posts (200, total 20000).
- H10 leases: five simultaneous creations on one unit → 1 accepted, 4 refused in Arabic; 1 open lease; activation stays single.
- Deduction chain: payslip carries the case, run total = payslips, entry balanced, reversal -500 in the open period, «الفترة» column reads «ديسمبر 2026».
- Two 5xx closed: unknown platform notification → `404 NOTIFICATION_NOT_FOUND`; bad date → `400 INVALID_DATE`; a real date still 201.
- Fresh empty database: `migrate deploy` + `seed` + `seed-demo` pass.
- `prisma migrate diff --from-migrations --to-schema-datamodel` → **No difference detected**.
- Permission lists: a load-time invariant plus `scripts/check-permission-atoms.mjs` refuse an empty atom (the `"portals.school",,,,,` defect); current result `4 files, no empty slots`.

## Open — known, not closed
1. **Jest cannot load 60 of 68 specs** (`Must use import to load ES Module: @nestjs/common`). Only 8 suites / 55 tests run; 633 declared test cases never execute. Fix = jest config + Node ESM, its own round. Until then "all tests green" means 8 files.
2. **`vite build` / Vercel preview not verified.** This machine has 2 GB RAM and no Vercel CLI or token: `vite build` is OOM-killed (exit 137) at both 2 GB and 6 GB heaps. `tsc` is at the approved baseline (247/247, 0 new) and the date and permission checks pass, but the production bundle was never produced here. Needs a Vercel token (via vault) or `vercel --preview` from a machine with one.
3. **Production untouched**: no Vercel `--prod`, no alias change. Preview only.
4. **Not measured, to be confirmed on deploy**: Vercel build, real payment gateway, ZATCA/ETA, WhatsApp provider.
5. Support contact not configured by the client yet (`supportWhatsapp` / `supportEmail` / `supportPhone` in platform settings) — the screen degrades honestly until it is.
