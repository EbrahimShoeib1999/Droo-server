import {
  PERMISSION_ATOMS,
  ROLE_GRANTS,
  ROLE_ORDER,
  manifestChecksum,
} from "./manifest.js";
import { PERMISSION_CATALOG } from "./permission-catalog.js";
import { ROLE_TEMPLATES } from "./role-templates.js";
import { SCOPE_CATALOG, ScopeLevel } from "../authorization/scope-catalog.js";

const atomSet = new Set(PERMISSION_ATOMS);
const supportedLevels = new Set(["OWN", "TEAM", "DEPARTMENT", "BRANCH", "COMPANY"] as ScopeLevel[]);

describe("RBAC catalog", () => {
  it("catalog keys match the manifest atoms exactly", () => {
    const catalogKeys = new Set(Object.keys(PERMISSION_CATALOG));
    expect([...catalogKeys].sort()).toEqual([...PERMISSION_ATOMS].sort());
    expect([...atomSet].sort()).toEqual([...catalogKeys].sort());
  });

  it("every catalog entry has known atoms and well-formed metadata", () => {
    for (const [key, entry] of Object.entries(PERMISSION_CATALOG)) {
      expect(entry.key).toBe(key);
      expect(typeof entry.labelAr).toBe("string");
      expect(typeof entry.labelEn).toBe("string");
      expect(typeof entry.description).toBe("string");
      expect(typeof entry.group).toBe("string");
      expect(typeof entry.moduleKey).toBe("string");
      expect(typeof entry.category).toBe("string");
      expect(typeof entry.risk).toBe("string");
      expect(Array.isArray(entry.requires)).toBe(true);
      expect(typeof entry.assignable).toBe("boolean");
      expect(Array.isArray(entry.splitFrom)).toBe(true);
      // splitFrom parents must be known atoms
      for (const parent of entry.splitFrom) {
        expect(atomSet.has(parent)).toBe(true);
      }
    }
  });

  it("every grant key is a known atom", () => {
    for (const role of ROLE_ORDER) {
      for (const atom of ROLE_GRANTS[role]) {
        expect(atomSet.has(atom)).toBe(true);
      }
    }
  });

  it("manifest counts match the specification", () => {
    expect(PERMISSION_ATOMS.length).toBe(156);
    const grants = ROLE_ORDER.reduce((sum, role) => sum + ROLE_GRANTS[role].length, 0);
    expect(grants).toBe(655);
    expect(ROLE_GRANTS.platform_admin.length).toBe(156);
    expect(ROLE_GRANTS.super_admin.length).toBe(156);
    expect(ROLE_GRANTS.admin.length).toBe(155);
    expect(ROLE_GRANTS.manager.length).toBe(116);
    expect(ROLE_GRANTS.global_hr_manager.length).toBe(28);
    expect(ROLE_GRANTS.employee.length).toBe(35);
    expect(ROLE_GRANTS.viewer.length).toBe(9);
  });

  it("requires has no unknown keys and no cycles", () => {
    const visited = new Set<string>();
    const visiting = new Set<string>();
    function visit(key: string): void {
      if (visited.has(key)) return;
      if (visiting.has(key)) throw new Error("cycle through " + key);
      visiting.add(key);
      const entry = PERMISSION_CATALOG[key];
      if (!entry) throw new Error("unknown key in requires: " + key);
      for (const req of entry.requires) {
        if (!atomSet.has(req)) throw new Error("unknown required atom: " + req);
        visit(req);
      }
      visiting.delete(key);
      visited.add(key);
    }
    for (const key of Object.keys(PERMISSION_CATALOG)) visit(key);
  });

  it("every template includes what its permissions require", () => {
    for (const [key, template] of Object.entries(ROLE_TEMPLATES)) {
      for (const perm of template.permissions) {
        expect(atomSet.has(perm)).toBe(true);
        const entry = PERMISSION_CATALOG[perm];
        if (entry) {
          for (const req of entry.requires) {
            expect(template.permissions.includes(req)).toBe(true);
          }
        }
      }
    }
  });

  it("template scopes use only supported levels", () => {
    for (const [key, template] of Object.entries(ROLE_TEMPLATES)) {
      for (const [resource, level] of Object.entries(template.scopes)) {
        expect(supportedLevels.has(level as ScopeLevel)).toBe(true);
      }
    }
  });

  it("scope catalog levels are supported", () => {
    for (const [resource, entry] of Object.entries(SCOPE_CATALOG)) {
      for (const level of entry.levels) {
        expect(supportedLevels.has(level as ScopeLevel)).toBe(true);
      }
    }
  });

  it("scope catalog defaults reference system roles with supported levels", () => {
    for (const [resource, entry] of Object.entries(SCOPE_CATALOG)) {
      for (const [role, level] of Object.entries(entry.defaults)) {
        expect(ROLE_ORDER.includes(role as any)).toBe(true);
        expect(supportedLevels.has(level as ScopeLevel)).toBe(true);
      }
    }
  });

  it("manifest checksum is stable", () => {
    const first = manifestChecksum();
    const second = manifestChecksum();
    expect(first).toBe(second);
    expect(first.length).toBe(64);
  });
});
