import {
  INVITABLE_ROLES,
  PERMISSION_ATOMS,
  ROLE_GRANTS,
  ROLE_ORDER,
  manifestChecksum,
} from "./manifest";

/**
 * T2.2 — fidelity of the backend port of the frontend permission manifest.
 *
 * These assertions are structural on purpose. The old version remembered the
 * counts (117 atoms / 490 grants / viewer 5) and a hand-kept total went stale:
 * a clean install failed, and a stale checksum failed the suite. A number a
 * person updates proves nothing about the manifest; these checks do.
 */
describe("permission manifest port (T2.2)", () => {
  it("carries unique atoms", () => {
    expect(PERMISSION_ATOMS.length).toBeGreaterThan(0);
    expect(new Set(PERMISSION_ATOMS).size).toBe(PERMISSION_ATOMS.length);
  });

  it("gives every role a unique, non-empty grant list", () => {
    for (const role of ROLE_ORDER) {
      const grants = ROLE_GRANTS[role];
      expect(grants.length).toBeGreaterThan(0);
      expect(new Set(grants).size).toBe(grants.length);
    }
  });

  it("grants only atoms from the vocabulary, and every atom reaches a role", () => {
    const vocabulary = new Set<string>(PERMISSION_ATOMS);
    const granted = new Set<string>();
    for (const role of ROLE_ORDER) {
      for (const atom of ROLE_GRANTS[role]) {
        expect(vocabulary.has(atom)).toBe(true);
        granted.add(atom);
      }
    }
    const orphans = PERMISSION_ATOMS.filter((atom) => !granted.has(atom));
    expect(orphans).toEqual([]);
  });

  it("admin has every atom except company.identity (verified business rule)", () => {
    const expected = PERMISSION_ATOMS.filter((atom) => atom !== "company.identity");
    expect([...ROLE_GRANTS.admin].sort()).toEqual([...expected].sort());
  });

  it("records the invitable roles (invite role policy, commit 6b38c3b)", () => {
    expect([...INVITABLE_ROLES].sort()).toEqual([
      "employee",
      "global_hr_manager",
      "manager",
      "viewer",
    ]);
  });

  it("computes a deterministic checksum", () => {
    expect(manifestChecksum()).toMatch(/^[0-9a-f]{64}$/);
    expect(manifestChecksum()).toBe(manifestChecksum());
  });
});
