import { fieldError } from "./errors.js";

/**
 * Money is carried as a decimal string end to end (API contract §0.6) and
 * arithmetic happens in integer minor units (halalas/cents). Floating point is
 * never used for an amount: `0.1 + 0.2` would put a cent-shaped hole in an
 * installment schedule that is supposed to add up to the contract total.
 *
 * The column is Decimal(14,2): at most 12 integer digits and 2 decimals.
 */
const MONEY = /^-?\d{1,12}(?:\.\d{1,2})?$/;

export function parseMoney(
  value: string | number | null | undefined,
  field: string,
  options: { required?: boolean } = {},
): number {
  const required = options.required ?? true;
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    if (!required) return 0;
    throw fieldError(field, "an amount is required");
  }
  const raw = typeof value === "number" ? numberToRaw(value) : String(value).trim();
  if (!MONEY.test(raw)) {
    throw fieldError(field, "must be a decimal amount with at most 2 decimal places");
  }
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = (negative ? raw.slice(1) : raw).split(".");
  const minor = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return negative ? -minor : minor;
}

function numberToRaw(value: number): string {
  if (!Number.isFinite(value)) return "not-a-number";
  // String(1250.5) === "1250.5"; anything with more than 2 decimals fails the
  // pattern instead of being silently rounded by the API.
  return String(value);
}

/** Minor units back to the decimal string the database and the API speak. */
export function formatMoney(minor: number): string {
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/**
 * A Decimal column comes back as Prisma.Decimal (or a string, depending on the
 * path). Normalise it to a 2-decimal string for responses and for arithmetic.
 */
export function moneyOf(value: unknown, field = "amount"): string {
  if (value === null || value === undefined) return "0.00";
  return formatMoney(parseMoney(String(value), field, { required: false }));
}

/** Sum of minor-unit amounts, in minor units. */
export function sumMinor(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0);
}
