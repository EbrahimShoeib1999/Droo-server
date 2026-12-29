import { PERMISSION_ATOMS, ROLE_GRANTS } from "../permissions/manifest.js";
import { ALL_PORTALS, atomsOfPortal, SUB_ROLE_ATOMS, normalizePortalAccess } from "./portal-atoms.js";

const knownAtoms = new Set<string>(PERMISSION_ATOMS);
function isKnownAtom(atom: string): boolean {
  return knownAtoms.has(atom);
}

function roleKey(slug: string): string | undefined {
  const key = slug.toLowerCase();
  return key in ROLE_GRANTS ? key : undefined;
}

/** Raw membership data the resolver needs. The guard and services supply it. */
export interface MembershipLike {
  role: string;
  customRole: { permissions: ReadonlyArray<{ atom: string }> } | null;
  customPermissions: readonly string[];
  customPermissionDenials?: readonly string[];
  portalAccess: unknown;
  portalSubRoles: unknown;
}

function explicitSubRoles(portalSubRoles: unknown): Array<[string, string]> {
  const record =
    portalSubRoles && typeof portalSubRoles === "object" && !Array.isArray(portalSubRoles)
      ? (portalSubRoles as Record<string, unknown>)
      : {};
  const out: Array<[string, string]> = [];
  for (const [portal, subRole] of Object.entries(record)) {
    if (typeof subRole === "string" && subRole.length > 0) out.push([portal, subRole]);
  }
  return out;
}

/**
 * Effective permissions for one membership. System grants come from ROLE_GRANTS in
 * code, never from the RolePermission table (F-16: an old instance rewriting the
 * grant tables can no longer change what new code allows).
 *
 * Order: base grants, then explicit sub-role limits (system roles and non-admins
 * only), then individual grants, then portal-list limits, and finally explicit
 * denials. Denials apply to every role, including SUPER_ADMIN.
 */
export function effectivePermissions(m: MembershipLike): Set<string> {
  const isAdmin = m.role === "SUPER_ADMIN" || m.role === "PLATFORM_ADMIN";
  const base = m.customRole
    ? [...m.customRole.permissions].map((p) => p.atom)
    : (ROLE_GRANTS[roleKey(m.role) as keyof typeof ROLE_GRANTS] ?? []);
  const out = new Set(base.filter(isKnownAtom));

  if (!m.customRole && !isAdmin) {
    for (const [portal, subRole] of explicitSubRoles(m.portalSubRoles)) {
      const allowed = SUB_ROLE_ATOMS[portal]?.[subRole];
      if (allowed) {
        for (const atom of atomsOfPortal(portal)) {
          if (!allowed.has(atom)) out.delete(atom);
        }
      }
    }
  }

  for (const atom of m.customPermissions) {
    if (isKnownAtom(atom)) out.add(atom);
  }

  const portals = normalizePortalAccess(m.portalAccess);
  if (portals && !isAdmin) {
    for (const portal of ALL_PORTALS) {
      if (!portals.includes(portal)) {
        for (const atom of atomsOfPortal(portal)) out.delete(atom);
      }
    }
  }

  for (const atom of m.customPermissionDenials ?? []) {
    if (isKnownAtom(atom)) out.delete(atom);
  }

  return out;
}

/** Legacy rule: role-grant atoms from the table plus individual grants, minus
 *  closed portals. Used only in shadow mode to compare against the resolver. */
export function legacyPermissions(
  roleAtoms: readonly string[],
  customPermissions: readonly string[],
  portalAccess: unknown,
): string[] {
  const all = [...new Set([...roleAtoms, ...customPermissions.filter(isKnownAtom)])];
  const portals = normalizePortalAccess(portalAccess);
  if (portals === null) return all;
  const open = new Set(portals);
  return all.filter((atom) => !atom.startsWith("portals.") || open.has(atom.slice("portals.".length)));
}
