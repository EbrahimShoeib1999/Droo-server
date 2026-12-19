/**
 * RBAC sync — the one place that rebuilds Permission/RolePermission from
 * src/permissions/manifest.ts, and the check that keeps a database honest
 * about what it holds.
 *
 * Why this exists: the boot check used to compare
 * PermissionSyncState.manifestChecksum with manifestChecksum(). That row is a
 * claim written by whoever ran the last sync, not a measurement of the tables.
 * The retail migration wrote a row saying 119 atoms / 510 grants while the
 * tables held 115 / 490, so a database built by `migrate deploy` alone ran with
 * four atoms missing and the drift check stayed silent (measured 2026-12-19 on
 * 746880e: Permission=115, RolePermission=490, retail atoms=0, sync row
 * 119/510 with the manifest's own checksum).
 *
 * So the check counts the rows, compares them with the manifest, and repairs a
 * drift inside a transaction that holds a Postgres advisory lock, so two
 * instances booting at the same moment cannot both write.
 */
import { PrismaClient, RoleSlug } from "@prisma/client";
import { PERMISSION_ATOMS, ROLE_GRANTS, ROLE_ORDER, manifestChecksum } from "./manifest.js";

/** Frontend role keys (snake_case) → Prisma RoleSlug enum values. */
export const ROLE_SLUG_BY_KEY: Record<(typeof ROLE_ORDER)[number], RoleSlug> = {
  platform_admin: "PLATFORM_ADMIN",
  super_admin: "SUPER_ADMIN",
  admin: "ADMIN",
  manager: "MANAGER",
  global_hr_manager: "GLOBAL_HR_MANAGER",
  employee: "EMPLOYEE",
  viewer: "VIEWER",
};

/**
 * Advisory-lock key for the RBAC rebuild. It only has to be a number nothing
 * else in this database takes; the lock is transaction-scoped, so it is
 * released on commit or rollback and cannot leak through the connection pool.
 */
const RBAC_SYNC_LOCK_KEY = 726_222_001;

export interface ManifestTotals {
  atomCount: number;
  grantCount: number;
  checksum: string;
}

/** What the manifest says the tables should hold. */
export function manifestTotals(): ManifestTotals {
  return {
    atomCount: PERMISSION_ATOMS.length,
    grantCount: ROLE_ORDER.reduce((sum, role) => sum + ROLE_GRANTS[role].length, 0),
    checksum: manifestChecksum(),
  };
}

/**
 * Validates the manifest against itself: every grant names a defined atom, no
 * role repeats one, and every atom reaches at least one role. Throws on a
 * broken manifest — a rebuild from a broken manifest would delete good rows.
 */
export function assertManifestFidelity(): void {
  const known = new Set(PERMISSION_ATOMS);
  const problems: string[] = [];
  for (const role of ROLE_ORDER) {
    const seen = new Set<string>();
    for (const atom of ROLE_GRANTS[role]) {
      if (!known.has(atom)) problems.push(`role ${role} grants unknown atom "${atom}"`);
      if (seen.has(atom)) problems.push(`role ${role} grants "${atom}" twice`);
      seen.add(atom);
    }
  }
  const granted = new Set(ROLE_ORDER.flatMap((role) => ROLE_GRANTS[role] as string[]));
  for (const atom of PERMISSION_ATOMS) {
    if (!granted.has(atom)) problems.push(`atom "${atom}" is granted to no role`);
  }
  if (problems.length > 0) {
    throw new Error(`manifest is inconsistent:\n  ${problems.join("\n  ")}`);
  }
}

export interface RbacStatus {
  /** Rows the database actually holds. */
  atoms: number;
  grants: number;
  /** Checksum recorded by the last sync, or null when no sync row exists. */
  checksum: string | null;
  /** What the manifest in this build says. */
  expectedAtoms: number;
  expectedGrants: number;
  expectedChecksum: string;
  inSync: boolean;
}

/** Counts the tables and compares them with the manifest. */
export async function rbacStatus(prisma: PrismaClient): Promise<RbacStatus> {
  const [atoms, grants, state] = await Promise.all([
    prisma.permission.count(),
    prisma.rolePermission.count(),
    prisma.permissionSyncState.findUnique({ where: { id: "current" }, select: { manifestChecksum: true } }),
  ]);
  const expected = manifestTotals();
  const checksum = state?.manifestChecksum ?? null;
  return {
    atoms,
    grants,
    checksum,
    expectedAtoms: expected.atomCount,
    expectedGrants: expected.grantCount,
    expectedChecksum: expected.checksum,
    inSync: atoms === expected.atomCount && grants === expected.grantCount && checksum === expected.checksum,
  };
}

export interface SyncResult extends ManifestTotals {
  /** True when the tables were already in sync and nothing was written. */
  skipped: boolean;
}

/**
 * Rebuilds Permission/RolePermission from the manifest in one transaction.
 *
 * `ifDrifted` re-reads the counts after the lock is taken: a second instance
 * that was waiting on the lock finds the work already done and writes nothing.
 */
export async function syncRbacNow(prisma: PrismaClient, options: { ifDrifted?: boolean } = {}): Promise<SyncResult> {
  assertManifestFidelity();
  const expected = manifestTotals();
  const grantRows = ROLE_ORDER.flatMap((role) =>
    ROLE_GRANTS[role].map((atom) => ({ role: ROLE_SLUG_BY_KEY[role], atom })),
  );

  return prisma.$transaction(
    async (tx) => {
      // Transaction-scoped lock: released on commit/rollback, so it cannot leak
      // through the connection pool the way a session-level lock can. The ::text
      // cast matters: pg_advisory_xact_lock returns void, and Prisma refuses to
      // deserialize a void column (measured 2026-12-19 against Postgres 16).
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${RBAC_SYNC_LOCK_KEY}::bigint)::text AS lock`;

      if (options.ifDrifted) {
        const [atoms, grants, state] = await Promise.all([
          tx.permission.count(),
          tx.rolePermission.count(),
          tx.permissionSyncState.findUnique({ where: { id: "current" }, select: { manifestChecksum: true } }),
        ]);
        if (atoms === expected.atomCount && grants === expected.grantCount && state?.manifestChecksum === expected.checksum) {
          return { ...expected, skipped: true };
        }
      }

      // Derived tables — rebuilt wholesale, no user data lives here.
      await tx.rolePermission.deleteMany({});
      await tx.permission.deleteMany({});
      await tx.permission.createMany({ data: PERMISSION_ATOMS.map((atom) => ({ atom })) });
      await tx.rolePermission.createMany({ data: grantRows });
      await tx.permissionSyncState.upsert({
        where: { id: "current" },
        update: {
          manifestChecksum: expected.checksum,
          atomCount: expected.atomCount,
          grantCount: expected.grantCount,
          syncedAt: new Date(),
        },
        create: {
          id: "current",
          manifestChecksum: expected.checksum,
          atomCount: expected.atomCount,
          grantCount: expected.grantCount,
          syncedAt: new Date(),
        },
      });

      return { ...expected, skipped: false };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

/**
 * Boot-time guarantee: the tables match the manifest, or they are repaired now.
 * Throws when the repair ran and the database still does not match, so the
 * process can refuse to serve a grant set the code does not describe.
 */
export async function ensureRbacSynced(prisma: PrismaClient): Promise<{ repaired: boolean; status: RbacStatus }> {
  const before = await rbacStatus(prisma);
  if (before.inSync) return { repaired: false, status: before };

  await syncRbacNow(prisma, { ifDrifted: true });

  const after = await rbacStatus(prisma);
  if (!after.inSync) {
    throw new Error(
      `RBAC sync did not converge: database ${after.atoms} atoms / ${after.grants} grants ` +
        `(checksum ${String(after.checksum).slice(0, 12)}), manifest ${after.expectedAtoms} / ${after.expectedGrants} ` +
        `(${after.expectedChecksum.slice(0, 12)})`,
    );
  }
  return { repaired: true, status: after };
}
