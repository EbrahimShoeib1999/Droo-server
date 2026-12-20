import { AccountType } from "@prisma/client";

/**
 * The chart every new company starts with. It lives outside the accounts
 * service so company creation can seed it in the same transaction that creates
 * the company, instead of leaving a fresh tenant with no accounts at all.
 */
export const DEFAULT_CHART_OF_ACCOUNTS = [
    { code: "1000", name: "الأصول المتداولة", nameAr: "الأصول المتداولة", type: AccountType.ASSET, subType: "current", isSystemAccount: true },
    { code: "1100", name: "النقد وما في حكمه", nameAr: "النقد وما في حكمه", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1110", name: "صندوق النقدية", nameAr: "صندوق النقدية", type: AccountType.ASSET, subType: "current", parentCode: "1100", isSystemAccount: true, allowManualEntries: true },
    { code: "1120", name: "الحسابات البنكية", nameAr: "الحسابات البنكية", type: AccountType.ASSET, subType: "current", parentCode: "1100", isSystemAccount: true, allowManualEntries: true },
    { code: "1200", name: "الحسابات المدينة", nameAr: "الحسابات المدينة", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1210", name: "ذمم تجارية", nameAr: "ذمم تجارية", type: AccountType.ASSET, subType: "current", parentCode: "1200", isSystemAccount: true, reconcile: true },
    { code: "1220", name: "ذمم أخرى", nameAr: "ذمم أخرى", type: AccountType.ASSET, subType: "current", parentCode: "1200", isSystemAccount: true },
    { code: "1300", name: "المخزون", nameAr: "المخزون", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1310", name: "مواد خام", nameAr: "مواد خام", type: AccountType.ASSET, subType: "current", parentCode: "1300", isSystemAccount: true },
    { code: "1320", name: "منتجات تامة", nameAr: "منتجات تامة", type: AccountType.ASSET, subType: "current", parentCode: "1300", isSystemAccount: true },
    { code: "1400", name: "مصروفات مدفوعة مقدماً", nameAr: "مصروفات مدفوعة مقدماً", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1500", name: "الأصول غير المتداولة", nameAr: "الأصول غير المتداولة", type: AccountType.ASSET, subType: "non_current", isSystemAccount: true },
    { code: "1510", name: "الممتلكات والمصانع والمعدات", nameAr: "الممتلكات والمصانع والمعدات", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },
    // contra asset: depreciation credits this, so the asset shows net book value
    { code: "1290", name: "مجمع إهلاك الأصول الثابتة", nameAr: "مجمع إهلاك الأصول الثابتة", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },
    { code: "1530", name: "أصول غير ملموسة", nameAr: "أصول غير ملموسة", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },

    { code: "2000", name: "الالتزامات المتداولة", nameAr: "الالتزامات المتداولة", type: AccountType.LIABILITY, subType: "current", isSystemAccount: true },
    { code: "2100", name: "الحسابات الدائنة", nameAr: "الحسابات الدائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2110", name: "ذمم تجارية دائنة", nameAr: "ذمم تجارية دائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2100", isSystemAccount: true, reconcile: true },
    { code: "2120", name: "ذمم أخرى دائنة", nameAr: "ذمم أخرى دائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2100", isSystemAccount: true },
    { code: "2200", name: "مصروفات مستحقة", nameAr: "مصروفات مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2300", name: "ضريبة القيمة المضافة مستحقة", nameAr: "ضريبة القيمة المضافة مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2400", name: "الزكاة مستحقة", nameAr: "الزكاة مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2500", name: "قروض قصيرة الأجل", nameAr: "قروض قصيرة الأجل", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },

    { code: "3000", name: "حقوق الملكية", nameAr: "حقوق الملكية", type: AccountType.EQUITY, subType: "equity", isSystemAccount: true },
    { code: "3100", name: "رأس المال", nameAr: "رأس المال", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    { code: "3200", name: "الأرباح المحتجزة", nameAr: "الأرباح المحتجزة", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    { code: "3300", name: "أرباح السنة الحالية", nameAr: "أرباح السنة الحالية", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    // the other side of an opening drawer: cash that exists before any sale
    { code: "3400", name: "أرصدة افتتاحية", nameAr: "أرصدة افتتاحية", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },

    { code: "4000", name: "الإيرادات", nameAr: "الإيرادات", type: AccountType.INCOME, subType: "operating", isSystemAccount: true },
    { code: "4100", name: "إيرادات المبيعات", nameAr: "إيرادات المبيعات", type: AccountType.INCOME, subType: "operating", parentCode: "4000", isSystemAccount: true },
    { code: "4110", name: "مبيعات منتجات", nameAr: "مبيعات منتجات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    { code: "4120", name: "إيرادات خدمات", nameAr: "إيرادات خدمات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    // contra revenue: credit notes debit this instead of the sales account, so
    // net revenue stays readable in the income statement
    { code: "4103", name: "مرتجع مبيعات", nameAr: "مرتجع مبيعات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    { code: "4200", name: "إيرادات أخرى", nameAr: "إيرادات أخرى", type: AccountType.INCOME, subType: "non_operating", parentCode: "4000", isSystemAccount: true },

    { code: "5000", name: "تكلفة البضاعة المباعة", nameAr: "تكلفة البضاعة المباعة", type: AccountType.EXPENSE, subType: "cogs", isSystemAccount: true },
    { code: "5100", name: "مواد مباشرة", nameAr: "مواد مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    { code: "5200", name: "عمالة مباشرة", nameAr: "عمالة مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    { code: "5201", name: "مصروف الإهلاك", nameAr: "مصروف الإهلاك", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "5300", name: "تكاليف تصنيع غير مباشرة", nameAr: "تكاليف تصنيع غير مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    // a count that finds less than the books say is a loss, not a purchase
    { code: "5400", name: "عجز وتلف المخزون", nameAr: "عجز وتلف المخزون", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },

    { code: "6000", name: "مصروفات تشغيلية", nameAr: "مصروفات تشغيلية", type: AccountType.EXPENSE, subType: "operating", isSystemAccount: true },
    { code: "6100", name: "الرواتب والأجور", nameAr: "الرواتب والأجور", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6200", name: "إيجارات", nameAr: "إيجارات", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6300", name: "مرافق", nameAr: "مرافق", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6400", name: "مصروف إهلاك", nameAr: "مصروف إهلاك", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6500", name: "مصروفات تسويق", nameAr: "مصروفات تسويق", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6600", name: "أتعاب مهنية", nameAr: "أتعاب مهنية", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6700", name: "مصروفات سفر", nameAr: "مصروفات سفر", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    // the drawer at close: over or short against what the till computed
    { code: "6900", name: "فروق نقدية (عجز/زيادة)", nameAr: "فروق نقدية (عجز/زيادة)", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },

    { code: "7000", name: "تكاليف تمويل", nameAr: "تكاليف تمويل", type: AccountType.EXPENSE, subType: "finance", isSystemAccount: true },
    { code: "7100", name: "مصروف فوائد", nameAr: "مصروف فوائد", type: AccountType.EXPENSE, subType: "finance", parentCode: "7000", isSystemAccount: true },
    { code: "7200", name: "رسوم بنكية", nameAr: "رسوم بنكية", type: AccountType.EXPENSE, subType: "finance", parentCode: "7000", isSystemAccount: true },
];

/**
 * The accounts a module cannot post without.
 *
 * A chart is seeded once, at company creation, so a code added to
 * DEFAULT_CHART_OF_ACCOUNTS later never reaches a company that already has
 * accounts. Enabling such a module on an older company used to leave it unable
 * to post its first drawer close ("the chart of accounts has no account for
 * cash over/short"). Enabling the module now brings the accounts it needs with
 * it, in the same transaction.
 */
export const MODULE_REQUIRED_ACCOUNTS: Record<string, string[]> = {
  // the drawer, the shelf, what the shelf cost, and the difference at close
  retail: ["1110", "1300", "2110", "2300", "3400", "4100", "5000", "5400", "6900"],
};

/**
 * Idempotent by code: an account the company already has is left exactly as it
 * is (its name may have been customised), and a missing one is created from the
 * default chart with its parent resolved by code.
 */
export async function ensureChartAccounts(
  client: any,
  companyId: string,
  codes: string[],
  currency: string,
): Promise<{ created: string[]; existing: string[] }> {
  const created: string[] = [];
  const existing: string[] = [];

  for (const code of codes) {
    const found = await client.account.findFirst({
      where: { companyId, code, deletedAt: null },
      select: { id: true },
    });
    if (found) {
      existing.push(code);
      continue;
    }

    const definition = DEFAULT_CHART_OF_ACCOUNTS.find((acc) => acc.code === code);
    if (!definition) continue;

    let parentId: string | null = null;
    if (definition.parentCode) {
      const parent = await client.account.findFirst({
        where: { companyId, code: definition.parentCode, deletedAt: null },
        select: { id: true },
      });
      parentId = parent?.id ?? null;
    }

    await client.account.create({
      data: {
        companyId,
        code: definition.code,
        name: definition.name,
        type: definition.type,
        subType: definition.subType ?? "",
        parentId,
        description: "",
        isSystemAccount: definition.isSystemAccount,
        isActive: true,
        currency,
        currentBalance: 0,
        reconcile: definition.reconcile ?? false,
        allowManualEntries: definition.allowManualEntries ?? true,
      },
    });
    created.push(code);
  }

  return { created, existing };
}

/**
 * Idempotent: a company that already has accounts is left untouched. Runs on a
 * plain client or a transaction client, so it can join company creation.
 */
export async function seedChartOfAccounts(
  client: any,
  companyId: string,
  currency: string,
): Promise<{ created: number; skipped: boolean }> {
  const existing = await client.account.count({ where: { companyId, deletedAt: null } });
  if (existing > 0) return { created: existing, skipped: true };

  const accountMap = new Map<string, string>();
  for (const acc of DEFAULT_CHART_OF_ACCOUNTS) {
    const parentId = acc.parentCode ? accountMap.get(acc.parentCode) ?? null : null;
    const created = await client.account.create({
      data: {
        companyId,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        subType: acc.subType ?? "",
        parentId,
        description: "",
        isSystemAccount: acc.isSystemAccount,
        isActive: true,
        currency,
        currentBalance: 0,
        reconcile: acc.reconcile ?? false,
        allowManualEntries: acc.allowManualEntries ?? true,
      },
    });
    accountMap.set(acc.code, created.id);
  }
  return { created: DEFAULT_CHART_OF_ACCOUNTS.length, skipped: false };
}

/**
 * Every company needs somewhere to post: the sales, purchase, bank, payroll and
 * general journals, plus the open period for the current year. Without them the
 * first invoice fails with "journal not configured" and nothing can be posted.
 */
export async function seedDefaultJournals(client: any, companyId: string) {
  const journals = [
    { code: "SAL", name: "يومية المبيعات", description: "فواتير البيع وإشعارات الدائن" },
    { code: "PUR", name: "يومية المشتريات", description: "فواتير المشتريات" },
    { code: "BNK", name: "يومية البنك", description: "الدفعات والسندات البنكية" },
    { code: "PAY", name: "يومية الرواتب", description: "مسيرات الرواتب" },
    { code: "GEN", name: "يومية عامة", description: "القيود والسندات الأخرى" },
  ];
  let created = 0;
  for (const journal of journals) {
    const existing = await client.journal.findFirst({ where: { companyId, code: journal.code } });
    if (existing) continue;
    await client.journal.create({ data: { companyId, ...journal } });
    created += 1;
  }
  return { created, total: journals.length };
}

/** The current calendar year, open, so a new company can post today. */
export async function seedCurrentFiscalPeriod(client: any, companyId: string) {
  const year = new Date().getUTCFullYear();
  const name = `سنة ${year}`;
  const existing = await client.fiscalPeriod.findFirst({ where: { companyId, name } });
  if (existing) return { created: false };
  await client.fiscalPeriod.create({
    data: {
      companyId,
      name,
      startDate: new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0)),
      endDate: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)),
    },
  });
  return { created: true };
}

/**
 * The VAT rate a country applies, as a whole percent. A Saudi company's invoice
 * line defaults to 15% because that is the rate the law names, not because a
 * screen remembered it.
 */
export function defaultVatPercent(currency: string | null | undefined): number {
  const rates: Record<string, number> = {
    SAR: 15,
    AED: 5,
    BHD: 10,
    KWD: 5,
    QAR: 5,
    OMR: 5,
    EGP: 14,
    JOD: 16,
  };
  return rates[(currency ?? "").trim().toUpperCase()] ?? 15;
}

/**
 * One VAT rate per company, marked default, so a new invoice line and a new
 * product start at the country's rate instead of at zero. Idempotent: a company
 * that already has a default keeps it.
 */
export async function seedDefaultTaxRate(client: any, companyId: string, currency: string) {
  const existing = await client.taxRate.findFirst({
    where: { companyId, isDefault: true },
    select: { id: true },
  });
  if (existing) return { created: false };
  const percent = defaultVatPercent(currency);
  // TaxRate.rate is percent x 10000, the unit the tax-rates API writes
  const rate = percent * 10000;
  const name = `VAT ${percent}%`;
  const clash = await client.taxRate.findFirst({ where: { companyId, name }, select: { id: true } });
  if (clash) {
    await client.taxRate.update({ where: { id: clash.id }, data: { isDefault: true, isActive: true } });
    return { created: false };
  }
  await client.taxRate.create({
    data: {
      companyId,
      name,
      rate,
      isDefault: true,
      isActive: true,
      description: `ضريبة القيمة المضافة ${percent}%`,
    },
  });
  return { created: true };
}

/** Everything a new company needs to keep books: chart, journals, open period, VAT rate. */
export async function seedCompanyAccounting(client: any, companyId: string, currency: string) {
  const chart = await seedChartOfAccounts(client, companyId, currency);
  const journals = await seedDefaultJournals(client, companyId);
  const period = await seedCurrentFiscalPeriod(client, companyId);
  const taxRate = await seedDefaultTaxRate(client, companyId, currency);
  return { chart, journals, period, taxRate };
}
