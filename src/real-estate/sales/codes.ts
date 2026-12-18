import { Prisma } from "@prisma/client";

/**
 * Human codes (LED-0001, RSV-0007, SAL-0012 ...) are sequential per company.
 * Two requests can read the same count at the same instant, so every insert
 * that carries a code is retried when the unique index rejects the duplicate:
 * the second attempt sees the first one's row and takes the next number.
 */
export function isUniqueViolation(error: unknown, ...constraints: string[]): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  const names = (Array.isArray(target) ? target : [target]).map((item) => String(item ?? ""));
  return constraints.some((constraint) => names.some((name) => name.includes(constraint)));
}

export function formatCode(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Run an insert that carries a generated code, retrying only when the code
 * itself collided. Any other unique violation (one live contract per unit, one
 * active reservation per unit) is the caller's conflict to report.
 */
export async function withCodeRetry<T>(
  attempt: (tryNumber: number) => Promise<T>,
  constraint = "code",
  tries = 5,
): Promise<T> {
  let lastError: unknown;
  for (let tryNumber = 1; tryNumber <= tries; tryNumber++) {
    try {
      return await attempt(tryNumber);
    } catch (error) {
      if (!isUniqueViolation(error, constraint)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}
