import {
  resolveLimit,
  CORE_MODULE_KEYS,
  OPTIONAL_ADDON_MODULE_KEYS,
  SHARED_MODULE_KEYS,
  UNCLASSIFIED_MODULE_KEYS,
  isCoreModule,
  isOptionalAddon,
} from "./entitlement-keys.js";

describe("entitlement-keys", () => {
  it("core modules are the approved set", () => {
    expect([...CORE_MODULE_KEYS]).toEqual(["crm", "tasks", "hr_core", "finance", "projects", "payroll"]);
  });

  it("optional add-ons are the three sold modules: real_estate, agency, retail", () => {
    expect([...OPTIONAL_ADDON_MODULE_KEYS]).toEqual(["real_estate", "agency", "retail"]);
    expect(isOptionalAddon("real_estate")).toBe(true);
    expect(isOptionalAddon("agency")).toBe(true);
    // The shop module is sold on top of a plan, so a tenant can switch it off -
    // the same rule as the other two, and the reason it is not a core module.
    expect(isOptionalAddon("retail")).toBe(true);
    expect(isCoreModule("retail")).toBe(false);
    expect(isOptionalAddon("crm")).toBe(false);
  });

  it("shared + unclassified sets are disjoint from core", () => {
    for (const k of SHARED_MODULE_KEYS) expect(isCoreModule(k)).toBe(false);
    for (const k of UNCLASSIFIED_MODULE_KEYS) expect(isCoreModule(k)).toBe(false);
  });

  describe("resolveLimit semantics", () => {
    it("null/undefined -> UNSET (never unlimited by accident)", () => {
      expect(resolveLimit(null)).toEqual({ kind: "UNSET", value: null });
      expect(resolveLimit(undefined)).toEqual({ kind: "UNSET", value: null });
    });

    it("0 -> UNLIMITED (explicit)", () => {
      expect(resolveLimit(0)).toEqual({ kind: "UNLIMITED", value: null });
    });

    it(">0 -> LIMITED with value", () => {
      expect(resolveLimit(25)).toEqual({ kind: "LIMITED", value: 25 });
    });

    it("negative -> UNSET (invalid)", () => {
      expect(resolveLimit(-5)).toEqual({ kind: "UNSET", value: null });
    });
  });
});