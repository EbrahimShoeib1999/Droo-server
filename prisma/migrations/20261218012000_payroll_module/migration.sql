-- Payroll becomes a module in the catalog: it is a paid capability, and until
-- now it had no key at all, so no plan could include it and the platform console
-- could not switch it off.
--
-- Adding it without granting it would remove payroll from every tenant at once,
-- so the same migration grants it wherever hr_core is already enabled: the
-- people who had payroll keep it, and pricing can separate the two later.
INSERT INTO "ModuleCatalog" ("id", "key", "name", "nameAr", "description", "category", "isActive", "createdAt", "updatedAt")
VALUES ('mc-payroll', 'payroll', 'Payroll', 'الرواتب', 'مسيرات الرواتب والقسائم والترحيل', 'CORE', true, now(), now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "PlanEntitlement" ("id", "planId", "moduleKey", "isIncluded", "createdAt", "updatedAt")
SELECT 'pe-payroll-' || p."id", p."id", 'payroll', true, now(), now()
FROM "SubscriptionPlan" p
ON CONFLICT DO NOTHING;

INSERT INTO "CompanyModule" ("id", "companyId", "moduleKey", "isEnabled", "updatedAt")
SELECT 'cm-payroll-' || cm."companyId", cm."companyId", 'payroll', true, now()
FROM "CompanyModule" cm
WHERE cm."moduleKey" = 'hr_core'
ON CONFLICT ("companyId", "moduleKey") DO NOTHING;
