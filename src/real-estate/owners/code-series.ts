import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

/**
 * Codes like `OWN-0007` / `OWS-0003` are per-company series. The number is derived from the
 * highest existing code with that prefix, and the create is retried when two requests race onto
 * the same number: `@@unique([companyId, code])` is what actually guarantees uniqueness, this
 * just keeps the retry invisible instead of turning a concurrent create into a 500.
 */
export async function nextSeriesCode(
  delegate: { findFirst: (args: any) => Promise<any> },
  companyId: string,
  prefix: string,
): Promise<string> {
  const last = await delegate.findFirst({
    where: { companyId, code: { startsWith: `${prefix}-` } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const current = last?.code ? Number.parseInt(String(last.code).slice(prefix.length + 1), 10) : 0;
  const next = Number.isFinite(current) ? current + 1 : 1;
  return `${prefix}-${String(next).padStart(4, "0")}`;
}

/** True when Prisma rejected the write because a unique constraint was violated. */
export function isUniqueViolation(error: unknown, field?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== "P2002") return false;
  if (!field) return true;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  if (!target) return false;
  const columns = Array.isArray(target) ? target.map(String) : [String(target)];
  return columns.includes(field);
}

/**
 * Creates a row with a generated code, retrying when a concurrent create took the number.
 * A caller-supplied code that collides is a real 409, not a retry.
 */
export async function createWithSeriesCode<T>(
  delegate: { findFirst: (args: any) => Promise<any> },
  companyId: string,
  prefix: string,
  suppliedCode: string | undefined,
  create: (code: string) => Promise<T>,
  label: string,
): Promise<T> {
  const trimmed = suppliedCode?.trim();
  if (trimmed) {
    try {
      return await create(trimmed);
    } catch (error) {
      if (isUniqueViolation(error, "code")) {
        throw new ConflictException({
          message: `${label} code "${trimmed}" is already used in this company`,
          errors: { code: [`${label} code "${trimmed}" is already used in this company`] },
        });
      }
      throw error;
    }
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = await nextSeriesCode(delegate, companyId, prefix);
    try {
      return await create(code);
    } catch (error) {
      if (isUniqueViolation(error, "code")) continue;
      throw error;
    }
  }
  throw new ConflictException({
    message: `Could not allocate a ${label} code; retry the request`,
    errors: { _form: [`Could not allocate a ${label} code; retry the request`] },
  });
}
