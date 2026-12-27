import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { normalizePortalAccess } from "./portal-atoms.js";

export { normalizePortalAccess };

/** The value to store. "No restriction" is a database NULL, never `[]`. */
export function portalAccessForWrite(value: unknown): string[] | typeof Prisma.DbNull {
  if (Array.isArray(value) && value.some((entry) => typeof entry !== "string")) {
    throw new BadRequestException("portalAccess must be an array of strings");
  }
  return normalizePortalAccess(value) ?? Prisma.DbNull;
}
