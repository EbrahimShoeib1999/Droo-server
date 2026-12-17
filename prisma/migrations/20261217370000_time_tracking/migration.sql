-- time tracking: a timer needs a start and an end, and totals need the project
ALTER TABLE "TaskTimeLog"
  ADD COLUMN IF NOT EXISTS "projectId" TEXT,
  ADD COLUMN IF NOT EXISTS "employeeId" TEXT,
  ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "endedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "isRunning" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'manual';

-- existing rows belong to their task's project
UPDATE "TaskTimeLog" t
SET "projectId" = d."projectId"
FROM "DepartmentTask" d
WHERE d.id = t."taskId" AND t."projectId" IS NULL;

-- the employee behind the user, when the company has one
UPDATE "TaskTimeLog" t
SET "employeeId" = e.id
FROM "Employee" e
WHERE e."userId" = t."userId" AND e."companyId" = t."companyId" AND t."employeeId" IS NULL;

CREATE INDEX IF NOT EXISTS "TaskTimeLog_companyId_projectId_idx" ON "TaskTimeLog"("companyId", "projectId");
CREATE INDEX IF NOT EXISTS "TaskTimeLog_companyId_userId_isRunning_idx" ON "TaskTimeLog"("companyId", "userId", "isRunning");
