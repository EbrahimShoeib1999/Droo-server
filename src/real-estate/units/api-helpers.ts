import { HttpException, HttpStatus } from "@nestjs/common";
import { Prisma } from "@prisma/client";

/**
 * S1 (projects + units) owns these helpers until they are promoted to
 * `src/common/**` (owner: the platform lead). Both folders import them so a
 * write in either one answers with the same error shape.
 *
 * Paging and sorting come from `src/common/dto/list-query.dto.ts` — one contract
 * for every list in the product.
 */

export interface FieldErrors {
  [field: string]: string[];
}

/** An error the form can place under a field: `{ message, statusCode, errors }`. */
export function fieldException(
  errors: FieldErrors,
  message: string,
  status: number = HttpStatus.BAD_REQUEST,
): HttpException {
  return new HttpException({ message, statusCode: status, errors }, status);
}

/** 400 with the message attached to one field. */
export function badField(field: string, message: string): never {
  throw fieldException({ [field]: [message] }, message, HttpStatus.BAD_REQUEST);
}

/** 409 for a business conflict that belongs to a field. */
export function conflictField(field: string, message: string): never {
  throw fieldException({ [field]: [message] }, message, HttpStatus.CONFLICT);
}

/** 409 for a conflict that is not tied to a single field (the form-level banner). */
export function conflictForm(message: string, extra: FieldErrors = {}): never {
  throw fieldException({ ...extra, _form: [message] }, message, HttpStatus.CONFLICT);
}

/** A case-insensitive contains across the text columns a resource searches on. */
export function searchOr(q: string | undefined, fields: string[]): any[] | undefined {
  const needle = q?.trim();
  if (!needle) return undefined;
  return fields.map((field) => ({ [field]: { contains: needle, mode: "insensitive" } }));
}

export function toDate(value: string | undefined | null, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) badField(field, `${field} must be an ISO date`);
  return d;
}

/** Money accepts a number or a decimal string; the database column is Decimal. */
export function toDecimal(
  value: number | string | undefined | null,
  field: string,
): Prisma.Decimal | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const raw = typeof value === "number" ? String(value) : value.trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(raw)) {
    badField(field, `${field} must be a positive amount with at most 2 decimals`);
  }
  return new Prisma.Decimal(raw);
}

/** True when the error is Postgres/Prisma rejecting a unique index. */
export function isUniqueViolation(error: unknown, indexName?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  if (!indexName) return true;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  if (Array.isArray(target)) return false; // column tuple, not a named partial index
  return typeof target === "string" && target.includes(indexName);
}

/** True for a foreign-key rejection (a reference row vanished mid-write). */
export function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

/** Maps a unique violation to a 409 the form can show, or rethrows. */
export function uniqueConflict(
  error: unknown,
  field: string,
  message: string,
  indexName?: string,
): never {
  if (isUniqueViolation(error, indexName)) conflictField(field, message);
  if (isForeignKeyViolation(error)) conflictForm("a referenced record no longer exists");
  throw error;
}
