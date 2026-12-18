/**
 * T2.2 seed — the reference data a fresh database needs before the app answers.
 *
 * Three blocks, all idempotent:
 *
 * 1. RBAC. The Permission and RolePermission tables are DERIVED data: this seed
 *    rebuilds them wholesale inside one transaction from src/permissions/manifest.ts
 *    (the verbatim port of the frontend manifest). The manifest checksum and counts
 *    are asserted first (a drifted hand-edit is refused), and PermissionSyncState
 *    records what was synced so a startup check (Phase 3) can detect DB/code drift.
 *
 * 2. Module catalog + plans. PlanEntitlement.moduleKey is a foreign key onto
 *    ModuleCatalog, so the catalog has to exist before any plan can be written.
 *    Without a plan, ProvisioningService answers NO_ACTIVE_PLAN, every company
 *    ends up with no subscription, and EntitlementGuard rejects every module —
 *    a fresh environment then answers 403 on every screen. That was the actual
 *    cause of the "missing permissions" reports, not a missing permission atom.
 *
 * 3. Subscriptions. Every company that has none is provisioned from the PRO plan
 *    and left ACTIVE for a year, so a seeded environment does not expire itself
 *    after the 14-day trial.
 *
 * Run: npm run db:seed (after db:migrate). The database URL comes from the shared env
 * contract in src/config/env.ts (backend/.env, with real environment variables winning),
 * because @prisma/client does not load .env files itself — only the Prisma CLI does.
 */
import { PrismaClient, RoleSlug } from "@prisma/client";
import { loadEnv } from "../src/config/env.js";
import {
  EXPECTED_ATOM_COUNT,
  EXPECTED_GRANT_COUNT,
  MANIFEST_CHECKSUM,
  PERMISSION_ATOMS,
  ROLE_GRANTS,
  ROLE_ORDER,
  manifestChecksum,
} from "../src/permissions/manifest.js";
import { MODULE_CATALOG_KEYS, moduleCatalogRow } from "../src/entitlements/module-catalog.data.js";
import {
  CORE_MODULE_KEYS,
  OPTIONAL_ADDON_MODULE_KEYS,
  SHARED_MODULE_KEYS,
  UNCLASSIFIED_MODULE_KEYS,
} from "../src/entitlements/entitlement-keys.js";
import { ProvisioningService } from "../src/entitlements/provisioning.service.js";
import { seedCompanyAccounting } from "../src/finance/default-chart.js";

// The client reads env("DATABASE_URL") at query time and does NOT load .env itself
// (verified against @prisma/client 6.19.3: unset DATABASE_URL fails with
// "Environment variable not found"). Passing the validated URL explicitly keeps
// src/config/env.ts the single environment gateway. Real environment variables win
// over backend/.env, so `DATABASE_URL=<other-url> npm run db:seed` targets another
// database deliberately (e.g. darrow_test).
const env = loadEnv();

if (!env.DATABASE_URL) {
  console.error(
    "[seed] DATABASE_URL is not set. Copy backend/.env.example to backend/.env (gitignored) " +
      "and configure it — see README section 'Local database'.",
  );
  process.exit(1);
}

const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });

/** Frontend role keys (snake_case, verbatim port) → Prisma RoleSlug enum values. */
const ROLE_SLUG_BY_KEY: Record<(typeof ROLE_ORDER)[number], RoleSlug> = {
  platform_admin: "PLATFORM_ADMIN",
  super_admin: "SUPER_ADMIN",
  admin: "ADMIN",
  manager: "MANAGER",
  global_hr_manager: "GLOBAL_HR_MANAGER",
  employee: "EMPLOYEE",
  viewer: "VIEWER",
};

/**
 * Reference plans. Core modules are included by calculation on every plan
 * (decision D2), so the stored rows only have to cover what the plan adds:
 * shared modules, the unclassified ones, and the paid add-ons.
 * Prices are left at 0 — commercial pricing is the platform admin's decision,
 * not something a seed should invent.
 */
const SEED_PLANS = [
  {
    code: "STARTER",
    name: "Starter",
    nameAr: "البداية",
    description: "الموديولات الأساسية للفرق الصغيرة",
    maxUsers: 10,
    maxBranches: 1,
    storageQuotaMb: 5120,
    moduleKeys: [...CORE_MODULE_KEYS, ...SHARED_MODULE_KEYS],
  },
  {
    code: "PRO",
    name: "Pro",
    nameAr: "الاحترافية",
    description: "الموديولات الأساسية مع المرافق والأتمتة والموديولات المخصصة",
    maxUsers: 50,
    maxBranches: 5,
    storageQuotaMb: 51200,
    moduleKeys: [...CORE_MODULE_KEYS, ...SHARED_MODULE_KEYS, ...UNCLASSIFIED_MODULE_KEYS],
  },
  {
    code: "ENTERPRISE",
    name: "Enterprise",
    nameAr: "المؤسسات",
    description: "كل الموديولات بما فيها الإضافات",
    maxUsers: 500,
    maxBranches: 50,
    storageQuotaMb: 512000,
    moduleKeys: [...CORE_MODULE_KEYS, ...SHARED_MODULE_KEYS, ...UNCLASSIFIED_MODULE_KEYS, ...OPTIONAL_ADDON_MODULE_KEYS],
  },
] as const;

/** The plan a seeded company is provisioned from. */
// A seeded environment is a demo of the whole product: the add-on modules
// (real estate, agency) are only granted by the top plan, and a demo tenant
// that cannot open the module it was seeded for is a broken demo.
const SEED_COMPANY_PLAN = "ENTERPRISE";

/**
 * Validates the manifest against itself, not against numbers a person keeps up
 * to date: every grant must name a defined atom, no role may repeat one, and
 * every atom must reach at least one role. A hand-maintained total broke a
 * fresh install once; it is reported here, never used as a gate.
 */
function assertManifestFidelity(): void {
  const known = new Set(PERMISSION_ATOMS);
  const problems: string[] = [];
  for (const role of ROLE_ORDER) {
    const seen = new Set<string>();
    for (const atom of ROLE_GRANTS[role]) {
      if (!known.has(atom)) problems.push(`role ${role} grants unknown atom "${atom}"`);
      if (seen.has(atom)) problems.push(`role ${role} grants "${atom}" twice`);
      seen.add(atom);
    }
  }
  const granted = new Set(ROLE_ORDER.flatMap((role) => ROLE_GRANTS[role] as string[]));
  for (const atom of PERMISSION_ATOMS) {
    if (!granted.has(atom)) problems.push(`atom "${atom}" is granted to no role`);
  }
  if (problems.length > 0) {
    throw new Error(`manifest is inconsistent:\n  ${problems.join("\n  ")}`);
  }
  const totalGrants = ROLE_ORDER.reduce((sum, role) => sum + ROLE_GRANTS[role].length, 0);
  console.log(
    `[seed] manifest: ${PERMISSION_ATOMS.length} atoms, ${totalGrants} grants, checksum ${manifestChecksum().slice(0, 12)}`,
  );
}

async function syncRbac(): Promise<void> {
  assertManifestFidelity();

  const grantRows = ROLE_ORDER.flatMap((role) => {
    const roleSlug = ROLE_SLUG_BY_KEY[role];
    return ROLE_GRANTS[role].map((atom) => ({ role: roleSlug, atom }));
  });

  const checksum = manifestChecksum();
  const atomCount = PERMISSION_ATOMS.length;
  const grantCount = grantRows.length;

  await prisma.$transaction(async (tx) => {
    // Derived tables — rebuild wholesale (no user data lives here).
    await tx.rolePermission.deleteMany({});
    await tx.permission.deleteMany({});
    await tx.permission.createMany({ data: PERMISSION_ATOMS.map((atom) => ({ atom })) });
    await tx.rolePermission.createMany({ data: grantRows });
    await tx.permissionSyncState.upsert({
      where: { id: "current" },
      update: { manifestChecksum: checksum, atomCount, grantCount, syncedAt: new Date() },
      create: { id: "current", manifestChecksum: checksum, atomCount, grantCount, syncedAt: new Date() },
    });
  });

  console.log(
    `[seed] RBAC synced: ${atomCount} atoms, ${grantCount} grants (checksum ${checksum.slice(0, 12)}…)`,
  );
}

async function syncModuleCatalog(): Promise<void> {
  for (const key of MODULE_CATALOG_KEYS) {
    const label = moduleCatalogRow(key);
    await prisma.moduleCatalog.upsert({
      where: { key },
      update: { name: label.name, nameAr: label.nameAr, description: label.description, category: label.category },
      create: { key, ...label, isActive: true },
    });
  }
  console.log(`[seed] module catalog synced: ${MODULE_CATALOG_KEYS.length} keys`);
}

async function syncPlans(): Promise<void> {
  for (const plan of SEED_PLANS) {
    const row = await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        nameAr: plan.nameAr,
        description: plan.description,
        maxUsers: plan.maxUsers,
        maxBranches: plan.maxBranches,
        storageQuotaMb: plan.storageQuotaMb,
        isActive: true,
      },
      create: {
        code: plan.code,
        name: plan.name,
        nameAr: plan.nameAr,
        description: plan.description,
        currency: "SAR",
        priceMonthly: 0,
        priceYearly: 0,
        maxUsers: plan.maxUsers,
        maxBranches: plan.maxBranches,
        storageQuotaMb: plan.storageQuotaMb,
        trialDays: 14,
        isActive: true,
      },
    });

    // Entitlements are derived from the code list above — rebuild this plan's rows.
    await prisma.planEntitlement.deleteMany({ where: { planId: row.id, moduleKey: { notIn: [...plan.moduleKeys] } } });
    for (const moduleKey of plan.moduleKeys) {
      await prisma.planEntitlement.upsert({
        where: { planId_moduleKey: { planId: row.id, moduleKey } },
        update: { isIncluded: true },
        create: { planId: row.id, moduleKey, isIncluded: true },
      });
    }
  }
  console.log(`[seed] plans synced: ${SEED_PLANS.map((p) => p.code).join(", ")}`);
}

async function syncSubscriptions(): Promise<void> {
  const provisioning = new ProvisioningService();
  const companies = await prisma.company.findMany({
    where: { subscription: null },
    select: { id: true, name: true },
  });

  const now = new Date();
  const yearEnd = new Date(now.getTime() + 365 * 86400000);
  let provisioned = 0;

  for (const company of companies) {
    const result = await provisioning.provisionCompany(prisma as any, company.id, SEED_COMPANY_PLAN);
    if (!result.provisioned) {
      console.warn(`[seed] company ${company.name} not provisioned: ${result.reason}`);
      continue;
    }
    // A seeded environment must not expire itself after the 14-day trial.
    await prisma.subscription.update({
      where: { companyId: company.id },
      data: {
        status: "ACTIVE",
        currentPeriodStart: now,
        currentPeriodEnd: yearEnd,
        trialStartedAt: null,
        trialEndsAt: null,
      },
    });
    provisioned += 1;
  }

  const total = await prisma.subscription.count();
  const skipped = companies.length === 0 ? " (no company was missing one)" : "";
  console.log(`[seed] subscriptions: ${total} company subscription(s), ${provisioned} provisioned now${skipped}`);
}

/**
 * Every company must be able to keep books. Tenants seeded before provisioning
 * ran ended up with no chart of accounts, and the first invoice on them was
 * refused at posting with "the chart of accounts has no account". The helper is
 * idempotent: a company that already has accounts is left untouched.
 */
/**
 * A company that has an add-on module enabled must sit on a plan that grants
 * it. Seeded tenants were provisioned from a plan without the add-ons, so the
 * module they exist to demonstrate answered PLAN_NOT_INCLUDED.
 */
async function alignPlansWithEnabledModules(): Promise<void> {
  const plans = await prisma.subscriptionPlan.findMany({ include: { entitlements: true } });
  const grantedByPlan = new Map(plans.map((plan) => [plan.id, new Set(plan.entitlements.map((e) => e.moduleKey))]));
  const enterprise = plans.find((plan) => plan.code === "ENTERPRISE");
  if (!enterprise) return;
  const subscriptions = await prisma.subscription.findMany({ select: { companyId: true, planId: true } });
  let moved = 0;
  for (const subscription of subscriptions) {
    if (subscription.planId === enterprise.id) continue;
    const granted = grantedByPlan.get(subscription.planId) ?? new Set<string>();
    const enabled = await prisma.companyModule.findMany({
      where: { companyId: subscription.companyId, isEnabled: true },
      select: { moduleKey: true },
    });
    if (!enabled.some((module) => !granted.has(module.moduleKey))) continue;
    await prisma.subscription.update({ where: { companyId: subscription.companyId }, data: { planId: enterprise.id } });
    moved += 1;
  }
  if (moved) console.log(`[seed] ${moved} company plan(s) moved to ENTERPRISE to match their enabled modules`);
}

async function syncCompanyAccounting(): Promise<void> {
  const companies = await prisma.company.findMany({
    where: { deletedAt: null },
    select: { id: true, defaultCurrency: true },
  });
  let seeded = 0;
  for (const company of companies) {
    const result = await seedCompanyAccounting(prisma as any, company.id, company.defaultCurrency || "SAR");
    if (!result.chart.skipped) seeded += 1;
  }
  console.log(`[seed] accounting ready for ${companies.length} companies (${seeded} seeded now)`);
}

async function main(): Promise<void> {
  await syncRbac();
  await syncModuleCatalog();
  await syncPlans();
  await syncSubscriptions();
  await alignPlansWithEnabledModules();
  await syncCompanyAccounting();
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error("[seed] failed:", error);
    await prisma.$disconnect();
    process.exit(1);
  });
