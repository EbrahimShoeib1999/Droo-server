-- one inbox: the CRM notification rows move into AppNotification, then the old
-- table goes away so no screen can read a second, poorer copy
INSERT INTO "AppNotification" (id, "companyId", "userId", title, message, type, "isRead", "readAt", "titleKey", "bodyKey", params, "createdAt")
SELECT
  n.id,
  n."companyId",
  n."userId",
  n.title,
  n.body,
  lower(n.type::text),
  n."read",
  CASE WHEN n."read" THEN now() ELSE NULL END,
  'notifications.' || lower(n.type::text) || '.title',
  'notifications.' || lower(n.type::text) || '.body',
  jsonb_strip_nulls(jsonb_build_object('entityType', n."entityType", 'entityId', n."entityId")),
  n."createdAt"
FROM "CrmNotification" n
WHERE NOT EXISTS (SELECT 1 FROM "AppNotification" a WHERE a.id = n.id);

DROP TABLE IF EXISTS "CrmNotification";
DROP TYPE IF EXISTS "CrmNotificationType";
