-- EmployeeLeaveBalance stores days in minor units (21 days = 2100): the balance
-- API multiplies what it receives by 100 before writing, and every reader
-- (assertSufficient, applyDelta, the balances screen) works in minor units. The
-- demo seed wrote whole days (21, used 0..5), so a 3-day request was compared
-- against 21 hundredths of a day and refused with "remaining 0.21 days".
-- Rows that are already on the minor scale (>= 1000) are left alone.
UPDATE "EmployeeLeaveBalance"
SET "allocated" = "allocated" * 100,
    "used"      = "used" * 100,
    "pending"   = "pending" * 100,
    "updatedAt" = now()
WHERE "allocated" < 1000
  AND "used" < 1000
  AND "pending" < 1000;
