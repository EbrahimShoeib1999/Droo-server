import { Prisma } from "@prisma/client";
import { D, Money, addMonths } from "./support/query.js";

const STEP_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
};

export interface PlannedInstallment {
  sequenceNo: number;
  dueDate: Date;
  amount: Money;
}

export function frequencyStep(frequency: string): number {
  return STEP_MONTHS[frequency] ?? 1;
}

export function periodCount(startDate: Date, endDate: Date, frequency: string): number {
  const step = frequencyStep(frequency);
  let months =
    (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
    (endDate.getUTCMonth() - startDate.getUTCMonth());
  // A lease that ends on the same day-of-month N months later has N periods,
  // not N+1: the end date is the end of the last period.
  if (endDate.getUTCDate() > startDate.getUTCDate()) months += 1;
  return Math.max(1, Math.ceil(months / step));
}

/**
 * The schedule must add up to the contract rent to the fils — never "close enough".
 * Every period is rounded DOWN to 2dp and the last period absorbs the remainder,
 * so the sum equals annualRent exactly (the invariant the tests assert).
 */
export function buildSchedule(
  annualRent: Money,
  startDate: Date,
  endDate: Date,
  frequency: string,
): PlannedInstallment[] {
  const count = periodCount(startDate, endDate, frequency);
  const step = frequencyStep(frequency);
  const base = annualRent.div(count).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  const planned: PlannedInstallment[] = [];
  let allocated = new D(0);

  for (let index = 0; index < count; index += 1) {
    const isLast = index === count - 1;
    const amount = isLast
      ? annualRent.minus(allocated).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : base;
    allocated = allocated.plus(amount);
    planned.push({
      sequenceNo: index + 1,
      dueDate: addMonths(startDate, index * step),
      amount,
    });
  }
  return planned;
}
