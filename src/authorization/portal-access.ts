import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

const PORTAL_PREFIX = "portals.";

/**
 * A membership's portal list in one vocabulary: bare names ("crm"), never atoms
 * ("portals.crm"). `null` means no restriction, and so do a missing list, a
 * non-list and an empty list, which is how the frontend already reads them.
 *
 * Reading never throws: a malformed row must not turn every request into a 400.
 * A non-empty list that holds no usable name stays a restriction (it opens
 * nothing) instead of silently becoming "everything".
 */
export function normalizePortalAccess(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const names = value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .map((entry) => (entry.startsWith(PORTAL_PREFIX) ? entry.slice(PORTAL_PREFIX.length) : entry))
    .filter((entry) => entry.length > 0);
  return [...new Set(names)];
}

/** The value to store. "No restriction" is a database NULL, never `[]`. */
export function portalAccessForWrite(value: unknown): string[] | typeof Prisma.DbNull {
  if (Array.isArray(value) && value.some((entry) => typeof entry !== "string")) {
    throw new BadRequestException("portalAccess must be an array of strings");
  }
  return normalizePortalAccess(value) ?? Prisma.DbNull;
}

/** What a membership can do: role grants plus individual grants, minus closed portals. */
export function effectivePermissions(
  roleAtoms: readonly string[],
  customPermissions: unknown,
  portalAccess: unknown,
): string[] {
  const custom = Array.isArray(customPermissions) ? (customPermissions as string[]) : [];
  const all = [...new Set([...roleAtoms, ...custom])];
  const portals = normalizePortalAccess(portalAccess);
  if (portals === null) return all;
  const open = new Set(portals);
  return all.filter((atom) => !atom.startsWith(PORTAL_PREFIX) || open.has(atom.slice(PORTAL_PREFIX.length)));
}
