-- The school atoms were vocabulary with no module behind them: no src/school,
-- no catalog entry, no route. They stay in history, not in the catalogue the
-- roles screen reads, because a switch that changes nothing teaches people the
-- permissions screen lies.
DELETE FROM "RolePermission" WHERE "atom" LIKE 'school.%';
DELETE FROM "Permission" WHERE "atom" LIKE 'school.%';
