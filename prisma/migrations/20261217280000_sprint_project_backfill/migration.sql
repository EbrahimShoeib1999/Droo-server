-- Sprints used to be attached to a project only through their tasks, so a
-- sprint that a project's screen showed could carry no projectId at all. Give
-- each such sprint the project most of its tasks are planned in, so the screen
-- can filter on projectId alone without losing it.
UPDATE "Sprint" s
SET "projectId" = t."projectId"
FROM (
  SELECT "sprintId", "projectId", count(*) AS n
  FROM "DepartmentTask"
  WHERE "sprintId" IS NOT NULL AND "projectId" IS NOT NULL AND "deletedAt" IS NULL
  GROUP BY "sprintId", "projectId"
) t
WHERE t."sprintId" = s.id
  AND s."projectId" IS NULL
  AND t.n = (
    SELECT max(n) FROM (
      SELECT count(*) AS n
      FROM "DepartmentTask"
      WHERE "sprintId" = s.id AND "projectId" IS NOT NULL AND "deletedAt" IS NULL
      GROUP BY "projectId"
    ) m
  );
