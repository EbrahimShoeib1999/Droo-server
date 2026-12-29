-- Publish the overtime atoms and their role grants. Idempotent.
-- Atoms: 159, grants: 669

INSERT INTO "Permission" ("atom") VALUES
  ('people.view_overtime'),
  ('people.approve_overtime'),
  ('people.manage_overtime')
ON CONFLICT ("atom") DO NOTHING;

INSERT INTO "RolePermission" ("role", "atom") VALUES
  ('PLATFORM_ADMIN', 'people.view_overtime'),
  ('PLATFORM_ADMIN', 'people.approve_overtime'),
  ('PLATFORM_ADMIN', 'people.manage_overtime'),
  ('SUPER_ADMIN', 'people.view_overtime'),
  ('SUPER_ADMIN', 'people.approve_overtime'),
  ('SUPER_ADMIN', 'people.manage_overtime'),
  ('ADMIN', 'people.view_overtime'),
  ('ADMIN', 'people.approve_overtime'),
  ('ADMIN', 'people.manage_overtime'),
  ('MANAGER', 'people.view_overtime'),
  ('MANAGER', 'people.approve_overtime'),
  ('GLOBAL_HR_MANAGER', 'people.view_overtime'),
  ('GLOBAL_HR_MANAGER', 'people.approve_overtime'),
  ('GLOBAL_HR_MANAGER', 'people.manage_overtime')
ON CONFLICT ("role", "atom") DO NOTHING;

INSERT INTO "PermissionSyncState" ("id", "manifestChecksum", "atomCount", "grantCount", "syncedAt")
VALUES ('current', 'effec3ba312f2bb17bb092de2ff7dae9430c7d339bbf8be1d8035333461b2d56', 159, 669, now())
ON CONFLICT ("id") DO UPDATE
  SET "manifestChecksum" = EXCLUDED."manifestChecksum",
      "atomCount" = EXCLUDED."atomCount",
      "grantCount" = EXCLUDED."grantCount",
      "syncedAt" = now();
