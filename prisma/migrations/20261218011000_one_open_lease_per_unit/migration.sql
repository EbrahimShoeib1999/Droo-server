-- One unit cannot carry two leases that are both still alive. Activation already
-- refused the second one, but two drafts could be created at once and both
-- activated on different days, which is a real double-let.
--
-- The index is the guarantee, not the controller: any future code path that
-- inserts a lease hits it.
CREATE UNIQUE INDEX IF NOT EXISTS "RemLease_one_open_per_unit"
  ON "RemLease" ("companyId", "unitId")
  WHERE status NOT IN ('terminated', 'expired', 'cancelled', 'rejected');
