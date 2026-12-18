import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** The shape every agency list endpoint reads its paging from. */
export interface PagingInput {
  page?: number | string;
  limit?: number | string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

function toPositiveInt(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

export function pageParams(query: PagingInput = {}) {
  const page = Math.max(1, toPositiveInt(query.page, 1));
  const limit = Math.min(MAX_PAGE_SIZE, toPositiveInt(query.limit, DEFAULT_PAGE_SIZE));
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

/** Free-text search across the given columns, case-insensitive. */
export function searchFilter(
  q: string | undefined,
  fields: readonly string[],
): Record<string, unknown>[] | undefined {
  const term = (q ?? "").trim();
  if (!term) return undefined;
  return fields.map((field) => ({ [field]: { contains: term, mode: "insensitive" } }));
}

export function decimalOf(value: unknown): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) return value;
  if (value === null || value === undefined || value === "") return new Prisma.Decimal(0);
  try {
    return new Prisma.Decimal(value as Prisma.Decimal.Value);
  } catch {
    return new Prisma.Decimal(0);
  }
}

/** Every money value leaves the API as a decimal string with two places. */
export function money(value: unknown): string {
  return decimalOf(value).toFixed(2);
}

/**
 * Invoice columns store the smallest currency unit (halala for SAR) and the
 * agency's own amounts are written in the currency unit, so both directions
 * are converted in one place instead of at every call site.
 */
export function moneyFromMinorUnits(value: number | null | undefined): string {
  const minor = Number(value ?? 0);
  if (!Number.isFinite(minor)) return "0.00";
  return new Prisma.Decimal(Math.round(minor)).div(100).toFixed(2);
}

export function minorUnitsOf(value: unknown): number {
  return decimalOf(value).mul(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseDateBound(value: string | undefined, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException({
      message: "Invalid date",
      errors: { [field]: [`${field} must be an ISO date`] },
    });
  }
  return date;
}

export function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

export function startOfNextMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0, 0));
}

export function percent(part: Prisma.Decimal, whole: Prisma.Decimal): string {
  if (whole.isZero()) return "0.00";
  return part.div(whole).mul(100).toFixed(2);
}

/**
 * What a quotation or contract form is worth: quantity times unit price per
 * line, plus VAT unless the lines already carry it. The same arithmetic the
 * quotation screen runs, so a project launched from a contract starts with the
 * budget the contract was signed for.
 */
export function formTotal(form: unknown): Prisma.Decimal {
  const payload = (form ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(payload.lines) ? (payload.lines as Record<string, unknown>[]) : [];
  let subtotal = new Prisma.Decimal(0);
  for (const line of lines) {
    const quantity = decimalOf(line?.quantity ?? 0);
    const unitPrice = decimalOf(line?.unitPrice ?? line?.price ?? 0);
    subtotal = subtotal.plus(quantity.mul(unitPrice));
  }
  const vatRate = decimalOf(payload.vatRate ?? 0);
  if (!payload.pricesIncludeVat && vatRate.gt(0)) {
    subtotal = subtotal.plus(subtotal.mul(vatRate).div(100));
  }
  return subtotal;
}

/** The deliverable rows of a contract form, each becoming a project task. */
export function formLineTitle(line: Record<string, unknown>, index: number): string {
  const candidate = line?.title ?? line?.name ?? line?.description ?? line?.service;
  const text = typeof candidate === "string" ? candidate.trim() : "";
  return text || `Deliverable ${index + 1}`;
}

/** A period label the client can print, e.g. 2026-03. */
export function periodKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}
