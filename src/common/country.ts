/**
 * One key per country, whatever the record says. Employee.country is free text
 * ("Egypt", "EG", "مصر"), and policies are looked up by country, so both sides
 * go through this before they are compared.
 */
const ALIASES: Record<string, string> = {
  EG: "EG",
  EGY: "EG",
  EGYPT: "EG",
  "مصر": "EG",
  SA: "SA",
  SAU: "SA",
  KSA: "SA",
  SAUDI: "SA",
  "SAUDI ARABIA": "SA",
  "KINGDOM OF SAUDI ARABIA": "SA",
  "السعودية": "SA",
  "المملكة العربية السعودية": "SA",
};

export function normalizeCountryKey(value: string): string {
  const cleaned = value.trim().replace(/\s+/g, " ").toLocaleUpperCase("en-US");
  return ALIASES[cleaned] ?? cleaned;
}

export function countryKeyOf(value: string | null | undefined): string | null {
  return value?.trim() ? normalizeCountryKey(value) : null;
}

/**
 * The currency an employee is paid in. Employee.currency defaults to SAR in the
 * schema, so a SAR on a non-Saudi employee of a company that books in another
 * currency is the untouched default, not a statement about their pay.
 */
export function employeePayCurrency(
  employee: { currency?: string | null; country?: string | null },
  companyCurrency: string,
): string {
  const own = employee.currency || companyCurrency;
  if (own === "SAR" && companyCurrency !== "SAR" && countryKeyOf(employee.country) !== "SA") {
    return companyCurrency;
  }
  return own;
}
