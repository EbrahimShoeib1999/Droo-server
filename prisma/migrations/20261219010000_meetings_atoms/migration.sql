-- Meeting access gets its own atoms.
--
-- The meetings controller had no @RequirePermission at all: any authenticated member could read and
-- write every meeting of the company, and the only check was "organizer or admin" inside the service
-- for update/delete. The obvious atoms (people.view_schedules / people.manage_schedules) are granted to
-- ADMIN, MANAGER and GLOBAL_HR_MANAGER only, so using them would have taken the meetings screen away
-- from EMPLOYEE and VIEWER, who legitimately see their own meetings today. The atoms are therefore new
-- and granted to every tenant role, so nobody loses access and the rule is explicit from now on.
--
-- Also repairs one grant the manifest already declares but the RBAC migration missed:
-- GLOBAL_HR_MANAGER -> tasks.view (measured: HR answered 403 on GET /tasks while the manifest grants it).

INSERT INTO "Permission" ("atom") VALUES
  ('meetings.view'),
  ('meetings.manage')
ON CONFLICT ("atom") DO NOTHING;

INSERT INTO "RolePermission" ("role", "atom") VALUES
  ('PLATFORM_ADMIN', 'meetings.view'),
  ('PLATFORM_ADMIN', 'meetings.manage'),
  ('SUPER_ADMIN', 'meetings.view'),
  ('SUPER_ADMIN', 'meetings.manage'),
  ('ADMIN', 'meetings.view'),
  ('ADMIN', 'meetings.manage'),
  ('MANAGER', 'meetings.view'),
  ('MANAGER', 'meetings.manage'),
  ('GLOBAL_HR_MANAGER', 'meetings.view'),
  ('GLOBAL_HR_MANAGER', 'meetings.manage'),
  ('EMPLOYEE', 'meetings.view'),
  ('EMPLOYEE', 'meetings.manage'),
  ('VIEWER', 'meetings.view'),
  ('VIEWER', 'meetings.manage'),
  ('GLOBAL_HR_MANAGER', 'tasks.view')
ON CONFLICT ("role", "atom") DO NOTHING;

-- The counts below are the merged manifest's own (the retail module added four
-- atoms and their grants after this patch was written), not a hand-kept number:
-- `[seed] manifest: 119 atoms, 510 grants, checksum fdb82ae6c2c2…`.
INSERT INTO "PermissionSyncState" ("id", "manifestChecksum", "atomCount", "grantCount", "syncedAt")
VALUES ('current', 'fdb82ae6c2c266ab3a2c214d2566257835843fd605c51db0f2894a8bf2356365', 119, 510, now())
ON CONFLICT ("id") DO UPDATE
  SET "manifestChecksum" = EXCLUDED."manifestChecksum",
      "atomCount" = EXCLUDED."atomCount",
      "grantCount" = EXCLUDED."grantCount",
      "syncedAt" = now();
