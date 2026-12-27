-- RBAC Phase 1: keep individually-held parents' children after the split.
-- Someone who was individually given a broad permission keeps what it used
-- to open. Permissions tightened on purpose are not copied.
-- Idempotent: running twice changes nothing.

WITH split(parent, child) AS (VALUES
  ('company.manage', 'company.delete'),
  ('company.manage', 'company.manage_modules'),
  ('company.manage', 'branches.manage'),
  ('company.manage', 'users.manage_members'),
  ('company.manage', 'users.assign_permissions'),
  ('company.manage', 'roles.manage'),
  ('people.manage_employees', 'people.view_salary'),
  ('people.manage_employees', 'people.manage_salary'),
  ('people.manage_employees', 'people.delete_employees'),
  ('people.manage_employees', 'people.review_reports'),
  ('people.manage_employees', 'people.manage_leave'),
  ('people.manage_employees', 'people.manage_performance'),
  ('crm.manage_contacts', 'crm.manage_client_reports'),
  ('crm.manage_contracts', 'crm.approve_documents'),
  ('company.manage', 'finance.import'),
  ('finance.invoices.manage', 'finance.invoices.post'),
  ('finance.invoices.manage', 'finance.invoices.cancel'),
  ('finance.bills.manage', 'finance.bills.post'),
  ('finance.bills.manage', 'finance.bills.cancel'),
  ('finance.payments.manage', 'finance.payments.post'),
  ('finance.payments.manage', 'finance.payments.cancel'),
  ('finance.vouchers.manage', 'finance.vouchers.post'),
  ('finance.credit-notes.manage', 'finance.credit-notes.post'),
  ('finance.credit-notes.manage', 'finance.credit-notes.cancel'),
  ('finance.fiscal_periods.manage', 'finance.fiscal_periods.close'),
  ('real_estate.collect', 'real_estate.reverse_payments'),
  ('real_estate.approve', 'real_estate.pay_owners'),
  ('retail.sell', 'retail.refund'),
  ('retail.manage', 'retail.adjust_stock')
),
expanded AS (
  SELECT m."id", array_agg(DISTINCT x.atom) AS atoms
  FROM "CompanyMembership" m
  CROSS JOIN LATERAL (
    SELECT unnest(m."customPermissions") AS atom
    UNION
    SELECT s.child FROM split s WHERE s.parent = ANY (m."customPermissions")
  ) x
  WHERE cardinality(m."customPermissions") > 0
  GROUP BY m."id"
)
UPDATE "CompanyMembership" m SET "customPermissions" = e.atoms
FROM expanded e
WHERE m."id" = e."id" AND NOT (m."customPermissions" @> e.atoms);
