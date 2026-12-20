import { InvoicesService } from "./invoices.service.js";

describe("InvoicesService audit logging", () => {
  it("records INVOICE_CREATED with authenticated actor/company and no secrets", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ id: "c1", defaultCurrency: "SAR" }) },
      taxRate: { findFirst: jest.fn().mockResolvedValue(null) },
      customer: { findUnique: jest.fn().mockResolvedValue({ id: "cust-1", name: "Acme" }) },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: "inv1", invoiceNumber: "INV-1", status: "DRAFT", grandTotal: 100, customerId: null,
        }),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new InvoicesService(prisma, {} as any, audit as any, { notifyCompanyAdmins: jest.fn().mockResolvedValue(undefined) } as any);

    await svc.create(
      { companyId: "c1", invoiceNumber: "INV-1", customerId: "cust-1", password: "should-be-redacted" } as any,
      [],
      "c1",
      "user-1",
    );

    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("INVOICE_CREATED");
    expect(dto.companyId).toBe("c1");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.resourceId).toBe("inv1");
    // sensitive key must be redacted from the after snapshot
    expect(JSON.stringify(dto.after)).not.toContain("should-be-redacted");
  });

  it("does not audit when invoice creation fails", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ id: "c1", defaultCurrency: "SAR" }) },
      taxRate: { findFirst: jest.fn().mockResolvedValue(null) },
      customer: { findUnique: jest.fn().mockResolvedValue({ id: "cust-1", name: "Acme" }) },
      invoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(new Error("db down")),
      },
    };
    const audit = { log: jest.fn() };
    const svc = new InvoicesService(prisma, {} as any, audit as any, { notifyCompanyAdmins: jest.fn().mockResolvedValue(undefined) } as any);
    await expect(
      svc.create({ companyId: "c1", invoiceNumber: "INV-2", customerId: "cust-1" } as any, [], "c1", "user-1"),
    ).rejects.toThrow("db down");
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("records INVOICE_UPDATED with before/after snapshots and the passed actor", async () => {
    const existing = {
      id: "inv1",
      companyId: "c1",
      deletedAt: null,
      invoiceNumber: "INV-1",
      status: "DRAFT",
      grandTotal: 100,
      customerId: null,
      invoiceDiscount: 0,
      items: [{ id: "line1", description: "Service", quantity: 1, unitPrice: 100, taxRate: 0, discount: 0 }],
    };
    const updated = {
      ...existing,
      status: "PENDING",
      grandTotal: 100,
    };
    const prisma: any = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue(existing),
        update: jest.fn().mockResolvedValue(updated),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new InvoicesService(prisma, {} as any, audit as any, { notifyCompanyAdmins: jest.fn().mockResolvedValue(undefined) } as any);

    await svc.update("inv1", { status: "PENDING" }, "c1", "user-1");

    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("INVOICE_UPDATED");
    expect(dto.resourceType).toBe("Invoice");
    expect(dto.resourceId).toBe("inv1");
    expect(dto.companyId).toBe("c1");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.before).toEqual({
      invoiceNumber: "INV-1",
      status: "DRAFT",
      grandTotal: 100,
      customerId: null,
    });
    expect(dto.after).toEqual({
      invoiceNumber: "INV-1",
      status: "PENDING",
      grandTotal: 100,
      customerId: null,
    });
  });

  it("records INVOICE_DELETED with a before snapshot and the passed actor", async () => {
    const existing = {
      id: "inv1",
      companyId: "c1",
      deletedAt: null,
      invoiceNumber: "INV-1",
      status: "DRAFT",
      grandTotal: 100,
      customerId: "cust1",
    };
    const prisma: any = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue(existing),
        update: jest.fn().mockResolvedValue({ ...existing, deletedAt: new Date() }),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new InvoicesService(prisma, {} as any, audit as any, { notifyCompanyAdmins: jest.fn().mockResolvedValue(undefined) } as any);

    await svc.remove("inv1", "c1", "user-1");

    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("INVOICE_DELETED");
    expect(dto.resourceType).toBe("Invoice");
    expect(dto.resourceId).toBe("inv1");
    expect(dto.companyId).toBe("c1");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.before).toEqual({
      invoiceNumber: "INV-1",
      status: "DRAFT",
      grandTotal: 100,
      customerId: "cust1",
    });
    expect(dto.after).toBeUndefined();
  });
});