import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PERMISSION_ATOMS } from "../permissions/manifest.js";

/** A membership's portal list in one vocabulary: bare names ("crm"), never atoms
 *  ("portals.crm"). `null` means no restriction, and so do a missing list, a
 *  non-list and an empty list. */
export function normalizePortalAccess(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const names = value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .map((entry) => (entry.startsWith("portals.") ? entry.slice("portals.".length) : entry))
    .filter((entry) => entry.length > 0);
  return [...new Set(names)];
}

/** Every portal key, without the "portals." prefix. */
export const ALL_PORTALS: readonly string[] = [
  "tasks",
  "crm",
  "people",
  "billing",
  "chat",
  "projects",
  "facilities",
  "retail",
  "agency",
  "real_estate",
  "whatsapp",
  "custom_modules",
  "school",
];

/** All atoms belonging to a portal: its portal atom plus its data atoms.
 *  atomsOfPortal("people") also covers payroll.*, which lives inside the people app. */
export function atomsOfPortal(portal: string): readonly string[] {
  const direct = PERMISSION_ATOMS.filter(
    (atom) => atom === `portals.${portal}` || atom.startsWith(`${portal}.`),
  );
  if (portal === "people") {
    return [...direct, ...PERMISSION_ATOMS.filter((atom) => atom.startsWith("payroll."))];
  }
  return direct;
}

/** Sub-role limits per portal. Only an explicitly saved sub-role limits access;
 *  defaults derived from the system role are ignored. A sub-role not listed here
 *  (or a portal with no entry) never removes anything. */
export const SUB_ROLE_ATOMS: Record<string, Record<string, ReadonlySet<string>>> = {
  crm: {
    viewer: new Set(["portals.crm", "crm.view"]),
    editor: new Set([
      "portals.crm", "crm.view", "crm.manage_leads", "crm.manage_contacts",
      "crm.manage_tasks", "crm.manage_documents",
    ]),
    manager: new Set(atomsOfPortal("crm")),
  },
  people: {
    viewer: new Set(["portals.people", "people.view"]),
    editor: new Set(["portals.people", "people.view", "people.manage_employees"]),
    manager: new Set(atomsOfPortal("people")),
  },
  billing: {
    viewer: new Set(["portals.billing", "finance.invoices.view", "finance.bills.view", "finance.payments.view"]),
    manager: new Set(["portals.billing", ...atomsOfPortal("billing")]),
  },
  tasks: {
    viewer: new Set(["portals.tasks", "tasks.view"]),
    member: new Set(["portals.tasks", "tasks.view", "tasks.create", "tasks.edit"]),
    manager: new Set(atomsOfPortal("tasks")),
  },
  projects: {
    viewer: new Set(["portals.projects", "projects.view"]),
    member: new Set(["portals.projects", "projects.view", "projects.manage"]),
    manager: new Set(atomsOfPortal("projects")),
  },
  facilities: {
    viewer: new Set(["portals.facilities", "facilities.view"]),
    manager: new Set(atomsOfPortal("facilities")),
  },
  retail: {
    viewer: new Set(["portals.retail", "retail.view"]),
    cashier: new Set(["portals.retail", "retail.view", "retail.sell"]),
    manager: new Set(atomsOfPortal("retail")),
  },
  agency: {
    viewer: new Set(["portals.agency", "marketing.view"]),
    manager: new Set(["portals.agency", "marketing.view", "marketing.manage"]),
  },
  real_estate: {
    viewer: new Set(["portals.real_estate", "real_estate.view"]),
    agent: new Set(["portals.real_estate", "real_estate.view", "real_estate.create"]),
    manager: new Set(atomsOfPortal("real_estate")),
  },
  whatsapp: {
    viewer: new Set(["portals.whatsapp", "whatsapp.view"]),
    agent: new Set(["portals.whatsapp", "whatsapp.view", "whatsapp.send"]),
    manager: new Set(atomsOfPortal("whatsapp")),
  },
  custom_modules: {
    viewer: new Set(["portals.custom_modules", "custom_modules.view"]),
    editor: new Set(["portals.custom_modules", "custom_modules.view", "custom_modules.create", "custom_modules.update"]),
    manager: new Set(atomsOfPortal("custom_modules")),
  },
  chat: {
    member: new Set(["portals.chat"]),
  },
  school: {
    viewer: new Set(["portals.school", "school.view"]),
    manager: new Set(atomsOfPortal("school")),
  },
};
