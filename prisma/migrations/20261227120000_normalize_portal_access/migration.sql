-- portalAccess: one vocabulary ("crm", not "portals.crm"), and "no list" is NULL, never [].
UPDATE "CompanyMembership" SET "portalAccess" = NULL
WHERE "portalAccess" IS NOT NULL
  AND (jsonb_typeof("portalAccess") <> 'array' OR "portalAccess" = '[]'::jsonb);

UPDATE "CompanyMembership" m SET "portalAccess" = n.list
FROM (
  SELECT c."id", jsonb_agg(DISTINCT regexp_replace(v.value, '^portals\.', '')) AS list
  FROM "CompanyMembership" c, jsonb_array_elements_text(c."portalAccess") v
  WHERE jsonb_typeof(c."portalAccess") = 'array'
  GROUP BY c."id"
) n
WHERE m."id" = n."id" AND m."portalAccess" IS DISTINCT FROM n.list;
