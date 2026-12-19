import { MODULE_REQUIRED_ACCOUNTS, ensureChartAccounts } from "../finance/default-chart.js";

/**
 * Turning a module on for a company, in one transaction.
 *
 * Two consoles do this (the platform admin's and the tenant's own), and both
 * have to leave the company able to post: a module whose accounts are missing
 * fails on its first posting, not when it is switched on. The chart is seeded
 * once at company creation, so an account added later never reached the
 * companies that already existed — this brings it with the switch.
 *
 * Idempotent: the module row is upserted, and an account the company already
 * has is left untouched.
 */
export async function enableModuleRow(
  prisma: any,
  input: {
    companyId: string;
    moduleKey: string;
    actorUserId?: string | null;
    currency?: string | null;
  },
): Promise<any> {
  const { companyId, moduleKey, actorUserId } = input;
  const currency = input.currency ?? "EGP";
  const requiredAccounts = MODULE_REQUIRED_ACCOUNTS[moduleKey] ?? [];

  return prisma.$transaction(async (tx: any) => {
    const row = await tx.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      create: { companyId, moduleKey, isEnabled: true, updatedByUserId: actorUserId ?? null },
      update: { isEnabled: true, updatedByUserId: actorUserId ?? null },
    });
    if (requiredAccounts.length) {
      await ensureChartAccounts(tx, companyId, requiredAccounts, currency);
    }
    return row;
  });
}
