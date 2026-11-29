const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasourceUrl: 'postgresql://darrow:root@localhost:5432/darrow_dev' });

async function main() {
  console.log('[tables] Creating missing SaaS foundation tables (v2)...\n');

  // ---- 1. ModuleCatalog ----
  console.log('[tables] Creating ModuleCatalog...');
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS "ModuleCatalog" (
      "id" TEXT NOT NULL,
      "key" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "nameAr" TEXT NOT NULL DEFAULT '',
      "description" TEXT NOT NULL DEFAULT '',
      "category" TEXT NOT NULL DEFAULT 'CORE',
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "ModuleCatalog_pkey" PRIMARY KEY ("id")
    );
  `;
  await prisma.$executeRaw`
    CREATE UNIQUE INDEX IF NOT EXISTS "ModuleCatalog_key_key" ON "ModuleCatalog"("key");
  `;
  console.log('  ModuleCatalog created.');

  // ---- 2. SubscriptionPlan ----
  console.log('[tables] Creating SubscriptionPlan...');
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS "SubscriptionPlan" (
      "id" TEXT NOT NULL,
      "code" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "nameAr" TEXT NOT NULL DEFAULT '',
      "description" TEXT NOT NULL DEFAULT '',
      "currency" TEXT NOT NULL DEFAULT 'SAR',
      "priceMonthly" INTEGER NOT NULL DEFAULT 0,
      "priceYearly" INTEGER NOT NULL DEFAULT 0,
      "maxUsers" INTEGER NOT NULL DEFAULT 10,
      "maxBranches" INTEGER NOT NULL DEFAULT 2,
      "storageQuotaMb" INTEGER NOT NULL DEFAULT 10240,
      "trialDays" INTEGER NOT NULL DEFAULT 14,
      "isPublic" BOOLEAN NOT NULL DEFAULT true,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
    );
  `;
  await prisma.$executeRaw`
    CREATE UNIQUE INDEX IF NOT EXISTS "SubscriptionPlan_code_key" ON "SubscriptionPlan"("code");
  `;
  console.log('  SubscriptionPlan created.');

  // ---- 3. PlanEntitlement ----
  console.log('[tables] Creating PlanEntitlement...');
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS "PlanEntitlement" (
      "id" TEXT NOT NULL,
      "planId" TEXT NOT NULL,
      "moduleKey" TEXT NOT NULL,
      "isIncluded" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "PlanEntitlement_pkey" PRIMARY KEY ("id")
    );
  `;
  await prisma.$executeRaw`
    CREATE INDEX IF NOT EXISTS "PlanEntitlement_planId_idx" ON "PlanEntitlement"("planId");
    CREATE INDEX IF NOT EXISTS "PlanEntitlement_moduleKey_idx" ON "PlanEntitlement"("moduleKey");
    CREATE UNIQUE INDEX IF NOT EXISTS "PlanEntitlement_planId_moduleKey_key" ON "PlanEntitlement"("planId", "moduleKey");
  `;
  console.log('  PlanEntitlement created.');

  // ---- 4. Insert base plan data ----
  console.log('[tables] Inserting base plan data...');

  // Check if FREE plan already exists
  const freeExists = await prisma.$executeRaw`SELECT COUNT(*) FROM "SubscriptionPlan" WHERE "code" = 'FREE'`;
  if (parseInt(freeExists) === 0) {
    await prisma.$executeRaw`
      INSERT INTO "SubscriptionPlan" ("id", "code", "name", "nameAr", "description", "currency", "priceMonthly", "priceYearly", "maxUsers", "maxBranches", "storageQuotaMb", "trialDays", "isPublic", "isActive", "createdAt", "updatedAt")
      VALUES ('plan-free', 'FREE', 'Free', 'مجاني', 'Free tier with core capabilities', 'SAR', 0, 0, 5, 1, 1024, 14, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `;
    console.log('    Inserted FREE plan.');
  } else {
    console.log('    FREE plan already exists, skipping.');
  }

  // Check if STARTER plan already exists
  const starterExists = await prisma.$executeRaw`SELECT COUNT(*) FROM "SubscriptionPlan" WHERE "code" = 'STARTER'`;
  if (parseInt(starterExists) === 0) {
    await prisma.$executeRaw`
      INSERT INTO "SubscriptionPlan" ("id", "code", "name", "nameAr", "description", "currency", "priceMonthly", "priceYearly", "maxUsers", "maxBranches", "storageQuotaMb", "trialDays", "isPublic", "isActive", "createdAt", "updatedAt")
      VALUES ('plan-starter', 'STARTER', 'Starter', 'مبتدأ', 'Starter tier for growing teams', 'SAR', 29900, 299000, 20, 3, 5120, 14, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `;
    console.log('    Inserted STARTER plan.');
  } else {
    console.log('    STARTER plan already exists, skipping.');
  }

  // ---- 5. Insert PlanEntitlements ----
  console.log('[tables] Inserting PlanEntitlements...');

  // Free plan: crm, tasks
  const freeEntsExist = await prisma.$executeRaw`SELECT COUNT(*) FROM "PlanEntitlement" WHERE "planId" = 'plan-free'`;
  if (parseInt(freeEntsExist) === 0) {
    await prisma.$executeRaw`
      INSERT INTO "PlanEntitlement" ("id", "planId", "moduleKey", "isIncluded", "createdAt", "updatedAt")
      VALUES ('ent-free-crm', 'plan-free', 'crm', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             ('ent-free-tasks', 'plan-free', 'tasks', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `;
    console.log('    Inserted FREE plan entitlements: crm, tasks.');
  } else {
    console.log('    FREE plan entitlements already exist, skipping.');
  }

  // Starter plan: crm, tasks, hr_core
  const starterEntsExist = await prisma.$executeRaw`SELECT COUNT(*) FROM "PlanEntitlement" WHERE "planId" = 'plan-starter'`;
  if (parseInt(starterEntsExist) === 0) {
    await prisma.$executeRaw`
      INSERT INTO "PlanEntitlement" ("id", "planId", "moduleKey", "isIncluded", "createdAt", "updatedAt")
      VALUES ('ent-starter-crm', 'plan-starter', 'crm', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             ('ent-starter-tasks', 'plan-starter', 'tasks', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             ('ent-starter-hrcore', 'plan-starter', 'hr_core', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `;
    console.log('    Inserted STARTER plan entitlements: crm, tasks, hr_core.');
  } else {
    console.log('    STARTER plan entitlements already exist, skipping.');
  }

  console.log('\n[tables] All foundation tables and data created successfully.');
  await prisma.$disconnect();
}

main()
  .then(() => console.log('\n[tables] Done.'))
  .catch(e => {
    console.error('[tables] Fatal:', e);
    process.exit(1);
  });