import { BadRequestException } from "@nestjs/common";

/**
 * Report periods.
 *
 * Two kinds of column meet here and they are not the same thing:
 * - a calendar date (an installment's dueDate, an expense's expenseDate) is a
 *   day without a clock. It is grouped by its own UTC month, because shifting
 *   it into a timezone would move the 1st of a month into the previous one.
 * - an instant (a payment's paidAt, a contract's activatedAt) happened at a
 *   moment, and the month it belongs to is the month on the company's wall
 *   clock.
 *
 * Queries therefore fetch a window padded by a day on each side, and the
 * grouping below decides which month each row lands in.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MAX_RANGE_MONTHS = 36;
export const DEFAULT_RANGE_MONTHS = 12;

export function toDateOnly(value: string): string {
  const trimmed = value.trim();
  if (DATE_ONLY.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`"${value}" is not a date (expected YYYY-MM-DD)`);
  }
  return parsed.toISOString().slice(0, 10);
}

export function startOfUtcDay(day: string): Date {
  return new Date(`${toDateOnly(day)}T00:00:00.000Z`);
}

export function endOfUtcDay(day: string): Date {
  return new Date(`${toDateOnly(day)}T23:59:59.999Z`);
}

/** Widen a [from, to] day range by one day on each side (timezone safety). */
export function padWindow(from: Date, to: Date): { start: Date; end: Date } {
  return { start: new Date(from.getTime() - DAY_MS), end: new Date(to.getTime() + DAY_MS) };
}

/** The month of a calendar-date column: "2026-12". */
export function monthKeyUtc(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** The month of an instant on the company's wall clock: "2026-12". */
export function monthKeyIn(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).format(date);
}

/** Every month from `from` to `to`, inclusive, so a quiet month is still a row. */
export function monthsInRange(from: string, to: string): string[] {
  const start = toDateOnly(from);
  const end = toDateOnly(to);
  const [startYear, startMonth] = start.split("-").map(Number);
  const [endYear, endMonth] = end.split("-").map(Number);
  const months: string[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

function firstDayOfMonthMonthsAgo(now: Date, monthsAgo: number): string {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() - monthsAgo;
  const date = new Date(Date.UTC(year, month, 1));
  return date.toISOString().slice(0, 10);
}

export interface ResolvedRange {
  from: string;
  to: string;
  start: Date;
  end: Date;
  months: string[];
}

/**
 * A report range: both ends required, or the last 12 months. A range wider
 * than 36 months is refused instead of silently timing out on a big tenant.
 */
export function resolveRange(from?: string, to?: string, now: Date = new Date()): ResolvedRange {
  const resolvedTo = to ? toDateOnly(to) : now.toISOString().slice(0, 10);
  const resolvedFrom = from ? toDateOnly(from) : firstDayOfMonthMonthsAgo(now, DEFAULT_RANGE_MONTHS - 1);
  if (resolvedFrom > resolvedTo) {
    throw new BadRequestException(`"from" (${resolvedFrom}) is after "to" (${resolvedTo})`);
  }
  const months = monthsInRange(resolvedFrom, resolvedTo);
  if (months.length > MAX_RANGE_MONTHS) {
    throw new BadRequestException(
      `range spans ${months.length} months; the maximum is ${MAX_RANGE_MONTHS}`,
    );
  }
  return {
    from: resolvedFrom,
    to: resolvedTo,
    start: startOfUtcDay(resolvedFrom),
    end: endOfUtcDay(resolvedTo),
    months,
  };
}

/** Whole days from `dueDate` to `asOf`, never negative. */
export function daysPast(dueDate: Date, asOf: Date): number {
  const due = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
  const now = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  return Math.max(0, Math.floor((now - due) / DAY_MS));
}

export const AGEING_BUCKETS = ["d0_30", "d31_60", "d61_90", "d90plus"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

/** 0-30 / 31-60 / 61-90 / 90+ days past due. */
export function ageingBucket(days: number): AgeingBucket {
  if (days <= 30) return "d0_30";
  if (days <= 60) return "d31_60";
  if (days <= 90) return "d61_90";
  return "d90plus";
}

export function emptyBuckets(): Record<AgeingBucket, string> {
  return { d0_30: "0.00", d31_60: "0.00", d61_90: "0.00", d90plus: "0.00" };
}
