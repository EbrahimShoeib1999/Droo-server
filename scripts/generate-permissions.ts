import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { PERMISSION_CATALOG } from "../src/permissions/permission-catalog.js";
import { ROLE_TEMPLATES } from "../src/permissions/role-templates.js";
import { SCOPE_CATALOG } from "../src/authorization/scope-catalog.js";
import { manifestChecksum, PERMISSION_ATOMS, ROLE_GRANTS, ROLE_ORDER } from "../src/permissions/manifest.js";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "..", "permissions.generated.json");

const atomCount = PERMISSION_ATOMS.length;
const grantCount = ROLE_ORDER.reduce((sum, role) => sum + ROLE_GRANTS[role].length, 0);

export interface GeneratedPermissions {
  manifestChecksum: string;
  counts: { atoms: number; grants: number };
  permissions: Array<{
    key: string;
    labelAr: string;
    labelEn: string;
    description: string;
    group: string;
    moduleKey: string;
    submodule: string;
    category: string;
    risk: string;
    requires: readonly string[];
    assignable: boolean;
    splitFrom: readonly string[];
  }>;
  roles: { system: Record<string, readonly string[]> };
  templates: typeof ROLE_TEMPLATES;
  scopes: typeof SCOPE_CATALOG;
}

export function buildGenerated(): GeneratedPermissions {
  return {
    manifestChecksum: manifestChecksum(),
    counts: { atoms: atomCount, grants: grantCount },
    permissions: Object.entries(PERMISSION_CATALOG).map(([key, entry]) => ({
      key,
      labelAr: entry.labelAr,
      labelEn: entry.labelEn,
      description: entry.description,
      group: entry.group,
      moduleKey: entry.moduleKey,
      submodule: entry.submodule,
      category: entry.category,
      risk: entry.risk,
      requires: entry.requires,
      assignable: entry.assignable,
      splitFrom: entry.splitFrom,
    })),
    roles: {
      system: Object.fromEntries(ROLE_ORDER.map((role) => [role, [...ROLE_GRANTS[role]]])),
    },
    templates: ROLE_TEMPLATES,
    scopes: SCOPE_CATALOG,
  };
}

writeFileSync(out, JSON.stringify(buildGenerated(), null, 2) + "\n");
console.log(`permissions.generated.json: ${atomCount} atoms, ${grantCount} grants, checksum ${manifestChecksum().slice(0, 12)}`);
