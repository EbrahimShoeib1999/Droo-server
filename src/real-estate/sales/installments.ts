import { fieldError, fieldsError } from "./errors.js";
import { formatMoney, parseMoney, sumMinor } from "./money.js";

/**
 * Sale installment schedules.
 *
 * The one rule everything else hangs off: the schedule adds up to the contract
 * total, to the halala, with the down payment included as its first row. The
 * split is done in integer minor units and the remainder is spread one minor
 * unit at a time over the first rows, so a total that does not divide evenly
 * (1,000,000.01 over 3 rows) still closes exactly.
 */
export const FREQUENCIES = ["monthly", "quarterly", "semi_annual", "annual", "custom"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

const MONTHS_PER_PERIOD: Record<Exclude<Frequency, "custom">, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
};

export interface ScheduleRow {
  sequenceNo: number;
  dueDate: Date;
  amountMinor: number;
}

export interface CustomRowInput {
  dueDate: string | Date;
  amount: string | number;
}

export interface ScheduleInput {
  /** the contract total, in minor units */
  totalMinor: number;
  /** the first row when it is paid up front; 0 means no separate down payment */
  downPaymentMinor: number;
  frequency: Frequency;
  /** periodic rows only (the down payment row is extra) */
  installmentsCount?: number | null;
  startDate: Date;
  customRows?: CustomRowInput[] | null;
}

/** Month arithmetic that clamps to the end of the month (Jan 31 + 1 month = Feb 28). */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const daysInTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, daysInTargetMonth));
  return result;
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function buildSchedule(input: ScheduleInput): ScheduleRow[] {
  if (!Number.isInteger(input.totalMinor) || input.totalMinor <= 0) {
    throw fieldError("totalAmount", "the contract total must be greater than zero");
  }
  if (!Number.isInteger(input.downPaymentMinor) || input.downPaymentMinor < 0) {
    throw fieldError("downPayment", "the down payment cannot be negative");
  }
  if (input.downPaymentMinor > input.totalMinor) {
    throw fieldError("downPayment", "the down payment cannot exceed the contract total");
  }
  if (!FREQUENCIES.includes(input.frequency)) {
    throw fieldError("plan.frequency", `frequency must be one of ${FREQUENCIES.join(", ")}`);
  }
  if (!(input.startDate instanceof Date) || Number.isNaN(input.startDate.getTime())) {
    throw fieldError("plan.startDate", "a valid start date is required");
  }

  const rows =
    input.frequency === "custom" ? customSchedule(input) : periodicSchedule(input);

  const total = sumMinor(rows.map((row) => row.amountMinor));
  if (total !== input.totalMinor) {
    // Defensive: this is the invariant the whole module rests on. If a future
    // edit breaks the arithmetic, it fails here instead of in a reconciliation.
    throw fieldsError(
      { plan: [`the schedule totals ${formatMoney(total)} but the contract is ${formatMoney(input.totalMinor)}`] },
      "Installment schedule does not match the contract total",
    );
  }
  return rows;
}

function periodicSchedule(input: ScheduleInput): ScheduleRow[] {
  const frequency = input.frequency as Exclude<Frequency, "custom">;
  const count = input.installmentsCount;
  if (count === undefined || count === null) {
    throw fieldError("plan.installmentsCount", "the number of installments is required");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw fieldError("plan.installmentsCount", "the number of installments must be a whole number of at least 1");
  }

  const rows: ScheduleRow[] = [];
  let sequenceNo = 1;
  if (input.downPaymentMinor > 0) {
    rows.push({ sequenceNo: sequenceNo++, dueDate: new Date(input.startDate.getTime()), amountMinor: input.downPaymentMinor });
  }

  const remaining = input.totalMinor - input.downPaymentMinor;
  if (remaining <= 0) {
    // The down payment covered the whole contract: that is a one-row schedule.
    if (rows.length === 0) {
      throw fieldError("downPayment", "a contract with no financed amount needs a positive total");
    }
    return rows;
  }
  if (remaining < count) {
    throw fieldError(
      "plan.installmentsCount",
      `${count} installments cannot split ${formatMoney(remaining)} without a zero row`,
    );
  }

  const base = Math.floor(remaining / count);
  const remainder = remaining - base * count;
  const step = MONTHS_PER_PERIOD[frequency];
  for (let index = 0; index < count; index++) {
    rows.push({
      sequenceNo: sequenceNo++,
      dueDate: addMonths(input.startDate, (index + 1) * step),
      // The first `remainder` rows absorb one minor unit each.
      amountMinor: base + (index < remainder ? 1 : 0),
    });
  }
  return rows;
}

function customSchedule(input: ScheduleInput): ScheduleRow[] {
  const custom = input.customRows ?? [];
  if (custom.length === 0) {
    throw fieldError("plan.installments", "a custom plan needs at least one row with a due date and an amount");
  }

  const rows: ScheduleRow[] = [];
  let previousDay = Number.NEGATIVE_INFINITY;
  const errors: Record<string, string[]> = {};

  custom.forEach((row, index) => {
    const field = `plan.installments[${index}]`;
    const dueDate = row.dueDate instanceof Date ? row.dueDate : new Date(row.dueDate);
    if (Number.isNaN(dueDate.getTime())) {
      (errors[`${field}.dueDate`] ??= []).push("a valid due date is required");
      return;
    }
    const day = startOfUtcDay(dueDate);
    if (day < previousDay) {
      (errors[`${field}.dueDate`] ??= []).push("due dates must be in ascending order");
    }
    previousDay = day;

    let amountMinor: number;
    try {
      amountMinor = parseMoney(row.amount, `${field}.amount`);
    } catch (error: any) {
      const detail = error?.getResponse?.()?.errors?.[`${field}.amount`];
      (errors[`${field}.amount`] ??= []).push(detail?.[0] ?? "a valid amount is required");
      return;
    }
    if (amountMinor <= 0) {
      (errors[`${field}.amount`] ??= []).push("each row must be greater than zero");
      return;
    }
    rows.push({ sequenceNo: index + 1, dueDate, amountMinor });
  });

  if (Object.keys(errors).length > 0) throw fieldsError(errors);

  if (input.downPaymentMinor > 0) {
    const first = rows[0];
    if (first.amountMinor !== input.downPaymentMinor) {
      throw fieldError("downPayment", "with a custom plan the down payment must be the first row's amount");
    }
    if (startOfUtcDay(first.dueDate) !== startOfUtcDay(input.startDate)) {
      throw fieldError("downPayment", "the down payment row is due on the plan start date");
    }
  }

  const total = sumMinor(rows.map((row) => row.amountMinor));
  if (total !== input.totalMinor) {
    throw fieldsError(
      {
        "plan.installments": [
          `the rows total ${formatMoney(total)} but the contract is ${formatMoney(input.totalMinor)}`,
        ],
      },
      "Installment schedule does not match the contract total",
    );
  }
  return rows;
}
