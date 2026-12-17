-- The state columns are plain text and were written in mixed case (TODO and todo,
-- MEDIUM and medium) by different code paths over time. The API now stores the
-- canonical lower-case form the frontend compares against, so the existing rows
-- are brought in line here. Only the value's case changes.

UPDATE "DepartmentTask" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "DepartmentTask" SET "priority" = LOWER("priority") WHERE "priority" IS NOT NULL AND "priority" <> LOWER("priority");
UPDATE "DepartmentTask" SET "type" = LOWER("type") WHERE "type" IS NOT NULL AND "type" <> LOWER("type");
UPDATE "Project" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "Project" SET "priority" = LOWER("priority") WHERE "priority" IS NOT NULL AND "priority" <> LOWER("priority");
UPDATE "Sprint" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "Lead" SET "priority" = LOWER("priority") WHERE "priority" IS NOT NULL AND "priority" <> LOWER("priority");
UPDATE "CrmTask" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "CrmTask" SET "priority" = LOWER("priority") WHERE "priority" IS NOT NULL AND "priority" <> LOWER("priority");
UPDATE "CrmContract" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "CrmQuotation" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "Attendance" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "PerformanceCycle" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "PerformanceCycle" SET "type" = LOWER("type") WHERE "type" IS NOT NULL AND "type" <> LOWER("type");
UPDATE "FmWorkOrder" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "FmWorkOrder" SET "priority" = LOWER("priority") WHERE "priority" IS NOT NULL AND "priority" <> LOWER("priority");
UPDATE "RemProperty" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "MktCampaign" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "Meeting" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "UserPresence" SET "status" = LOWER("status") WHERE "status" IS NOT NULL AND "status" <> LOWER("status");
UPDATE "ChatConversation" SET "type" = LOWER("type") WHERE "type" IS NOT NULL AND "type" <> LOWER("type");
