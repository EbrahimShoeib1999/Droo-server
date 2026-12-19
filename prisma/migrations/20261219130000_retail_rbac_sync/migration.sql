-- Retail RBAC: the atoms and grants the manifest declares but no migration created.
--
-- Measured on 746880e, database built by `prisma migrate deploy` alone (no seed):
--   Permission = 115, RolePermission = 490, atoms LIKE 'retail%' = 0
-- while PermissionSyncState said 119 / 510 with the manifest's own checksum
-- (fdb82ae6…). The retail migration (20261218165559_retail_module) is DDL only —
-- zero INSERTs — so every environment built from migrations ran with four atoms
-- and twenty grants missing: no role could hold retail.*, the roles screen had
-- nothing to show, and enabling the module left every retail route 403.
--
-- This migration writes exactly what src/permissions/manifest.ts declares:
--   atoms:  portals.retail, retail.view, retail.manage, retail.sell
--   grants: 20 (PLATFORM_ADMIN, SUPER_ADMIN, ADMIN, MANAGER, EMPLOYEE, VIEWER)
-- A new migration rather than an edit to the old one: `migrate deploy` never
-- re-runs a migration that already applied, so an edited file would fix fresh
-- databases only and leave every existing one broken.
--
-- The sync row below is still a claim, not a measurement. The check that makes
-- it true is in src/main.ts: it counts Permission/RolePermission at boot and
-- repairs a drift under an advisory lock (src/permissions/rbac-sync.ts).

INSERT INTO "Permission" ("atom") VALUES
  ('portals.retail'),
  ('retail.view'),
  ('retail.manage'),
  ('retail.sell')
ON CONFLICT ("atom") DO NOTHING;

INSERT INTO "RolePermission" ("role", "atom") VALUES
  ('PLATFORM_ADMIN', 'portals.retail'),
  ('PLATFORM_ADMIN', 'retail.view'),
  ('PLATFORM_ADMIN', 'retail.manage'),
  ('PLATFORM_ADMIN', 'retail.sell'),
  ('SUPER_ADMIN', 'portals.retail'),
  ('SUPER_ADMIN', 'retail.view'),
  ('SUPER_ADMIN', 'retail.manage'),
  ('SUPER_ADMIN', 'retail.sell'),
  ('ADMIN', 'portals.retail'),
  ('ADMIN', 'retail.view'),
  ('ADMIN', 'retail.manage'),
  ('ADMIN', 'retail.sell'),
  ('MANAGER', 'portals.retail'),
  ('MANAGER', 'retail.view'),
  ('MANAGER', 'retail.manage'),
  ('MANAGER', 'retail.sell'),
  ('EMPLOYEE', 'portals.retail'),
  ('EMPLOYEE', 'retail.view'),
  ('EMPLOYEE', 'retail.sell'),
  ('VIEWER', 'retail.view')
ON CONFLICT ("role", "atom") DO NOTHING;

INSERT INTO "PermissionSyncState" ("id", "manifestChecksum", "atomCount", "grantCount", "syncedAt")
VALUES ('current', 'fdb82ae6c2c266ab3a2c214d2566257835843fd605c51db0f2894a8bf2356365', 119, 510, now())
ON CONFLICT ("id") DO UPDATE
  SET "manifestChecksum" = EXCLUDED."manifestChecksum",
      "atomCount" = EXCLUDED."atomCount",
      "grantCount" = EXCLUDED."grantCount",
      "syncedAt" = now();
