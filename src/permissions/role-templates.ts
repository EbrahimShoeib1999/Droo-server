// Auto-generated from RBAC-MASTER-SPECIFICATION.json - do not edit by hand.
// Regenerate with scripts/generate-permissions.ts.

export interface RoleTemplate {
  key: string;
  nameAr: string;
  nameEn: string;
  description: string;
  permissions: readonly string[];
  scopes: Record<string, string>;
}

export const ROLE_TEMPLATES: Record<string, RoleTemplate> = {
  "finance_controller": {
    key: "finance_controller",
    nameAr: "مدير مالي",
    nameEn: "Finance controller",
    description: "Runs the books end to end, including posting and closing",
    permissions: ["portals.billing", "company.view", "finance.invoices.view", "finance.invoices.manage", "finance.bills.view", "finance.bills.manage", "finance.payments.view", "finance.payments.manage", "finance.journals.view", "finance.journals.manage", "finance.journals.post", "finance.journals.reverse", "finance.accounts.view", "finance.accounts.manage", "finance.reports.view", "finance.reports.export", "finance.settings.view", "finance.settings.manage", "finance.tax.view", "finance.tax.manage", "finance.cost_centers.view", "finance.cost_centers.manage", "finance.bank.view", "finance.bank.manage", "finance.bank.reconcile", "finance.assets.view", "finance.assets.manage", "finance.depreciation.run", "finance.zakat.view", "finance.zakat.manage", "finance.fiscal_periods.view", "finance.fiscal_periods.manage", "finance.sequences.view", "finance.sequences.manage", "finance.credit-notes.view", "finance.credit-notes.manage", "finance.vouchers.view", "finance.vouchers.manage", "finance.products.view", "finance.products.manage", "finance.import", "finance.invoices.post", "finance.invoices.cancel", "finance.bills.post", "finance.bills.cancel", "finance.payments.post", "finance.payments.cancel", "finance.vouchers.post", "finance.credit-notes.post", "finance.credit-notes.cancel", "finance.fiscal_periods.close"],
    scopes: {},
  },
  "accountant": {
    key: "accountant",
    nameAr: "محاسب",
    nameEn: "Accountant",
    description: "Prepares documents and posts journals; cannot cancel or close. Mirrors the frontend \"accountant\" sub-role",
    permissions: ["portals.billing", "company.view", "finance.invoices.view", "finance.invoices.manage", "finance.bills.view", "finance.bills.manage", "finance.payments.view", "finance.payments.manage", "finance.journals.view", "finance.journals.manage", "finance.journals.post", "finance.accounts.view", "finance.accounts.manage", "finance.reports.view", "finance.reports.export", "finance.settings.view", "finance.tax.view", "finance.cost_centers.view", "finance.cost_centers.manage", "finance.bank.view", "finance.bank.reconcile", "finance.assets.view", "finance.depreciation.run", "finance.zakat.view", "finance.zakat.manage", "finance.fiscal_periods.view", "finance.sequences.view", "finance.credit-notes.view", "finance.credit-notes.manage", "finance.vouchers.view", "finance.vouchers.manage", "finance.products.view"],
    scopes: {},
  },
  "sales_manager": {
    key: "sales_manager",
    nameAr: "مدير مبيعات",
    nameEn: "Sales manager",
    description: "Owns the pipeline of the team",
    permissions: ["portals.tasks", "portals.crm", "portals.chat", "company.view", "pricing.view", "crm.view", "crm.manage_leads", "crm.manage_contacts", "crm.manage_deals", "crm.manage_tasks", "crm.manage_contracts", "crm.delete", "tasks.view", "tasks.create", "meetings.view", "meetings.manage", "crm.manage_client_reports", "crm.approve_documents"],
    scopes: {"crm.leads": "TEAM", "crm.contacts": "TEAM", "crm.deals": "TEAM", "crm.documents": "TEAM", "crm.activity": "TEAM", "tasks.tasks": "OWN"},
  },
  "sales_agent": {
    key: "sales_agent",
    nameAr: "مندوب مبيعات",
    nameEn: "Sales agent",
    description: "Works own leads, customers and deals",
    permissions: ["portals.crm", "portals.chat", "company.view", "pricing.view", "crm.view", "crm.manage_leads", "crm.manage_contacts", "crm.manage_deals", "crm.manage_tasks", "meetings.view"],
    scopes: {"crm.leads": "OWN", "crm.contacts": "OWN", "crm.deals": "OWN", "crm.documents": "OWN", "crm.activity": "OWN"},
  },
  "hr_officer": {
    key: "hr_officer",
    nameAr: "مسؤول موارد بشرية",
    nameEn: "HR officer",
    description: "Day-to-day HR without salaries, payroll or role changes",
    permissions: ["portals.people", "portals.chat", "company.view", "people.view", "people.manage_employees", "people.approve_leave", "people.view_schedules", "people.manage_schedules", "people.correct_attendance", "people.view_lateness", "people.evaluate_lateness", "people.manage_lateness_policies", "meetings.view", "people.review_reports", "people.manage_leave"],
    scopes: {"people.employees": "COMPANY", "people.attendance": "COMPANY", "people.leave": "COMPANY", "people.daily_reports": "COMPANY", "people.deductions": "COMPANY", "people.schedules": "COMPANY", "people.performance": "COMPANY"},
  },
  "branch_manager": {
    key: "branch_manager",
    nameAr: "مدير فرع",
    nameEn: "Branch manager",
    description: "Manages people and the store of selected branches",
    permissions: ["portals.tasks", "portals.people", "portals.chat", "portals.retail", "company.view", "people.view", "people.approve_leave", "people.view_schedules", "people.manage_schedules", "people.correct_attendance", "people.view_lateness", "tasks.view", "tasks.create", "tasks.edit", "meetings.view", "retail.view", "retail.manage", "retail.sell", "people.review_reports", "retail.refund"],
    scopes: {"people.employees": "BRANCH", "people.attendance": "BRANCH", "people.leave": "BRANCH", "people.daily_reports": "BRANCH", "people.deductions": "BRANCH", "people.schedules": "BRANCH", "people.performance": "BRANCH", "tasks.tasks": "BRANCH", "retail.store": "BRANCH"},
  },
  "department_manager": {
    key: "department_manager",
    nameAr: "مدير قسم",
    nameEn: "Department manager",
    description: "Manages one department",
    permissions: ["portals.tasks", "portals.people", "portals.chat", "company.view", "people.view", "people.approve_leave", "people.view_performance", "people.view_schedules", "people.view_lateness", "tasks.view", "tasks.create", "tasks.edit", "tasks.approve", "meetings.view", "meetings.manage", "people.review_reports"],
    scopes: {"people.employees": "DEPARTMENT", "people.attendance": "DEPARTMENT", "people.leave": "DEPARTMENT", "people.daily_reports": "DEPARTMENT", "people.deductions": "DEPARTMENT", "people.schedules": "DEPARTMENT", "people.performance": "DEPARTMENT", "tasks.tasks": "DEPARTMENT"},
  },
  "project_manager": {
    key: "project_manager",
    nameAr: "مدير مشاريع",
    nameEn: "Project manager",
    description: "Runs assigned projects and their tasks",
    permissions: ["portals.tasks", "portals.people", "portals.chat", "portals.projects", "company.view", "people.view", "tasks.view", "tasks.create", "tasks.edit", "tasks.approve", "meetings.view", "meetings.manage", "projects.view", "projects.manage"],
    scopes: {"people.employees": "OWN", "people.attendance": "OWN", "people.leave": "OWN", "people.daily_reports": "OWN", "people.deductions": "OWN", "people.schedules": "OWN", "people.performance": "OWN", "tasks.tasks": "TEAM", "projects.projects": "OWN"},
  },
  "facilities_manager": {
    key: "facilities_manager",
    nameAr: "مدير مرافق",
    nameEn: "Facilities manager",
    description: "Assets, vendors and work orders",
    permissions: ["portals.tasks", "portals.chat", "portals.facilities", "company.view", "tasks.view", "tasks.create", "facilities.view", "facilities.manage"],
    scopes: {"tasks.tasks": "OWN", "facilities.work_orders": "COMPANY"},
  },
  "retail_cashier": {
    key: "retail_cashier",
    nameAr: "كاشير",
    nameEn: "Retail cashier",
    description: "Sells on own shift; no stock edits, no refunds",
    permissions: ["portals.retail", "company.view", "retail.view", "retail.sell"],
    scopes: {"retail.store": "OWN"},
  },
  "real_estate_agent": {
    key: "real_estate_agent",
    nameAr: "وسيط عقاري",
    nameEn: "Real-estate agent",
    description: "Own leads, viewings and offers; no money actions",
    permissions: ["portals.chat", "portals.real_estate", "company.view", "real_estate.view", "real_estate.create"],
    scopes: {"real_estate.sales": "OWN", "real_estate.properties": "COMPANY"},
  },
  "auditor": {
    key: "auditor",
    nameAr: "مراجع (قراءة فقط)",
    nameEn: "Auditor (read only)",
    description: "Reads everything except payslips and bank accounts",
    permissions: ["portals.tasks", "portals.crm", "portals.people", "portals.billing", "portals.projects", "portals.facilities", "portals.retail", "portals.agency", "portals.real_estate", "portals.whatsapp", "portals.custom_modules", "company.view", "pricing.view", "people.view", "people.view_performance", "people.view_all_reports", "people.view_schedules", "people.view_all_attendance", "people.view_lateness", "crm.view", "tasks.view", "meetings.view", "projects.view", "facilities.view", "retail.view", "marketing.view", "real_estate.view", "whatsapp.view", "custom_modules.view", "finance.invoices.view", "finance.bills.view", "finance.payments.view", "finance.journals.view", "finance.accounts.view", "finance.reports.view", "finance.settings.view", "finance.tax.view", "finance.cost_centers.view", "finance.assets.view", "finance.zakat.view", "finance.fiscal_periods.view", "finance.sequences.view", "finance.credit-notes.view", "finance.vouchers.view", "finance.products.view", "company.view_audit"],
    scopes: {"people.employees": "COMPANY", "people.attendance": "COMPANY", "people.leave": "COMPANY", "people.daily_reports": "COMPANY", "people.deductions": "COMPANY", "people.schedules": "COMPANY", "people.performance": "COMPANY", "crm.leads": "COMPANY", "crm.contacts": "COMPANY", "crm.deals": "COMPANY", "crm.documents": "COMPANY", "crm.activity": "COMPANY", "tasks.tasks": "COMPANY", "projects.projects": "COMPANY", "facilities.work_orders": "COMPANY", "agency.work": "COMPANY", "real_estate.sales": "COMPANY", "real_estate.properties": "COMPANY", "retail.store": "COMPANY", "whatsapp.conversations": "COMPANY", "custom_modules.records": "COMPANY"},
  },
};
