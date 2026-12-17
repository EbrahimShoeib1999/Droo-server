-- one payroll period per range: two periods covering 1-31 December let the same
-- month be paid twice
DELETE FROM "PayrollPeriod" p
USING "PayrollPeriod" q
WHERE p."companyId" = q."companyId"
  AND p."startDate" = q."startDate"
  AND p."endDate" = q."endDate"
  AND p."createdAt" > q."createdAt"
  AND NOT EXISTS (SELECT 1 FROM "PayrollRun" r WHERE r."periodId" = p.id);

CREATE UNIQUE INDEX IF NOT EXISTS "PayrollPeriod_companyId_startDate_endDate_key"
  ON "PayrollPeriod"("companyId", "startDate", "endDate");

-- every company posts payroll through the same five journals
INSERT INTO "Journal" (id, "companyId", code, name, description, "isActive", "createdAt", "updatedAt")
SELECT concat('jrn-', substr(md5(c.id || j.code), 1, 20)), c.id, j.code, j.name, j.description, true, now(), now()
FROM "Company" c
CROSS JOIN (VALUES
  ('SAL', 'يومية المبيعات', 'فواتير البيع وإشعارات الدائن'),
  ('PUR', 'يومية المشتريات', 'فواتير المشتريات'),
  ('BNK', 'يومية البنك', 'الدفعات والسندات البنكية'),
  ('PAY', 'يومية الرواتب', 'مسيرات الرواتب'),
  ('GEN', 'يومية عامة', 'القيود والسندات الأخرى')
) AS j(code, name, description)
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Journal" x WHERE x."companyId" = c.id AND x.code = j.code);
