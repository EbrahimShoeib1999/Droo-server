import { Prisma } from "@prisma/client";

/**
 * Money in these reports is never a JS float.
 *
 * Every amount the database stores is a Decimal (numeric), and every amount a
 * report returns is a 2-decimal string. Arithmetic goes through Decimal.js
 * (the one Prisma ships), rounds half-up at the last step, and a total is the
 * sum of the rounded lines a caller can see - so the number at the bottom of a
 * table always equals the numbers above it, to the fils.
 */
export type MoneyInput = Prisma.Decimal | string | number | null | undefined;

const Decimal = Prisma.Decimal;

export function dec(value: MoneyInput): Prisma.Decimal {
  if (value === null || value === undefined) return new Decimal(0);
  if (typeof value === "string" && value.trim() === "") return new Decimal(0);
  return new Decimal(value as Prisma.Decimal.Value);
}

/** Two decimals, half-up (the rounding a finance team expects: 1.005 -> 1.01). */
export function round2(value: MoneyInput): Prisma.Decimal {
  return dec(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** The wire form of an amount: "1250.00", never 1250 or 1250.0000001. */
export function money(value: MoneyInput): string {
  return round2(value).toFixed(2);
}

/**
 * Sum of already-rounded amounts. Using the rounded values (not the raw ones)
 * is deliberate: it is what makes `totals` equal the sum of `items`.
 */
export function sumMoney(values: MoneyInput[]): Prisma.Decimal {
  let total = new Decimal(0);
  for (const value of values) total = total.plus(round2(value));
  return total;
}

export function moneyTotal(values: MoneyInput[]): string {
  return sumMoney(values).toFixed(2);
}

/** part/whole as a percentage with two decimals; null when whole is zero. */
export function pct(part: MoneyInput, whole: MoneyInput): number | null {
  const denominator = dec(whole);
  if (denominator.isZero()) return null;
  return dec(part).div(denominator).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** count-based percentage with two decimals; null when the denominator is zero. */
export function ratio(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((part / whole) * 10000) / 100;
}

/** Decimal or null, so "no data yet" is never confused with zero. */
export function nullableMoney(value: MoneyInput): string | null {
  if (value === null || value === undefined) return null;
  return money(value);
}
