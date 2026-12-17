import { AccountType } from "@prisma/client";

/**
 * The chart every new company starts with. It lives outside the accounts
 * service so company creation can seed it in the same transaction that creates
 * the company, instead of leaving a fresh tenant with no accounts at all.
 */
export const DEFAULT_CHART_OF_ACCOUNTS = [
    { code: "1000", name: "Current Assets", nameAr: "الأصول المتداولة", type: AccountType.ASSET, subType: "current", isSystemAccount: true },
    { code: "1100", name: "Cash and Cash Equivalents", nameAr: "النقد وما في حكمه", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1110", name: "Cash on Hand", nameAr: "صندوق النقدية", type: AccountType.ASSET, subType: "current", parentCode: "1100", isSystemAccount: true, allowManualEntries: true },
    { code: "1120", name: "Bank Accounts", nameAr: "الحسابات البنكية", type: AccountType.ASSET, subType: "current", parentCode: "1100", isSystemAccount: true, allowManualEntries: true },
    { code: "1200", name: "Accounts Receivable", nameAr: "الحسابات المدينة", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1210", name: "Trade Receivables", nameAr: "ذمم تجارية", type: AccountType.ASSET, subType: "current", parentCode: "1200", isSystemAccount: true, reconcile: true },
    { code: "1220", name: "Other Receivables", nameAr: "ذمم أخرى", type: AccountType.ASSET, subType: "current", parentCode: "1200", isSystemAccount: true },
    { code: "1300", name: "Inventory", nameAr: "المخزون", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1310", name: "Raw Materials", nameAr: "مواد خام", type: AccountType.ASSET, subType: "current", parentCode: "1300", isSystemAccount: true },
    { code: "1320", name: "Finished Goods", nameAr: "منتجات تامة", type: AccountType.ASSET, subType: "current", parentCode: "1300", isSystemAccount: true },
    { code: "1400", name: "Prepaid Expenses", nameAr: "مصروفات مدفوعة مقدماً", type: AccountType.ASSET, subType: "current", parentCode: "1000", isSystemAccount: true },
    { code: "1500", name: "Non-Current Assets", nameAr: "الأصول غير المتداولة", type: AccountType.ASSET, subType: "non_current", isSystemAccount: true },
    { code: "1510", name: "Property, Plant & Equipment", nameAr: "الممتلكات والمصانع والمعدات", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },
    { code: "1520", name: "Accumulated Depreciation", nameAr: "إهلاك متراكم", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },
    { code: "1530", name: "Intangible Assets", nameAr: "أصول غير ملموسة", type: AccountType.ASSET, subType: "non_current", parentCode: "1500", isSystemAccount: true },

    { code: "2000", name: "Current Liabilities", nameAr: "الالتزامات المتداولة", type: AccountType.LIABILITY, subType: "current", isSystemAccount: true },
    { code: "2100", name: "Accounts Payable", nameAr: "الحسابات الدائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2110", name: "Trade Payables", nameAr: "ذمم تجارية دائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2100", isSystemAccount: true, reconcile: true },
    { code: "2120", name: "Other Payables", nameAr: "ذمم أخرى دائنة", type: AccountType.LIABILITY, subType: "current", parentCode: "2100", isSystemAccount: true },
    { code: "2200", name: "Accrued Expenses", nameAr: "مصروفات مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2300", name: "VAT Payable", nameAr: "ضريبة القيمة المضافة مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2400", name: "Zakat Payable", nameAr: "الزكاة مستحقة", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },
    { code: "2500", name: "Short-term Loans", nameAr: "قروض قصيرة الأجل", type: AccountType.LIABILITY, subType: "current", parentCode: "2000", isSystemAccount: true },

    { code: "3000", name: "Equity", nameAr: "حقوق الملكية", type: AccountType.EQUITY, subType: "equity", isSystemAccount: true },
    { code: "3100", name: "Share Capital", nameAr: "رأس المال", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    { code: "3200", name: "Retained Earnings", nameAr: "الأرباح المحتجزة", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },
    { code: "3300", name: "Current Year Earnings", nameAr: "أرباح السنة الحالية", type: AccountType.EQUITY, subType: "equity", parentCode: "3000", isSystemAccount: true },

    { code: "4000", name: "Revenue", nameAr: "الإيرادات", type: AccountType.INCOME, subType: "operating", isSystemAccount: true },
    { code: "4100", name: "Sales Revenue", nameAr: "إيرادات المبيعات", type: AccountType.INCOME, subType: "operating", parentCode: "4000", isSystemAccount: true },
    { code: "4110", name: "Product Sales", nameAr: "مبيعات منتجات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    { code: "4120", name: "Service Revenue", nameAr: "إيرادات خدمات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    // contra revenue: credit notes debit this instead of the sales account, so
    // net revenue stays readable in the income statement
    { code: "4103", name: "Sales Returns", nameAr: "مرتجع مبيعات", type: AccountType.INCOME, subType: "operating", parentCode: "4100", isSystemAccount: true },
    { code: "4200", name: "Other Income", nameAr: "إيرادات أخرى", type: AccountType.INCOME, subType: "non_operating", parentCode: "4000", isSystemAccount: true },

    { code: "5000", name: "Cost of Goods Sold", nameAr: "تكلفة البضاعة المباعة", type: AccountType.EXPENSE, subType: "cogs", isSystemAccount: true },
    { code: "5100", name: "Direct Materials", nameAr: "مواد مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    { code: "5200", name: "Direct Labor", nameAr: "عمالة مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },
    { code: "5300", name: "Manufacturing Overhead", nameAr: "تكاليف تصنيع غير مباشرة", type: AccountType.EXPENSE, subType: "cogs", parentCode: "5000", isSystemAccount: true },

    { code: "6000", name: "Operating Expenses", nameAr: "مصروفات تشغيلية", type: AccountType.EXPENSE, subType: "operating", isSystemAccount: true },
    { code: "6100", name: "Salaries and Wages", nameAr: "الرواتب والأجور", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6200", name: "Rent Expense", nameAr: "إيجارات", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6300", name: "Utilities", nameAr: "مرافق", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6400", name: "Depreciation Expense", nameAr: "مصروف إهلاك", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6500", name: "Marketing Expense", nameAr: "مصروفات تسويق", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6600", name: "Professional Fees", nameAr: "أتعاب مهنية", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },
    { code: "6700", name: "Travel Expense", nameAr: "مصروفات سفر", type: AccountType.EXPENSE, subType: "operating", parentCode: "6000", isSystemAccount: true },

    { code: "7000", name: "Finance Costs", nameAr: "تكاليف تمويل", type: AccountType.EXPENSE, subType: "finance", isSystemAccount: true },
    { code: "7100", name: "Interest Expense", nameAr: "مصروف فوائد", type: AccountType.EXPENSE, subType: "finance", parentCode: "7000", isSystemAccount: true },
    { code: "7200", name: "Bank Charges", nameAr: "رسوم بنكية", type: AccountType.EXPENSE, subType: "finance", parentCode: "7000", isSystemAccount: true },
];

/**
 * Idempotent: a company that already has accounts is left untouched. Runs on a
 * plain client or a transaction client, so it can join company creation.
 */
export async function seedChartOfAccounts(
  client: any,
  companyId: string,
  currency = "SAR",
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
