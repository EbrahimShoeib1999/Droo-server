import { InvoicePaymentsService } from "./invoice-payments.service.js";

/**
 * F-06: Payment deletion must be attributed to the authenticated actor instead
 * of the previously hardcoded "system".
 */
describe("InvoicePaymentsService audit logging (F-06)", () => {
  function buildService(audit: any) {
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      payment: { delete: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      payment: {
        findFirst: jest.fn().mockResolvedValue({
          id: "pay1",
          invoiceId: "inv1",
          companyId: "c1",
          amount: 250,
          journalEntryId: null,
        }),
      },
      invoicePayment: {
        findFirst: jest.fn().mockResolvedValue({
          id: "pay1",
          invoiceId: "inv1",
          companyId: "c1",
          amount: 250,
        }),
      },
      $transaction: (cb: any) => cb(tx),
    };
    const invoices: any = {
      recomputeAmountPaid: jest.fn().mockResolvedValue(0),
    };
    return new InvoicePaymentsService(prisma, invoices, audit as any);
  }

  it("records INVOICE_PAYMENT_DELETED with the authenticated actor (not 'system')", async () => {
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = buildService(audit);

    const result = await svc.remove("pay1", "c1", "user-1");

    expect(result).toEqual({ removed: true });
    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("INVOICE_PAYMENT_DELETED");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.actorUserId).not.toBe("system");
    expect(dto.companyId).toBe("c1");
    expect(dto.resourceId).toBe("pay1");
    expect(dto.before).toEqual({ invoiceId: "inv1", amount: 250 });
  });

  it("falls back to 'system' only when no actor is supplied", async () => {
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = buildService(audit);

    await svc.remove("pay1", "c1");

    expect(audit.log.mock.calls[0][0].actorUserId).toBe("system");
  });
});
