import { EmployeesController } from "./employees.controller.js";

describe("EmployeesController salary privacy", () => {
  const employee = {
    id: "employee-id",
    userId: "employee-user",
    salary: 250000,
    salaryBasis: "DAILY",
    paymentMethod: "CASH",
    user: { id: "employee-user", email: "employee@example.test", name: "Employee", memberships: [] },
    department: null,
  };
  const service: any = {
    findAll: jest.fn().mockResolvedValue([employee]),
    findOne: jest.fn().mockResolvedValue(employee),
  };

  beforeEach(() => jest.clearAllMocks());

  it("allows people.view_salary without requiring employee management", async () => {
    const controller = new EmployeesController(service);
    const result = await controller.findOne("employee-id", {
      id: "hr-user",
      userId: "hr-user",
      companyId: "company-id",
      permissions: ["people.view", "people.view_salary"],
    });
    expect(result).toMatchObject({ salary: 250000, salaryBasis: "DAILY", paymentMethod: "CASH" });
  });

  it("hides salary and payment configuration from colleagues without salary permission", async () => {
    const controller = new EmployeesController(service);
    const result = await controller.findOne("employee-id", {
      id: "colleague-user",
      userId: "colleague-user",
      companyId: "company-id",
      permissions: ["people.view"],
    }) as Record<string, unknown>;
    expect(result.salary).toBeNull();
    expect(result).not.toHaveProperty("salaryBasis");
    expect(result).not.toHaveProperty("paymentMethod");
  });
});
