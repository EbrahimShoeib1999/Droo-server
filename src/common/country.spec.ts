import { countryKeyOf, employeePayCurrency } from "./country.js";
import { findScheduleAssignment, workingWindow } from "../hr/schedule-resolver.js";

describe("country keys", () => {
  it("reads the same country whichever way it was typed", () => {
    expect(["EG", " egypt ", "مصر"].map(countryKeyOf)).toEqual(["EG", "EG", "EG"]);
    expect(["KSA", "Saudi  Arabia", "السعودية"].map(countryKeyOf)).toEqual(["SA", "SA", "SA"]);
    expect(countryKeyOf("  ")).toBeNull();
  });

  it("treats an untouched SAR default as the company currency, never a Saudi salary", () => {
    expect(employeePayCurrency({ currency: "SAR", country: "EG" }, "EGP")).toBe("EGP");
    expect(employeePayCurrency({ currency: "SAR", country: "KSA" }, "EGP")).toBe("SAR");
    expect(employeePayCurrency({ currency: "EGP", country: "EG" }, "SAR")).toBe("EGP");
  });
});

describe("schedule resolution", () => {
  const row = (id: string, scope: string, extra: object = {}) => ({
    id,
    scope,
    employeeId: null,
    department: null,
    effectiveFrom: new Date("2026-01-01"),
    effectiveTo: null,
    ...extra,
  });

  it("prefers the employee's own assignment over the department's in any order", () => {
    const group = row("g", "group", { department: "Design" });
    const own = row("e", "employee", { employeeId: "e1" });
    for (const list of [[group, own], [own, group]]) {
      expect(findScheduleAssignment(list, "e1", ["Design"], "2026-02-01")?.id).toBe("e");
    }
    expect(findScheduleAssignment([group], "e2", ["Design", "dep-1"], "2026-02-01")?.id).toBe("g");
    expect(findScheduleAssignment([group], "e2", [undefined, null], "2026-02-01")).toBeNull();
    expect(findScheduleAssignment([own], "e1", [], "2025-12-31")).toBeNull();
  });

  it("applies overrides and the flexible window to the start time", () => {
    const window = workingWindow({
      snapshot: { startTime: "12:00", endTime: "20:00", workingDays: [0, 1], graceMinutes: 5, timezone: "Asia/Riyadh" },
      overrides: { flexibleStartWindow: ["12:00", "12:30"] },
    });
    expect(window).toMatchObject({ startMinutes: 720, endMinutes: 1200, latestStartMinutes: 750, graceMinutes: 5 });
    expect(workingWindow({ snapshot: {}, overrides: null })).toBeNull();
  });
});
