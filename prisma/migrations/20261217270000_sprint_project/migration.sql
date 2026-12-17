-- A sprint can belong to a project: a project board without its sprints is not
-- useful, and deriving them from tasks alone missed empty ones.
ALTER TABLE "Sprint" ADD COLUMN "projectId" TEXT;
CREATE INDEX "Sprint_companyId_projectId_idx" ON "Sprint"("companyId", "projectId");
