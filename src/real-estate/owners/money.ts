import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

/**
 * Money in this module is `Prisma.Decimal` end to end: every amount is read as a Decimal,
 * multiplied/divided as a Decimal, rounded once at the point it becomes a stored or reported
 * amount, and handed back to the client as a string. No `number` ever touches an amount.
 *
 * `MONEY_SCALE` is 2 (the scale of every Decimal(14,2) column). `ROUND_HALF_UP` is the
 * convention used for statements and meter amounts: a half-cent rounds away from zero, which
 * is what an invoice reader expects and what keeps a negative-free statement monotone.
 */
export const Decimal = Prisma.Decimal;
export type Dec = Prisma.Decimal;

export const MONEY_SCALE = 2;
const ROUNDING = Prisma.Decimal.ROUND_HALF_UP;

/** A Decimal from client input. Anything that is not a finite number is a 400 naming the field. */
export function dec(
  value: string | number | Prisma.Decimal | null | undefined,
  field: string,
): Dec {
  if (value === null || value === undefined || value === "") {
    throw new BadRequestException({
      message: `${field} is required`,
      errors: { [field]: [`${field} is required`] },
    });
  }
  let parsed: Dec;
  try {
    parsed = new Decimal(value as Prisma.Decimal.Value);
  } catch {
    throw new BadRequestException({
      message: `${field} must be a number`,
      errors: { [field]: [`${field} must be a number`] },
    });
  }
  if (!parsed.isFinite()) {
    throw new BadRequestException({
      message: `${field} must be a number`,
      errors: { [field]: [`${field} must be a number`] },
    });
  }
  return parsed;
}

/** An optional Decimal: absent means zero, present is validated like `dec`. */
export function decOrZero(
  value: string | number | Prisma.Decimal | null | undefined,
  field: string,
): Dec {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  return dec(value, field);
}

/** Rounds to the money scale — the single place a computed amount becomes storable. */
export function money(value: Dec): Dec {
  return value.toDecimalPlaces(MONEY_SCALE, ROUNDING);
}

/** The wire format: always two decimals, always a string. */
export function moneyString(value: Dec | string | number): string {
  return new Decimal(value as Prisma.Decimal.Value).toDecimalPlaces(MONEY_SCALE, ROUNDING).toFixed(2);
}

export function sumDecimals(values: readonly Dec[]): Dec {
  return values.reduce((total, value) => total.plus(value), new Decimal(0));
}

/** Rejects an amount with more decimals than the money scale instead of silently truncating. */
export function assertMoneyScale(value: Dec, field: string): void {
  if (value.decimalPlaces() > MONEY_SCALE) {
    throw new BadRequestException({
      message: `${field} must have at most ${MONEY_SCALE} decimals`,
      errors: { [field]: [`${field} must have at most ${MONEY_SCALE} decimals`] },
    });
  }
}

export function isPositive(value: Dec): boolean {
  return value.greaterThan(0);
}
