import { HttpException, HttpStatus } from "@nestjs/common";
import { Prisma } from "@prisma/client";

/** Money is a Prisma Decimal everywhere; the API speaks it as a 2dp string. */
export const D = Prisma.Decimal;
export type Money = Prisma.Decimal;

export function fieldErrors(
  errors: Record<string, string[]>,
  message = "Validation failed",
  status: number = HttpStatus.BAD_REQUEST,
): HttpException {
  return new HttpException({ message, statusCode: status, errors }, status);
}

/** 400 with the message attached to the field the client has to fix. */
export function badField(field: string, message: string): never {
  throw fieldErrors({ [field]: [message] });
}

/** 409 with the message attached to `_form` (a conflict that is not one field). */
export function conflictForm(message: string): never {
  throw fieldErrors({ _form: [message] }, message, HttpStatus.CONFLICT);
}

export interface SortSpec {
  field: string;
  dir: "asc" | "desc";
}

export interface ListQuery {
  page: number;
  limit: number;
  skip: number;
  q?: string;
  sort: SortSpec;
  raw: Record<string, any>;
}

/**
 * `q` + `sort=<field>:<asc|desc>` + `page`/`limit`, with a per-resource allowlist.
 * Anything outside the allowlist is a 400, never a silent fallback.
 */
export function parseListQuery(
  raw: Record<string, any>,
  allowedSort: Record<string, string[]>,
  defaultSort: string,
  maxLimit = 100,
): ListQuery {
  const page = raw?.page === undefined || raw?.page === "" ? 1 : Number(raw.page);
  const limit = raw?.limit === undefined || raw?.limit === "" ? 20 : Number(raw.limit);
  if (!Number.isInteger(page) || page < 1) badField("page", "must be an integer greater than or equal to 1");
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    badField("limit", `must be an integer between 1 and ${maxLimit}`);
  }

  const sortRaw = String(raw?.sort ?? defaultSort).trim();
  const [field, dirRaw] = sortRaw.split(":");
  const dir = String(dirRaw ?? "desc").toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(allowedSort, field)) {
    badField("sort", `field must be one of: ${Object.keys(allowedSort).join(", ")}`);
  }
  if (dir !== "asc" && dir !== "desc") badField("sort", "direction must be asc or desc");

  const q = typeof raw?.q === "string" && raw.q.trim() !== "" ? raw.q.trim() : undefined;
  return { page, limit, skip: (page - 1) * limit, q, sort: { field, dir }, raw: raw ?? {} };
}

/** Turns an allowlisted sort field into a Prisma orderBy object (supports nested paths). */
export function orderByFor(sort: SortSpec, allowedSort: Record<string, string[]>): any {
  const path = allowedSort[sort.field];
  let node: any = sort.dir;
  for (let i = path.length - 1; i >= 0; i -= 1) node = { [path[i]]: node };
  return node;
}

export function parseDateParam(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) badField(field, "must be a valid date (YYYY-MM-DD or ISO 8601)");
  return date;
}

/** Start of the UTC day for a `YYYY-MM-DD` bound (dates are calendar days, not instants). */
export function dayStart(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00.000Z`) : new Date(text);
  if (Number.isNaN(date.getTime())) badField(field, "must be a valid date (YYYY-MM-DD)");
  return date;
}

export function dayEnd(value: unknown, field: string): Date | undefined {
  const start = dayStart(value, field);
  if (!start) return undefined;
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

/** Client money (string per the contract, numbers tolerated) -> Decimal, max 2dp. */
export function toMoney(value: unknown, field: string): Money {
  if (value === undefined || value === null || value === "") badField(field, "is required");
  let decimal: Prisma.Decimal;
  try {
    decimal = new D(String(value));
  } catch {
    badField(field, "must be a decimal amount");
  }
  if (!decimal!.isFinite()) badField(field, "must be a finite decimal amount");
  const rounded = decimal!.toDecimalPlaces(2, D.ROUND_HALF_UP);
  if (rounded.decimalPlaces() > 2 && !rounded.equals(decimal!)) {
    badField(field, "must have at most 2 decimal places");
  }
  return rounded;
}

/** Decimal -> the 2dp string the API contract returns for every amount. */
export function money(value: Prisma.Decimal | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value.toFixed(2);
}

export function moneyOf(value: Prisma.Decimal | null | undefined): string {
  return (value ?? new D(0)).toFixed(2);
}

export function paginated<T>(items: T[], total: number, query: ListQuery) {
  return { items, total, page: query.page, limit: query.limit };
}

/** Clamp-safe month arithmetic: Jan 31 + 1 month is Feb 28, not Mar 3. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
}
