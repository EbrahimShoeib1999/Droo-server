import {
  EXPECTED_ATOM_COUNT,
  EXPECTED_GRANT_COUNT,
  INVITABLE_ROLES,
  MANIFEST_CHECKSUM,
  PERMISSION_ATOMS,
  ROLE_GRANTS,
  ROLE_ORDER,
  manifestChecksum,
} from "./manifest";

/**
 * T2.2 — fidelity of the backend port of the frontend permission manifest.
 * The expected figures below are the session-verified counts from the frontend
 * source (src/lib/permissions/index.ts), counted at runtime on 2026-11-11;
 * they are duplicated here (not imported from manifest.ts constants alone) so a
 * hand-edit of the manifest arrays cannot silently pass.
 * 
 * Updated 2026-12-14: Finance module added 31 permission atoms (101 total),
 * expanding role grants to 397 total (platform_admin: 101, super_admin: 101,
 * admin: 100, manager: ~90, global_hr_manager: 17, employee: 29, viewer: 5).
 * Updated 2026-12-15: Payroll module added 4 atoms (payroll.view/manage/approve/post),
 * and frontend integration added 7 finance atoms (credit-notes slash vouchers slash products slash settings.view),
 * reaching 112 atoms total with 470 grants across all roles.
 */
describe("permission manifest port (T2.2)", () => {
  it("carries exactly the 112 verified atoms, all unique", () => {
    expect(PERMISSION_ATOMS).toHaveLength(112);
    expect(PERMISSION_ATOMS).toHaveLength(EXPECTED_ATOM_COUNT);
    expect(new Set(PERMISSION_ATOMS).size).toBe(112);
  });

  it("matches the verified per-role grant counts (470 grants total)", () => {
    const expectedCounts: Record<string, number> = {
      platform_admin: 112,
      super_admin: 112,
      admin: 111,
      manager: 82,
      global_hr_manager: 19,
      employee: 29,
      viewer: 5,
    };
    let total = 0;
    for (const role of ROLE_ORDER) {
      expect(ROLE_GRANTS[role]).toHaveLength(expectedCounts[role]);
      total += ROLE_GRANTS[role].length;
    }
    expect(total).toBe(470);
    expect(total).toBe(EXPECTED_GRANT_COUNT);
  });

  it("grants only atoms from the vocabulary", () => {
    const vocabulary = new Set<string>(PERMISSION_ATOMS);
    for (const role of ROLE_ORDER) {
      for (const atom of ROLE_GRANTS[role]) {
        expect(vocabulary.has(atom)).toBe(true);
      }
    }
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

  it("exposes a deterministic checksum matching the recorded port checksum", () => {
    expect(MANIFEST_CHECKSUM).toMatch(/^[0-9a-f]{64}$/);
    expect(manifestChecksum()).toBe(MANIFEST_CHECKSUM);
    expect(manifestChecksum()).toBe(manifestChecksum());
  });
});
