import { BadRequestException } from "@nestjs/common";

/**
 * Retail module — the small pieces every screen shares.
 *
 * Money is minor units everywhere (halalas, piasters), exactly like the ledger:
 * a price of 25.00 is 2500. Quantities are whole units. Nothing here reads or
 * writes the database; the rules that need a row lock live in the services.
 */

/** Rounds a money amount to the nearest minor unit. */
export function money(value: number): number {
  return Math.round(Number(value) || 0);
}

/**
 * Tax for one line, in minor units.
 *
 * `rate` is stored the way the finance module stores it: percent × 10,000
 * (14% = 140000), so the divisor is 1,000,000 for a base in minor units.
 */
export function lineTax(base: number, rate: number): number {
  if (!rate || base <= 0) return 0;
  return Math.round((base * rate) / 1_000_000);
}

/**
 * Splits a sale-level discount across the lines in proportion to their value.
 *
 * The last line absorbs the rounding remainder so the parts always add back to
 * the discount exactly: a screen that shows "خصم 10" and lines that add up to
 * 9.99 is a bug the customer sees.
 */
export function allocateDiscount(totalDiscount: number, lineTotals: number[]): number[] {
  const total = lineTotals.reduce((sum, value) => sum + value, 0);
  if (totalDiscount <= 0 || total <= 0) return lineTotals.map(() => 0);
  const capped = Math.min(totalDiscount, total);
  const parts = lineTotals.map((value) => Math.floor((capped * value) / total));
  const allocated = parts.reduce((sum, value) => sum + value, 0);
  const remainder = capped - allocated;
  if (remainder !== 0) {
    let index = lineTotals.length - 1;
    for (let i = lineTotals.length - 1; i >= 0; i -= 1) {
      if (lineTotals[i] > 0) {
        index = i;
        break;
      }
    }
    parts[index] += remainder;
  }
  return parts;
}

/** A quantity a person typed: whole units, never negative, never zero. */
export function positiveQuantity(value: unknown, label: string): number {
  const quantity = Math.trunc(Number(value));
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new BadRequestException(`${label}: الكمية لازم تكون رقم صحيح أكبر من صفر`);
  }
  return quantity;
}
