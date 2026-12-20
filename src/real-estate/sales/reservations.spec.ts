import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { SalesReservationsService } from "./reservations.service.js";
import { SaleContractsService } from "./sale-contracts.service.js";
import { ReservationExpiryJob } from "./reservation-expiry.job.js";

/**
 * A hold is money: it takes a unit off the market for a deposit, and the unit
 * has to come back on its own when the hold runs out. These tests decide the
 * four promises that costs a shop or a broker real money if they break:
 *   - one active hold per unit, enforced by the database, reported in words;
 *   - an expired hold releases the unit, and only if no other hold still holds it;
 *   - a cancel releases it too, and a hold that is already over cannot be cancelled;
 *   - a hold can only become a contract while it is active and not expired.
 */

const COMPANY = "c1";
const ACTOR = "u1";

function prismaUniqueViolation(constraint: string) {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "5.0.0",
    meta: { target: [constraint] },
  });
}

function makeService(overrides: {
  due?: any[];
  unit?: any;
  transaction?: (tx: any) => Promise<any>;
  lease?: any;
  contract?: any;
}) {
  const audit = { log: jest.fn(async () => undefined) };
  const tx: any = {
    remReservation: {
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: any) => ({ id: "r-new", ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: "r1", ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findFirst: jest.fn(async () => null),
    },
    remUnit: {
      update: jest.fn(async ({ data }: any) => ({ id: "u1", ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  const prisma: any = {
    remReservation: {
      findMany: jest.fn(async () => overrides.due ?? []),
      findFirst: jest.fn(async () => null),
    },
    remUnit: {
      findFirst: jest.fn(async () =>
        overrides.unit ?? {
          id: "u1",
          code: "A-101",
          archived: false,
          maintenanceHold: false,
          occupancyStatus: "vacant",
          currency: "SAR",
        },
      ),
    },
    remLead: { findFirst: jest.fn(async () => ({ id: "lead-1" })) },
    remLease: { findFirst: jest.fn(async () => overrides.lease ?? null) },
    remSaleContract: { findFirst: jest.fn(async () => overrides.contract ?? null) },
    $transaction: jest.fn(async (fn: any) => (overrides.transaction ? overrides.transaction(tx) : fn(tx))),
  };
  const service = new SalesReservationsService(prisma, audit as any);
  return { service, prisma, tx, audit };
}

describe("real-estate reservations — one active hold per unit", () => {
  it("the second hold on the same unit is refused in words, and nothing is audited as created", async () => {
    const { service, audit, tx } = makeService({});
    tx.remReservation.create.mockImplementation(async () => {
      throw prismaUniqueViolation("unitId");
    });

    await expect(
      service.create(COMPANY, ACTOR, {
        unitId: "u1",
        customerName: "سامي",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      } as any),
    ).rejects.toThrow(/already has an active reservation/);

    // The hold that lost the race must not leave an audit trail claiming it happened.
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("a hold on a unit that is sold, occupied, held for maintenance, leased or under contract is refused before any write", async () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ maintenanceHold: true }, /maintenance hold/],
      [{ occupancyStatus: "sold" }, /is sold/],
      [{ occupancyStatus: "occupied" }, /occupied by a lease/],
    ];
    for (const [patch, message] of cases) {
      const { service, tx } = makeService({
        unit: {
          id: "u1",
          code: "A-101",
          archived: false,
          maintenanceHold: false,
          occupancyStatus: "vacant",
          currency: "SAR",
          ...patch,
        },
      });
      await expect(
        service.create(COMPANY, ACTOR, {
          unitId: "u1",
          customerName: "سامي",
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        } as any),
      ).rejects.toThrow(message);
      expect(tx.remReservation.create).not.toHaveBeenCalled();
    }

    const leased = makeService({ lease: { code: "LSE-0007" } });
    await expect(
      leased.service.create(COMPANY, ACTOR, {
        unitId: "u1",
        customerName: "سامي",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      } as any),
    ).rejects.toThrow(/active lease \(LSE-0007\)/);

    const contracted = makeService({ contract: { code: "SAL-0012" } });
    await expect(
      contracted.service.create(COMPANY, ACTOR, {
        unitId: "u1",
        customerName: "سامي",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      } as any),
    ).rejects.toThrow(/sale contract SAL-0012/);
  });

  it("a hold that expires in the past, or a negative deposit, is a field error on that field", async () => {
    // Field errors are keyed by body path so the form can put the sentence under
    // the input; the top-level message is always "Validation failed".
    const fieldErrorsOf = async (body: Record<string, unknown>) => {
      const { service } = makeService({});
      try {
        await service.create(COMPANY, ACTOR, { unitId: "u1", customerName: "سامي", ...body } as any);
      } catch (error: any) {
        return (error.getResponse() as any).errors;
      }
      throw new Error("expected the hold to be refused");
    };

    expect(
      await fieldErrorsOf({ expiresAt: new Date(Date.now() - 1000).toISOString() }),
    ).toMatchObject({ expiresAt: [/expire in the future/] });

    expect(
      await fieldErrorsOf({
        depositAmount: "-5",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    ).toMatchObject({ depositAmount: [/cannot be negative/] });
  });
});

describe("real-estate reservations — an expired hold releases the unit by itself", () => {
  it("expires the hold, returns the unit to vacant, and records it as the system", async () => {
    const { service, tx, audit } = makeService({
      due: [{ id: "r1", unitId: "u1", companyId: COMPANY }],
    });
    tx.remReservation.count.mockResolvedValue(0);

    const expired = await service.expireDue(COMPANY);

    expect(expired).toBe(1);
    expect(tx.remReservation.updateMany).toHaveBeenCalledWith({
      where: { id: "r1", status: "active" },
      data: { status: "expired" },
    });
    expect(tx.remUnit.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", occupancyStatus: "reserved" },
      data: { occupancyStatus: "vacant" },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "REM_RESERVATION_EXPIRED",
        actorUserId: "system",
        resourceId: "r1",
      }),
    );
  });

  it("does not release a unit that another active hold still holds", async () => {
    const { service, tx } = makeService({
      due: [{ id: "r1", unitId: "u1", companyId: COMPANY }],
    });
    tx.remReservation.count.mockResolvedValue(1);

    expect(await service.expireDue(COMPANY)).toBe(1);
    expect(tx.remUnit.updateMany).not.toHaveBeenCalled();
  });

  it("is idempotent: a hold someone else already closed writes nothing and is not audited", async () => {
    const { service, tx, audit } = makeService({
      due: [{ id: "r1", unitId: "u1", companyId: COMPANY }],
    });
    tx.remReservation.updateMany.mockResolvedValue({ count: 0 });

    expect(await service.expireDue(COMPANY)).toBe(0);
    expect(tx.remUnit.updateMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("does nothing at all when no hold is due", async () => {
    const { service, prisma } = makeService({ due: [] });
    expect(await service.expireDue(COMPANY)).toBe(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("real-estate reservations — cancelling a hold", () => {
  function withReservation(reservation: any) {
    const made = makeService({});
    made.prisma.remReservation.findFirst.mockResolvedValue(reservation);
    made.tx.remReservation.count.mockResolvedValue(0);
    return made;
  }

  it("cancels an active hold, frees the unit and keeps the reason", async () => {
    const { service, tx, audit } = withReservation({
      id: "r1",
      unitId: "u1",
      status: "active",
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    await service.cancel(COMPANY, ACTOR, "r1", { reason: "العميل غيّر رأيه" } as any);

    expect(tx.remReservation.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "cancelled", cancelledReason: "العميل غيّر رأيه" },
    });
    expect(tx.remUnit.updateMany).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "REM_RESERVATION_CANCELLED", resourceId: "r1" }),
    );
  });

  it("keeps the unit held when another active hold is on it", async () => {
    const { service, tx } = withReservation({
      id: "r1",
      unitId: "u1",
      status: "active",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    tx.remReservation.count.mockResolvedValue(1);

    await service.cancel(COMPANY, ACTOR, "r1", { reason: "سبب" } as any);
    expect(tx.remUnit.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a hold that is already over, and names the state it is in", async () => {
    const { service } = withReservation({
      id: "r1",
      unitId: "u1",
      status: "expired",
      expiresAt: new Date(Date.now() - 1000),
    });

    await expect(service.cancel(COMPANY, ACTOR, "r1", { reason: "سبب" } as any)).rejects.toThrow(
      /only an active hold can be cancelled/,
    );
  });

  it("says not found for a hold of another company", async () => {
    const { service } = withReservation(null);
    await expect(service.cancel(COMPANY, ACTOR, "r1", { reason: "سبب" } as any)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe("real-estate reservations — a hold becomes a contract only while it is live", () => {
  function contractsWith(reservation: any) {
    const prisma: any = { remReservation: { findFirst: jest.fn(async () => reservation) } };
    const service = new SaleContractsService(prisma, { log: jest.fn() } as any, {} as any);
    const create = jest.spyOn(service, "create").mockResolvedValue({ id: "sc-1" } as any);
    return { service, create };
  }

  it("forwards a live hold into the contract with the hold's own buyer and unit", async () => {
    const { service, create } = contractsWith({
      id: "r1",
      unitId: "u1",
      status: "active",
      customerName: "سامي",
      customerPhone: "0500000000",
      expiresAt: new Date(Date.now() + 3_600_000),
      unit: { id: "u1", code: "A-101" },
    });

    await service.convertReservation(COMPANY, ACTOR, "r1", { totalAmount: "500000", downPayment: "50000" } as any);

    expect(create).toHaveBeenCalledWith(
      COMPANY,
      ACTOR,
      expect.objectContaining({
        unitId: "u1",
        reservationId: "r1",
        buyerName: "سامي",
        buyerPhone: "0500000000",
        totalAmount: "500000",
      }),
    );
  });

  it("refuses a hold that already ran out, even if nobody expired it yet", async () => {
    const { service, create } = contractsWith({
      id: "r1",
      unitId: "u1",
      status: "active",
      customerName: "سامي",
      expiresAt: new Date(Date.now() - 60_000),
      unit: { id: "u1", code: "A-101" },
    });

    await expect(
      service.convertReservation(COMPANY, ACTOR, "r1", { totalAmount: "1", downPayment: "1" } as any),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a hold that was cancelled or expired", async () => {
    for (const status of ["cancelled", "expired", "converted"]) {
      const { service } = contractsWith({
        id: "r1",
        unitId: "u1",
        status,
        customerName: "سامي",
        expiresAt: new Date(Date.now() + 3_600_000),
        unit: { id: "u1", code: "A-101" },
      });
      await expect(
        service.convertReservation(COMPANY, ACTOR, "r1", { totalAmount: "1", downPayment: "1" } as any),
      ).rejects.toThrow(new RegExp(`Reservation is ${status}`));
    }
  });
});

describe("real-estate reservations — the minute sweep", () => {
  it("sweeps every company's due holds", async () => {
    const expireDue = jest.fn(async () => 3);
    const job = new ReservationExpiryJob({ expireDue } as any);
    await job.sweep();
    // No company filter: the job is the one path that looks at the whole table.
    expect(expireDue).toHaveBeenCalledWith();
  });

  it("a failed sweep does not kill the scheduler", async () => {
    const expireDue = jest.fn(async () => {
      throw new Error("database went away");
    });
    const job = new ReservationExpiryJob({ expireDue } as any);
    await expect(job.sweep()).resolves.toBeUndefined();
  });
});
