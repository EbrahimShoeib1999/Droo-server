/**
 * The currency a ledger row is booked in when the caller names none.
 *
 * Entries used to fall back to a hardcoded "SAR", so an EGP company's journal
 * recorded foreign-currency rows while every document and report printed EGP.
 * The company is the only authority: a company with no currency is a data
 * fault, and it fails loudly here instead of silently booking another
 * country's money.
 */
export async function resolveCompanyCurrency(prisma: any, companyId: string): Promise<string> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { defaultCurrency: true },
  });
  const currency = company?.defaultCurrency?.trim();
  if (!currency) {
    throw new Error(`Company ${companyId} has no defaultCurrency; refusing to guess a currency`);
  }
  return currency;
}
