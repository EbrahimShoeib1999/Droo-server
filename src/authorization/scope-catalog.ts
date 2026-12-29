// Auto-generated from RBAC-MASTER-SPECIFICATION.json - do not edit by hand.
// Regenerate with scripts/generate-permissions.ts.

export type ScopeLevel = "OWN" | "TEAM" | "DEPARTMENT" | "BRANCH" | "COUNTRY" | "COMPANY";

export interface ScopeResource {
  resource: string;
  labelAr: string;
  labelEn: string;
  module: string;
  levels: readonly ScopeLevel[];
  defaults: Record<string, ScopeLevel>;
}

export const SCOPE_CATALOG: Record<string, ScopeResource> = {
  "people.employees": {
    resource: "people.employees",
    labelAr: "Employee directory",
    labelEn: "Employee directory",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "people.attendance": {
    resource: "people.attendance",
    labelAr: "Attendance",
    labelEn: "Attendance",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "people.leave": {
    resource: "people.leave",
    labelAr: "Leave requests and balances",
    labelEn: "Leave requests and balances",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "people.daily_reports": {
    resource: "people.daily_reports",
    labelAr: "Daily reports",
    labelEn: "Daily reports",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "people.deductions": {
    resource: "people.deductions",
    labelAr: "Lateness and deduction cases",
    labelEn: "Lateness and deduction cases",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "people.schedules": {
    resource: "people.schedules",
    labelAr: "Schedules and shifts",
    labelEn: "Schedules and shifts",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "people.performance": {
    resource: "people.performance",
    labelAr: "Performance appraisals",
    labelEn: "Performance appraisals",
    module: "hr_core",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "crm.leads": {
    resource: "crm.leads",
    labelAr: "Leads",
    labelEn: "Leads",
    module: "crm",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "crm.contacts": {
    resource: "crm.contacts",
    labelAr: "Customers",
    labelEn: "Customers",
    module: "crm",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "crm.deals": {
    resource: "crm.deals",
    labelAr: "Deals",
    labelEn: "Deals",
    module: "crm",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "crm.documents": {
    resource: "crm.documents",
    labelAr: "Quotations, contracts, client reports",
    labelEn: "Quotations, contracts, client reports",
    module: "crm",
    levels: ["OWN", "TEAM", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "crm.activity": {
    resource: "crm.activity",
    labelAr: "CRM tasks, activities, notes, files",
    labelEn: "CRM tasks, activities, notes, files",
    module: "crm",
    levels: ["OWN", "TEAM", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "OWN", "viewer": "COMPANY"},
  },
  "tasks.tasks": {
    resource: "tasks.tasks",
    labelAr: "Tasks and time logs",
    labelEn: "Tasks and time logs",
    module: "tasks",
    levels: ["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "projects.projects": {
    resource: "projects.projects",
    labelAr: "Projects",
    labelEn: "Projects",
    module: "projects",
    levels: ["OWN", "TEAM", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "facilities.work_orders": {
    resource: "facilities.work_orders",
    labelAr: "Work orders",
    labelEn: "Work orders",
    module: "facilities",
    levels: ["OWN", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "agency.work": {
    resource: "agency.work",
    labelAr: "Campaigns, content, deliverables, time",
    labelEn: "Campaigns, content, deliverables, time",
    module: "agency",
    levels: ["OWN", "TEAM", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "real_estate.sales": {
    resource: "real_estate.sales",
    labelAr: "Property sales",
    labelEn: "Property sales",
    module: "real_estate",
    levels: ["OWN", "TEAM", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "real_estate.properties": {
    resource: "real_estate.properties",
    labelAr: "Managed properties, units, leases",
    labelEn: "Managed properties, units, leases",
    module: "real_estate",
    levels: ["OWN", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "retail.store": {
    resource: "retail.store",
    labelAr: "Store sales and stock",
    labelEn: "Store sales and stock",
    module: "retail",
    levels: ["OWN", "BRANCH", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "whatsapp.conversations": {
    resource: "whatsapp.conversations",
    labelAr: "WhatsApp conversations",
    labelEn: "WhatsApp conversations",
    module: "whatsapp",
    levels: ["OWN", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
  "custom_modules.records": {
    resource: "custom_modules.records",
    labelAr: "Custom-module records",
    labelEn: "Custom-module records",
    module: "custom_modules",
    levels: ["OWN", "COMPANY"],
    defaults: {"super_admin": "COMPANY", "admin": "COMPANY", "manager": "COMPANY", "global_hr_manager": "COMPANY", "employee": "COMPANY", "viewer": "COMPANY"},
  },
};
