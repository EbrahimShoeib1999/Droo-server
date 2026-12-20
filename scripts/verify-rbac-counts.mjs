#!/usr/bin/env node
/**
 * Post-migrate guard: a database built by `prisma migrate deploy` ALONE (no
 * seed) must already hold exactly the atoms and grants the manifest declares.
 *
 * Why: Permission and RolePermission are the tables the permissions guard reads
 * at request time. A migration that declares atoms in the manifest but writes no
 * rows leaves the database with a smaller grant set, and nothing notices —
 * PermissionSyncState records what the last sync intended, not what the tables
 * hold. That is how retail.* went missing on every migrated-only environment
 * (measured 2026-12-19 on 746880e: 115 atoms / 490 grants, sync row 119/510).
 *
 * Run it in CI right after `prisma migrate deploy`, before the app boots:
 *
 *   DATABASE_URL=... node scripts/verify-rbac-counts.mjs
 *
 * Needs a build (it reads the compiled manifest from dist/). Exits non-zero and
 * names the missing atoms and the grant gap when the database disagrees.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(here, "../dist/src/permissions/manifest.js");
const envPath = resolve(here, "../dist/src/config/env.js");

if (!existsSync(manifestPath) || !existsSync(envPath)) {
  console.error("[rbac-check] dist/ is missing — run `npm run build` first.");
  process.exit(1);
}

const { PERMISSION_ATOMS, ROLE_GRANTS, ROLE_ORDER, manifestChecksum } = await import(manifestPath);
const { loadEnv } = await import(envPath);
const { PrismaClient } = await import("@prisma/client");

const env = loadEnv();
if (!env.DATABASE_URL) {
  console.error("[rbac-check] DATABASE_URL is not set.");
  process.exit(1);
}

const expectedAtoms = PERMISSION_ATOMS.length;
const expectedGrants = ROLE_ORDER.reduce((sum, role) => sum + ROLE_GRANTS[role].length, 0);
const expectedChecksum = manifestChecksum();

const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
let failed = false;

try {
  const [atomRows, grantCount, state] = await Promise.all([
    prisma.permission.findMany({ select: { atom: true } }),
    prisma.rolePermission.count(),
    prisma.permissionSyncState.findUnique({ where: { id: "current" }, select: { manifestChecksum: true, atomCount: true, grantCount: true } }),
  ]);

  const held = new Set(atomRows.map((row) => row.atom));
  const missing = PERMISSION_ATOMS.filter((atom) => !held.has(atom));
  const extra = [...held].filter((atom) => !PERMISSION_ATOMS.includes(atom));

  const line = (label, actual, expected) =>
    `${actual === expected ? "ok  " : "FAIL"} ${label}: ${actual} (expected ${expected})`;

  console.log(line("atoms", atomRows.length, expectedAtoms));
  console.log(line("grants", grantCount, expectedGrants));
  console.log(
    `${state?.manifestChecksum === expectedChecksum ? "ok  " : "FAIL"} sync checksum: ` +
      `${String(state?.manifestChecksum ?? "none").slice(0, 12)} (expected ${expectedChecksum.slice(0, 12)})`,
  );

  if (missing.length > 0) {
    failed = true;
    console.error(`[rbac-check] missing atoms (${missing.length}): ${missing.slice(0, 20).join(", ")}`);
  }
  if (extra.length > 0) {
    failed = true;
    console.error(`[rbac-check] atoms in the database that the manifest does not declare (${extra.length}): ${extra.slice(0, 20).join(", ")}`);
  }
  if (atomRows.length !== expectedAtoms || grantCount !== expectedGrants || state?.manifestChecksum !== expectedChecksum) {
    failed = true;
  }
  if (failed) {
    console.error(
      "[rbac-check] the database does not match the manifest. A migrated-only environment runs with a " +
        "smaller grant set than the code describes: add the missing rows in a migration, do not rely on the seed.",
    );
  } else {
    console.log("[rbac-check] database matches the manifest.");
  }
} catch (error) {
  console.error(`[rbac-check] could not read the database: ${error instanceof Error ? error.message : String(error)}`);
  failed = true;
} finally {
  await prisma.$disconnect();
}

process.exit(failed ? 1 : 0);
