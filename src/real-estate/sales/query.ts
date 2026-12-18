import { Prisma } from "@prisma/client";
import { fieldError } from "./errors.js";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface RawListQuery {
  page?: string | number;
  limit?: string | number;
  q?: string;
  sort?: string;
}

export interface Page {
  page: number;
  limit: number;
  skip: number;
}

function positiveInt(value: string | number | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function pageOf(query: RawListQuery): Page {
  const page = positiveInt(query.page, 1);
  const limit = Math.min(positiveInt(query.limit, DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  return { page, limit, skip: (page - 1) * limit };
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export function pageResult<T>(items: T[], total: number, page: Page): PageResult<T> {
  return { items, total, page: page.page, limit: page.limit };
}

/**
 * `sort=<field>:<asc|desc>` with a per-resource allow list (API contract §0.3).
 * An unknown field is a 400 naming the allowed ones - never a silent default,
 * because a screen that asked for "dueDate:asc" and got createdAt order looks
 * broken to the person using it.
 */
export function orderByOf<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  fallback: readonly [T, Prisma.SortOrder] = ["createdAt" as T, "desc"],
): Record<string, Prisma.SortOrder> {
  if (!raw || raw.trim() === "") return { [fallback[0]]: fallback[1] };
  const [field, direction] = raw.trim().split(":");
  if (!field || !allowed.includes(field as T)) {
    throw fieldError("sort", `sort field must be one of ${allowed.join(", ")}`);
  }
  const dir = (direction ?? "asc").toLowerCase();
  if (dir !== "asc" && dir !== "desc") {
    throw fieldError("sort", "sort direction must be asc or desc");
  }
  return { [field]: dir as Prisma.SortOrder };
}

/** A trimmed `q` or undefined, so an empty search box is not a filter. */
export function searchOf(q: string | undefined): string | undefined {
  const trimmed = q?.trim();
  return trimmed ? trimmed : undefined;
}
