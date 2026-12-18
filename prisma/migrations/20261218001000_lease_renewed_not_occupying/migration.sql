-- `renewed` is a terminal marker, not an occupancy: a renewed lease keeps its
-- history while the successor lease takes the unit. Only `active` blocks a unit.
DROP INDEX IF EXISTS "RemLease_one_active_per_unit";

CREATE UNIQUE INDEX "RemLease_one_active_per_unit"
  ON "RemLease" ("unitId")
  WHERE "status" = 'active';
