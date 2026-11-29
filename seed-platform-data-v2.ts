/**
 * WP-SaaS-08D — Seed minimum platform data (v2).
 * Uses Prisma with conflict handling. Idempotent.
 * 
 * NOTE: This assumes the database was set up via prisma db push and the
 * SaaS foundation tables (ModuleCatalog, SubscriptionPlan, etc.) may or may
 * *not* exist yet. We'll try to create them and handle errors gracefully.
 */

import { PrismaClient, ModuleCatalogCreateInput, SubscriptionPlanCreateInput, PlanEntitlementCreateInput } from '@prisma/client';

const prisma = new PrismaClient({
  datasourceUrl: 'postgresql://darrow:root@localhost:5432/darrow_dev',
});

async function safeCreateModel<T>(createFn: () => Promise<T>, notFoundErrorCodes: string[] = []): Promise<T | null> {
  try {
    const result = await createFn();
    return result as T;
  } catch (e: any) {
    // Check if it's a "table does not exist" error
    const msg = e.message || e?.meta?.target ? String(e.message) + ' ' + String(e?.meta?.target) : '';
    const isTableMissing = !['P2002', 'P2013', 'P2003'].some(code => msg.includes(code)) && 
                           (msg.includes('does not exist') || msg.includes('Table') || msg.includes('relation') );
    if (isTableMissing) {
      console.log(`  [seed] Table/model not found, skipping: ${e.code || e.name}`);
      return null;
    }
    // Check if it's a unique constraint violation (record already exists)
    if (e.code === 'P2003' || e.code === 'P2002') {
      // Likely already exists or FK issue - return null to try findUnique
      return null;
    }
    // Re-throw unknown errors
    throw e;
  }
}

async function main() {
  console.log('[seed] Starting WP-SaaS-08D platform data seeding (v2)...\n');

  let tableCreated = 0;

  // =========================================================================
  // 1. Ensure ModuleCatalog table exists and seed modules
  // =========================================================================
  try {
    // Try to create the ModuleCatalog table using the migration SQL concept
    // If it already exists, the createMany will handle duplicates or we catch the error
    const modulesToCreate = [
      { key: 'crm', nameEn: 'CRM', category: 'CORE', isActive: true },
      { key: 'tasks', nameEn: 'Tasks', category: 'OPERATIONS', isActive: true },
      { key: 'hr_core', nameEn: 'HR Core', category: 'HUMAN_RESOURCES', isActive: true, minPlanCode: 'STARTER' },
      { key: 'hr_attendance', nameEn: 'HR Attendance', category: 'HUMAN_RESOURCES', isActive: true, minPlanCode: 'PROFESSIONAL', dependencies: ['hr_core'] },
      { key: 'finance', nameEn: 'Finance', category: 'FINANCE', isActive: true, minPlanCode: 'PROFESSIONAL' },
      { key: 'custom_modules', nameEn: 'Custom Modules', category: 'CUSTOM', isActive: true, minPlanCode: 'PROFESSIONAL' },
    ];

    for (const m of modulesToCreate) {
      try {
        await prisma.moduleCatalog.create({
          data: {
            key: m.key,
            name: m.nameEn,
            nameAr: '', // optional
            description: '',
            category: m.category,
            isActive: m.isActive,
            ...(m.minPlanCode && { minPlanCode: m.minPlanCode }),
            ...(m.dependencies && { dependencies: m.dependencies }),
          },
        });
        console.log(`  [seed] Module '${m.key}' created.`);
        tableCreated++;
      } catch (e: any) {
        // Likely duplicate key or table already exists - check and continue
        const msg = e.message || '';
        if (msg.includes('already exists') || msg.includes('Unique constraint')) {
          console.log(`  [seed] Module '${m.key}' already exists, skipping.`);
        } else if (msg.includes('Table does not exist')) {
          console.log(`  [seed] ModuleCatalog table does not exist, aborting.`);
          return;
        } else {
          console.log(`  [seed] Module '${m.key}' error: ${e.code}`);
        }
      }
    }
  } catch (e) {
    console.log(`  [seed] Error with ModuleCatalog: ${e.message}`);
  }

  // =========================================================================
  // 2. Ensure SubscriptionPlan table and seed plans
  // =========================================================================
  try {
    const plansToCreate = [
      {
        code: 'FREE',
        name: 'Free',
        nameAr: 'مجاني',
        description: 'Free tier with core capabilities',
        currency: 'SAR',
        priceMonthly: 0,
        priceYearly: 0,
        maxUsers: 5,
        maxBranches: 1,
        storageQuotaMb: 1024,
        trialDays: 14,
        isPublic: true,
        isActive: true,
      },
      {
        code: 'STARTER',
        name: 'Starter',
        nameAr: 'مبتدأ',
        description: 'Starter tier for growing teams',
        currency: 'SAR',
        priceMonthly: 29900,
        priceYearly: 299000,
        maxUsers: 20,
        maxBranches: 3,
        storageQuotaMb: 5120,
        trialDays: 14,
        isPublic: true,
        isActive: true,
      },
    ];

    for (const p of plansToCreate) {
      try {
        const plan = await prisma.subscriptionPlan.create({
          data: {
            code: p.code,
            name: p.name,
            nameAr: p.nameAr,
            description: p.description,
            currency: p.currency,
            priceMonthly: p.priceMonthly,
            priceYearly: p.priceYearly,
            maxUsers: p.maxUsers,
            maxBranches: p.maxBranches,
            storageQuotaMb: p.storageQuotaMb,
            trialDays: p.trialDays,
            isPublic: p.isPublic,
            isActive: p.isActive,
            // We'll create entitlements separately
          },
        });
        console.log(`  [seed] Plan '${p.code}' created (id=${plan.id}).`);
        
        // Create plan entitlements
        const moduleKeys = p.code === 'FREE' ? ['crm', 'tasks'] : ['crm', 'tasks', 'hr_core'];
        for (const mk of moduleKeys) {
          await prisma.planEntitlement.create({
            data: {
              planId: plan.id,
              moduleKey: mk,
              isIncluded: true,
            },
          });
        }
        console.log(`  [seed] Plan '${p.code}' entitlements created: ${moduleKeys.join(', ')}.`);
        tableCreated++;
      } catch (e: any) {
        const msg = e.message || '';
        if (msg.includes('already exists') || msg.includes('Unique constraint')) {
          console.log(`  [seed] Plan '${p.code}' already exists, checking entitlements...`);
          // Try to find existing plan and update entitlements
          const existing = await prisma.subscriptionPlan.findUnique({ where: { code: p.code } });
          if (existing) {
            // Delete and recreate entitlements
            await prisma.planEntitlement.deleteMany({ where: { planId: existing.id } });
            const moduleKeys = p.code === 'FREE' ? ['crm', 'tasks'] : ['crm', 'tasks', 'hr_core'];
            for (const mk of moduleKeys) {
              await prisma.planEntitlement.create({
                data: {
                  planId: existing.id,
                  moduleKey: mk,
                  isIncluded: true,
                },
              });
            }
            console.log(`  [seed] Plan '${p.code}' entitlements updated.`);
          }
        } else if (msg.includes('Table does not exist')) {
          console.log(`  [seed] SubscriptionPlan table does not exist, aborting.`);
          return;
        } else {
          console.log(`  [seed] Plan '${p.code}' error: ${e.code} - ${e.message?.substring(0, 100)}`);
        }
      }
    }
  } catch (e) {
    console.log(`  [seed] Error with SubscriptionPlan: ${e.message}`);
  }

  // =========================================================================
  // 3. Verify persisted records
  // =========================================================================
  console.log('\n[seed] Verification:');
  
  try {
    const modules = await prisma.moduleCatalog.findMany({ where: { isActive: true } });
    console.log(`  ModuleCatalog: ${modules.length} active modules`);
    modules.forEach((m: any) => console.log(`    - ${m.key}: ${m.nameEn}`));
  } catch (e) {
    console.log(`  ModuleCatalog: ERROR - ${e.message.substring(0, 80)}`);
  }

  try {
    const plansDb = await prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      include: { entitlements: true },
    });
    console.log(`\n  SubscriptionPlan: ${plansDb.length} active plans`);
    plansDb.forEach((p: any) => {
      const mods = p.entitlements.map((e: any) => e.moduleKey).join(', ');
      console.log(`    - ${p.code}: maxUsers=${p.maxUsers}, modules=[${mods}]`);
    });
  } catch (e) {
    console.log(`  SubscriptionPlan: ERROR - ${e.message.substring(0, 80)}`);
  }

  console.log('\n[seed] WP-SaaS-08D platform data seeding completed.');
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('[seed] Fatal error:', error);
    await prisma.$disconnect();
    process.exit(1);
  });