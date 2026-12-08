import { CustomersController } from "./customers.controller";
import { DealsController } from "./deals.controller";
import { LeadsController } from "./leads.controller";

/**
 * F-07 (CRM surface) — `companyId` may remain in DTOs for frontend
 * compatibility, but controllers must always override it with the JWT
 * company. These tests prove a client-supplied tenant value is ignored.
 */
describe("CRM create controllers — companyId override (F-07)", () => {
  const jwtCompanyId = "company-jwt-111";
  const attackerCompanyId = "company-attacker-999";

  const makeService = () => ({
    create: jest.fn().mockResolvedValue({ id: "created-1" }),
  });

  it("CustomersController.create uses the JWT companyId, not the client value", async () => {
    const service = makeService();
    const controller = new CustomersController(service as any);

    await controller.create(
      { companyId: attackerCompanyId, firstName: "Client" } as any,
      { companyId: jwtCompanyId, userId: "user-1" } as any
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.create.mock.calls[0][0].companyId).toBe(jwtCompanyId);
    expect(service.create.mock.calls[0][1]).toBe(jwtCompanyId);
  });

  it("DealsController.create uses the JWT companyId, not the client value", async () => {
    const service = makeService();
    const controller = new DealsController(service as any);

    await controller.create(
      { companyId: attackerCompanyId, title: "Deal" } as any,
      { companyId: jwtCompanyId, userId: "user-1" } as any
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.create.mock.calls[0][0].companyId).toBe(jwtCompanyId);
    expect(service.create.mock.calls[0][1]).toBe(jwtCompanyId);
  });

  it("LeadsController.create uses the JWT companyId, not the client value", async () => {
    const service = makeService();
    const controller = new LeadsController(service as any);

    await controller.create(
      { companyId: attackerCompanyId, name: "Lead" } as any,
      { companyId: jwtCompanyId, userId: "user-1" } as any
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.create.mock.calls[0][0].companyId).toBe(jwtCompanyId);
    expect(service.create.mock.calls[0][1]).toBe(jwtCompanyId);
  });
});
