/**
 * The currency a ledger row is booked in when the caller names none.
 *
 * Entries used to fall back to a hardcoded "SAR", so an EGP company's journal
 * recorded foreign-currency rows while every document and report printed EGP.
 * The company is the authority; "SAR" survives only as the last resort for a
 * company row that predates defaultCurrency.
 */
export async function resolveCompanyCurrency(prisma: any, companyId: string): Promise<string> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { defaultCurrency: true },
  });
  return company?.defaultCurrency || "SAR";
}
