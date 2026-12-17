-- Every company's chart carries the template's accounts. A tenant seeded
-- before an account existed cannot post that path at all (a 48-account chart
-- with no 5201/1290 cannot run depreciation). Existing codes are never
-- duplicated or renamed: only the missing ones are inserted, with their
-- Arabic name and under their parent.
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1000'), 1, 20)), c.id, '1000', 'الأصول المتداولة', 'ASSET', 'current', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1100'), 1, 20)), c.id, '1100', 'النقد وما في حكمه', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1110'), 1, 20)), c.id, '1110', 'صندوق النقدية', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1110' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1120'), 1, 20)), c.id, '1120', 'الحسابات البنكية', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1120' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1200'), 1, 20)), c.id, '1200', 'الحسابات المدينة', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1200' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1210'), 1, 20)), c.id, '1210', 'ذمم تجارية', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1200' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, true, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1210' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1220'), 1, 20)), c.id, '1220', 'ذمم أخرى', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1200' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1220' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1300'), 1, 20)), c.id, '1300', 'المخزون', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1300' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1310'), 1, 20)), c.id, '1310', 'مواد خام', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1300' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1310' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1320'), 1, 20)), c.id, '1320', 'منتجات تامة', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1300' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1320' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1400'), 1, 20)), c.id, '1400', 'مصروفات مدفوعة مقدماً', 'ASSET', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1400' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1500'), 1, 20)), c.id, '1500', 'الأصول غير المتداولة', 'ASSET', 'non_current', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1500' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1510'), 1, 20)), c.id, '1510', 'الممتلكات والمصانع والمعدات', 'ASSET', 'non_current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1500' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1510' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1290'), 1, 20)), c.id, '1290', 'مجمع إهلاك الأصول الثابتة', 'ASSET', 'non_current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1500' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1290' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '1530'), 1, 20)), c.id, '1530', 'أصول غير ملموسة', 'ASSET', 'non_current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '1500' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '1530' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2000'), 1, 20)), c.id, '2000', 'الالتزامات المتداولة', 'LIABILITY', 'current', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2100'), 1, 20)), c.id, '2100', 'الحسابات الدائنة', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2110'), 1, 20)), c.id, '2110', 'ذمم تجارية دائنة', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, true, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2110' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2120'), 1, 20)), c.id, '2120', 'ذمم أخرى دائنة', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2120' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2200'), 1, 20)), c.id, '2200', 'مصروفات مستحقة', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2200' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2300'), 1, 20)), c.id, '2300', 'ضريبة القيمة المضافة مستحقة', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2300' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2400'), 1, 20)), c.id, '2400', 'الزكاة مستحقة', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2400' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '2500'), 1, 20)), c.id, '2500', 'قروض قصيرة الأجل', 'LIABILITY', 'current', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '2000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '2500' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '3000'), 1, 20)), c.id, '3000', 'حقوق الملكية', 'EQUITY', 'equity', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '3000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '3100'), 1, 20)), c.id, '3100', 'رأس المال', 'EQUITY', 'equity', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '3000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '3100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '3200'), 1, 20)), c.id, '3200', 'الأرباح المحتجزة', 'EQUITY', 'equity', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '3000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '3200' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '3300'), 1, 20)), c.id, '3300', 'أرباح السنة الحالية', 'EQUITY', 'equity', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '3000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '3300' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '4000'), 1, 20)), c.id, '4000', 'الإيرادات', 'INCOME', 'operating', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '4000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '4100'), 1, 20)), c.id, '4100', 'إيرادات المبيعات', 'INCOME', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '4000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '4100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '4110'), 1, 20)), c.id, '4110', 'مبيعات منتجات', 'INCOME', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '4100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '4110' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '4120'), 1, 20)), c.id, '4120', 'إيرادات خدمات', 'INCOME', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '4100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '4120' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '4103'), 1, 20)), c.id, '4103', 'مرتجع مبيعات', 'INCOME', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '4100' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '4103' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '4200'), 1, 20)), c.id, '4200', 'إيرادات أخرى', 'INCOME', 'non_operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '4000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '4200' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '5000'), 1, 20)), c.id, '5000', 'تكلفة البضاعة المباعة', 'EXPENSE', 'cogs', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '5000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '5100'), 1, 20)), c.id, '5100', 'مواد مباشرة', 'EXPENSE', 'cogs', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '5000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '5100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '5200'), 1, 20)), c.id, '5200', 'عمالة مباشرة', 'EXPENSE', 'cogs', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '5000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '5200' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '5201'), 1, 20)), c.id, '5201', 'مصروف الإهلاك', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '5201' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '5300'), 1, 20)), c.id, '5300', 'تكاليف تصنيع غير مباشرة', 'EXPENSE', 'cogs', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '5000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '5300' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6000'), 1, 20)), c.id, '6000', 'مصروفات تشغيلية', 'EXPENSE', 'operating', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6100'), 1, 20)), c.id, '6100', 'الرواتب والأجور', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6200'), 1, 20)), c.id, '6200', 'إيجارات', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6200' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6300'), 1, 20)), c.id, '6300', 'مرافق', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6300' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6400'), 1, 20)), c.id, '6400', 'مصروف إهلاك', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6400' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6500'), 1, 20)), c.id, '6500', 'مصروفات تسويق', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6500' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6600'), 1, 20)), c.id, '6600', 'أتعاب مهنية', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6600' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '6700'), 1, 20)), c.id, '6700', 'مصروفات سفر', 'EXPENSE', 'operating', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '6000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '6700' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '7000'), 1, 20)), c.id, '7000', 'تكاليف تمويل', 'EXPENSE', 'finance', NULL, '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '7000' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '7100'), 1, 20)), c.id, '7100', 'مصروف فوائد', 'EXPENSE', 'finance', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '7000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '7100' AND a."deletedAt" IS NULL);
INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt")
SELECT concat('acc-', substr(md5(c.id || '7200'), 1, 20)), c.id, '7200', 'رسوم بنكية', 'EXPENSE', 'finance', (SELECT p.id FROM "Account" p WHERE p."companyId" = c.id AND p.code = '7000' AND p."deletedAt" IS NULL LIMIT 1), '', true, true, coalesce(c."defaultCurrency", 'EGP'), 0, false, true, now(), now()
FROM "Company" c
WHERE c."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."companyId" = c.id AND a.code = '7200' AND a."deletedAt" IS NULL);
