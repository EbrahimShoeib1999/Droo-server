import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { SchedulerRegistry } from "@nestjs/schedule";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app-setup.js";
import { PrismaService } from "../src/common/prisma.service.js";
import { assertSafeToWrite } from "../src/common/db-safety.js";
import { SalesModule } from "../src/real-estate/sales/sales.module.js";
import { SalesReservationsService } from "../src/real-estate/sales/reservations.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

/** Minor units of an API amount string, without floating point drift. */
function cents(value: string): number {
  const [whole, fraction = ""] = String(value).split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

async function bootWithSales(): Promise<{ app: INestApplication; prisma: PrismaService }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule, SalesModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  const prisma = moduleRef.get(PrismaService);
  await assertSafeToWrite(async () => {
    const rows = await prisma.$queryRawUnsafe("SELECT current_database() AS db");
    return (rows as any)[0].db;
  });
  return { app, prisma };
}

/**
 * The sales module is registered in `app.module.ts` by the module-platform
 * owner. Until that lands, this spec boots the real app and adds the module
 * itself; once it is registered, the probe finds the route and the real wiring
 * is what gets tested.
 */
async function bootRealApp() {
  const plain = await bootApp();
  const probe = await request(plain.app.getHttpServer()).get("/api/v1/real-estate/leads");
  if (probe.status !== 404) return plain;
  await plain.app.close();
  return bootWithSales();
}

describeSafe("Real estate sales (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  let C: Tenant;
  let propertyId: string;
  const suffix = Date.now().toString(36);

  // supertest 7 exposes the verbs on the root object and the header setters only
  // after a verb has been chosen, so the token goes on the request, not the root.
  const auth = (token: string) => {
    const server = app.getHttpServer();
    const withToken = (req: request.Test) => req.set("Authorization", `Bearer ${token}`);
    return {
      get: (url: string) => withToken(request(server).get(url)),
      post: (url: string) => withToken(request(server).post(url)),
      patch: (url: string) => withToken(request(server).patch(url)),
      delete: (url: string) => withToken(request(server).delete(url)),
    };
  };

  async function newUnit(code: string): Promise<any> {
    const res = await auth(A.token)
      .post("/api/v1/real-estate/units")
      .send({ propertyId, name: `Unit ${code} ${suffix}` });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  async function unitRow(id: string) {
    return prisma.remUnit.findUniqueOrThrow({ where: { id } });
  }

  async function reserve(unitId: string, name: string, expiresAt?: string) {
    return auth(A.token)
      .post("/api/v1/real-estate/reservations")
      .send({
        unitId,
        customerName: name,
        depositAmount: "5000.00",
        expiresAt: expiresAt ?? new Date(Date.now() + 3 * 86400000).toISOString(),
      });
  }

  async function draftContract(unitId: string, body: Record<string, unknown> = {}) {
    return auth(A.token)
      .post("/api/v1/real-estate/sale-contracts")
      .send({
        unitId,
        buyerName: "Buyer One",
        totalAmount: "1000000.01",
        plan: { frequency: "monthly", installmentsCount: 3, startDate: "2027-01-15" },
        ...body,
      });
  }

  beforeAll(async () => {
    ({ app, prisma } = await bootRealApp());
    // lowercase labels: login normalises the address, so "A" would not sign in
    A = await provisionTenant(app, prisma, "a", suffix, "real_estate");
    B = await provisionTenant(app, prisma, "b", suffix, "real_estate");
    C = await provisionTenant(app, prisma, "c", suffix, "real_estate");
    await prisma.planEntitlement.deleteMany({ where: { planId: C.planId, moduleKey: "real_estate" } });
    await prisma.companyModule.deleteMany({ where: { companyId: C.companyId, moduleKey: "real_estate" } });

    const property = await auth(A.token)
      .post("/api/v1/real-estate/properties")
      .send({ nameEn: `Sales Tower ${suffix}` });
    expect(property.status).toBe(201);
    propertyId = property.body.data.id;
  });

  afterAll(async () => {
    for (const tenant of [A, B, C]) {
      if (!tenant) continue;
      const cid = tenant.companyId;
      await prisma.remSaleInstallment.deleteMany({ where: { companyId: cid } });
      await prisma.remInstallmentPlan.deleteMany({ where: { companyId: cid } });
      await prisma.remReceipt.deleteMany({ where: { companyId: cid } });
      await prisma.remPayment.deleteMany({ where: { companyId: cid } });
      await prisma.remCommission.deleteMany({ where: { companyId: cid } });
      await prisma.remSaleContract.deleteMany({ where: { companyId: cid } });
      await prisma.remReservation.deleteMany({ where: { companyId: cid } });
      await prisma.remOffer.deleteMany({ where: { companyId: cid } });
      await prisma.remViewing.deleteMany({ where: { companyId: cid } });
      await prisma.remLead.deleteMany({ where: { companyId: cid } });
      await cleanupTenant(prisma, tenant);
    }
    await app.close();
  });

  /* ------------------------------------------------------- module gate */

  it("refuses the sales endpoints for a tenant without the module, and hides another tenant's data", async () => {
    const denied = await auth(C.token).get("/api/v1/real-estate/leads");
    expect(denied.status).toBe(403);

    const created = await auth(A.token).post("/api/v1/real-estate/leads").send({ name: "Isolation lead" });
    expect(created.status).toBe(201);
    const crossTenant = await auth(B.token).get(`/api/v1/real-estate/leads/${created.body.data.id}`);
    expect(crossTenant.status).toBe(404);
  });

  /* ------------------------------------------------------------- leads */

  it("walks a lead through the pipeline and refuses a jump the pipeline does not allow", async () => {
    const created = await auth(A.token).post("/api/v1/real-estate/leads").send({
      name: "Hassan Ali",
      phone: "+966500000001",
      source: "walk_in",
      budgetMin: "500000.00",
      budgetMax: "900000.00",
    });
    expect(created.status).toBe(201);
    expect(created.body.data.code).toMatch(/^LED-\d{4}$/);
    expect(created.body.data.stage).toBe("new");
    expect(created.body.data.budgetMax).toBe("900000.00");

    const jump = await auth(A.token)
      .post(`/api/v1/real-estate/leads/${created.body.data.id}/status`)
      .send({ status: "won" });
    expect(jump.status).toBe(400);
    expect(jump.body.errors.status[0]).toMatch(/cannot move from new to won/);

    const forward = await auth(A.token)
      .post(`/api/v1/real-estate/leads/${created.body.data.id}/status`)
      .send({ status: "qualified", note: "budget confirmed" });
    expect(forward.status).toBe(200);
    expect(forward.body.data.stage).toBe("qualified");

    const list = await auth(A.token).get("/api/v1/real-estate/leads?stage=qualified&q=Hassan");
    expect(list.status).toBe(200);
    expect(list.body.data.total).toBe(1);
    expect(list.body.data.items[0].name).toBe("Hassan Ali");

    const badSort = await auth(A.token).get("/api/v1/real-estate/leads?sort=password:asc");
    expect(badSort.status).toBe(400);
    expect(badSort.body.errors.sort[0]).toMatch(/sort field must be one of/);
  });

  it("schedules a viewing, records its outcome once, and records an offer decision once", async () => {
    const unit = await newUnit("VIEW");
    const lead = (await auth(A.token).post("/api/v1/real-estate/leads").send({ name: "Viewer" })).body.data;

    const viewing = await auth(A.token).post("/api/v1/real-estate/viewings").send({
      leadId: lead.id,
      unitId: unit.id,
      scheduledAt: new Date(Date.now() + 86400000).toISOString(),
    });
    expect(viewing.status).toBe(201);

    const completed = await auth(A.token)
      .post(`/api/v1/real-estate/viewings/${viewing.body.data.id}/complete`)
      .send({ outcome: "interested", note: "liked the view" });
    expect(completed.status).toBe(200);
    expect(completed.body.data.outcome).toBe("interested");

    const again = await auth(A.token)
      .post(`/api/v1/real-estate/viewings/${viewing.body.data.id}/complete`)
      .send({ outcome: "not_interested" });
    expect(again.status).toBe(409);

    const offer = await auth(A.token)
      .post("/api/v1/real-estate/offers")
      .send({ leadId: lead.id, unitId: unit.id, amount: "875000.00", validUntil: new Date(Date.now() + 86400000).toISOString() });
    expect(offer.status).toBe(201);
    expect(offer.body.data.amount).toBe("875000.00");

    const accepted = await auth(A.token).post(`/api/v1/real-estate/offers/${offer.body.data.id}/accept`).send({});
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.status).toBe("accepted");

    const rejected = await auth(A.token).post(`/api/v1/real-estate/offers/${offer.body.data.id}/reject`).send({});
    expect(rejected.status).toBe(409);
  });

  /* ------------------------------------------------------ reservations */

  it("releases the unit when a hold expires, and refuses to archive a lead that still holds one", async () => {
    const unit = await newUnit("EXP");
    const lead = (await auth(A.token).post("/api/v1/real-estate/leads").send({ name: "Holder" })).body.data;

    const hold = await auth(A.token).post("/api/v1/real-estate/reservations").send({
      unitId: unit.id,
      leadId: lead.id,
      customerName: "Holder",
      depositAmount: "1000.00",
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });
    expect(hold.status).toBe(201);
    expect((await unitRow(unit.id)).occupancyStatus).toBe("reserved");

    const blockedArchive = await auth(A.token).delete(`/api/v1/real-estate/leads/${lead.id}`);
    expect(blockedArchive.status).toBe(409);

    // Time passes: the hold is now past its expiry and nobody cancelled it.
    await prisma.remReservation.update({
      where: { id: hold.body.data.id },
      data: { expiresAt: new Date(Date.now() - 60000) },
    });

    const listed = await auth(A.token).get(`/api/v1/real-estate/reservations?unitId=${unit.id}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.items[0].status).toBe("expired");
    expect((await unitRow(unit.id)).occupancyStatus).toBe("vacant");

    // The unit is free again: a new hold on it succeeds.
    const second = await reserve(unit.id, "Next buyer");
    expect(second.status).toBe(201);

    const archived = await auth(A.token).delete(`/api/v1/real-estate/leads/${lead.id}`);
    expect(archived.status).toBe(200);
    expect(archived.body.data.archived).toBe(true);
  });

  it("lets exactly one of six simultaneous holds win the same unit", async () => {
    const unit = await newUnit("RACE");

    const attempts = await Promise.all(
      Array.from({ length: 6 }, (_, index) => reserve(unit.id, `Racer ${index}`)),
    );
    const statuses = attempts.map((res) => res.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);

    const active = await prisma.remReservation.count({ where: { unitId: unit.id, status: "active" } });
    expect(active).toBe(1);
    const all = await prisma.remReservation.count({ where: { unitId: unit.id } });
    expect(all).toBe(1);
    expect((await unitRow(unit.id)).occupancyStatus).toBe("reserved");
  });

  it("sells a unit to exactly one buyer when six contracts are created at once", async () => {
    const unit = await newUnit("SELLRACE");
    const attempts = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        draftContract(unit.id, { buyerName: `Racer ${index}` }),
      ),
    );
    const statuses = attempts.map((res) => res.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await prisma.remSaleContract.count({ where: { unitId: unit.id } })).toBe(1);
    expect(await prisma.remSaleContract.count({ where: { unitId: unit.id, status: "draft" } })).toBe(1);
  });

  it("takes one payment when the same idempotency key arrives twice at the same instant", async () => {
    const unit = await newUnit("PAYRACE");
    const created = await draftContract(unit.id, {
      totalAmount: "60000.00",
      plan: { frequency: "monthly", installmentsCount: 3, startDate: "2027-01-01" },
    });
    const contract = created.body.data;
    await auth(A.token).post(`/api/v1/real-estate/sale-contracts/${contract.id}/activate`).send({});

    const key = `race-${suffix}`;
    const attempts = await Promise.all(
      Array.from({ length: 4 }, () =>
        auth(A.token)
          .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments`)
          .send({ amount: "10000.00", idempotencyKey: key }),
      ),
    );
    expect(attempts.every((res) => res.status === 201)).toBe(true);
    expect(new Set(attempts.map((res) => res.body.data.id)).size).toBe(1);
    expect(await prisma.remPayment.count({ where: { saleContractId: contract.id } })).toBe(1);

    const detail = await auth(A.token).get(`/api/v1/real-estate/sale-contracts/${contract.id}`);
    expect(detail.body.data.collected).toBe("10000.00");
    expect(detail.body.data.installments[0].paidAmount).toBe("10000.00");
  });

  it("expires due holds from the scheduled sweep as well as from a read", async () => {
    const registry = app.get(SchedulerRegistry);
    expect(registry.getCronJob("sales-reservation-expiry")).toBeDefined();

    const unit = await newUnit("SWEEP");
    const hold = await reserve(unit.id, "Sweep me");
    expect(hold.status).toBe(201);
    await prisma.remReservation.update({
      where: { id: hold.body.data.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const swept = await app.get(SalesReservationsService).expireDue();
    expect(swept).toBeGreaterThanOrEqual(1);
    const row = await prisma.remReservation.findUniqueOrThrow({ where: { id: hold.body.data.id } });
    expect(row.status).toBe("expired");
    expect((await unitRow(unit.id)).occupancyStatus).toBe("vacant");
  });

  /* -------------------------------------------------------- contracts */

  it("builds a schedule that adds up to the contract total, to the halala", async () => {
    const unit = await newUnit("ROUND");
    const created = await draftContract(unit.id);
    expect(created.status).toBe(201);
    const contract = created.body.data;

    const amounts = contract.installments.map((row: any) => row.amount);
    expect(amounts).toEqual(["333333.34", "333333.34", "333333.33"]);
    const scheduleTotal = contract.installments.reduce((sum: number, row: any) => sum + cents(row.amount), 0);
    expect(scheduleTotal).toBe(cents("1000000.01"));
    expect(contract.outstanding).toBe("1000000.01");
    expect(contract.plan.totalAmount).toBe("1000000.01");

    // A down payment is the first row, due on the start date.
    const withDown = await draftContract((await newUnit("DOWN")).id, {
      totalAmount: "500000.00",
      downPayment: "100000.00",
      plan: { frequency: "quarterly", installmentsCount: 4, startDate: "2027-02-01" },
    });
    expect(withDown.status).toBe(201);
    const rows = withDown.body.data.installments;
    expect(rows).toHaveLength(5);
    expect(rows[0].amount).toBe("100000.00");
    expect(rows[0].dueDate.slice(0, 10)).toBe("2027-02-01");
    expect(rows.reduce((sum: number, row: any) => sum + cents(row.amount), 0)).toBe(cents("500000.00"));
  });

  it("refuses a custom plan that does not add up, and accepts one that does", async () => {
    const unit = await newUnit("CUSTOM");
    const bad = await draftContract(unit.id, {
      totalAmount: "1000.00",
      plan: {
        frequency: "custom",
        startDate: "2027-01-01",
        installments: [
          { dueDate: "2027-02-01", amount: "400.00" },
          { dueDate: "2027-05-01", amount: "599.99" },
        ],
      },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.errors["plan.installments"][0]).toMatch(/the rows total 999\.99 but the contract is 1000\.00/);

    const good = await draftContract(unit.id, {
      totalAmount: "1000.00",
      plan: {
        frequency: "custom",
        startDate: "2027-01-01",
        installments: [
          { dueDate: "2027-02-01", amount: "400.00" },
          { dueDate: "2027-05-01", amount: "600.00" },
        ],
      },
    });
    expect(good.status).toBe(201);
    expect(good.body.data.installments.map((row: any) => row.amount)).toEqual(["400.00", "600.00"]);
  });

  it("rebuilds the schedule when a draft's total changes", async () => {
    const unit = await newUnit("EDIT");
    const created = await draftContract(unit.id, { totalAmount: "300000.00" });
    expect(created.status).toBe(201);

    const patched = await auth(A.token)
      .patch(`/api/v1/real-estate/sale-contracts/${created.body.data.id}`)
      .send({ totalAmount: "333333.33" });
    expect(patched.status).toBe(200);
    const rows = patched.body.data.installments;
    expect(rows).toHaveLength(3);
    expect(rows.reduce((sum: number, row: any) => sum + cents(row.amount), 0)).toBe(cents("333333.33"));
    expect(patched.body.data.totalAmount).toBe("333333.33");
  });

  it("converts a hold, activates the sale, sells the unit once and raises the commission", async () => {
    const unit = await newUnit("SALE");
    const hold = await reserve(unit.id, "Buyer One");
    expect(hold.status).toBe(201);

    const converted = await auth(A.token)
      .post(`/api/v1/real-estate/reservations/${hold.body.data.id}/convert`)
      .send({
        totalAmount: "900000.00",
        downPayment: "90000.00",
        commissionAmount: "9000.00",
        plan: { frequency: "monthly", installmentsCount: 12, startDate: "2027-03-01" },
      });
    expect(converted.status).toBe(201);
    const contract = converted.body.data;
    expect(contract.status).toBe("draft");
    expect(contract.buyerName).toBe("Buyer One");
    expect(contract.installments).toHaveLength(13);
    expect(contract.installments.reduce((sum: number, row: any) => sum + cents(row.amount), 0)).toBe(cents("900000.00"));

    const reservationAfter = await prisma.remReservation.findUniqueOrThrow({ where: { id: hold.body.data.id } });
    expect(reservationAfter.status).toBe("converted");
    expect(reservationAfter.convertedContractId).toBe(contract.id);

    const activated = await auth(A.token).post(`/api/v1/real-estate/sale-contracts/${contract.id}/activate`).send({});
    expect(activated.status).toBe(200);
    expect(activated.body.data.status).toBe("active");
    expect((await unitRow(unit.id)).occupancyStatus).toBe("sold");
    expect(activated.body.data.commission.status).toBe("pending");
    expect(activated.body.data.commission.amount).toBe("9000.00");

    const second = await draftContract(unit.id, { buyerName: "Second buyer" });
    expect(second.status).toBe(409);

    const commissions = await auth(A.token).get("/api/v1/real-estate/commissions?status=pending");
    expect(commissions.status).toBe(200);
    expect(commissions.body.data.total).toBe(1);
    const approved = await auth(A.token)
      .post(`/api/v1/real-estate/commissions/${commissions.body.data.items[0].id}/approve`)
      .send({});
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe("approved");
  });

  /* --------------------------------------------------------- collections */

  it("collects installments in order, replays an idempotent request, and refuses an overpayment", async () => {
    const unit = await newUnit("PAY");
    const created = await draftContract(unit.id, {
      totalAmount: "300000.00",
      plan: { frequency: "monthly", installmentsCount: 3, startDate: "2027-01-01" },
    });
    const contract = created.body.data;
    await auth(A.token).post(`/api/v1/real-estate/sale-contracts/${contract.id}/activate`).send({});

    const first = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments`)
      .send({ amount: "50000.00", method: "bank_transfer", idempotencyKey: `pay-1-${suffix}` });
    expect(first.status).toBe(201);
    expect(first.body.data.replayed).toBe(false);

    const replay = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments`)
      .send({ amount: "50000.00", method: "bank_transfer", idempotencyKey: `pay-1-${suffix}` });
    expect(replay.status).toBe(201);
    expect(replay.body.data.replayed).toBe(true);
    expect(replay.body.data.id).toBe(first.body.data.id);
    const paymentCount = await prisma.remPayment.count({ where: { saleContractId: contract.id } });
    expect(paymentCount).toBe(1);

    const detail = await auth(A.token).get(`/api/v1/real-estate/sale-contracts/${contract.id}`);
    expect(detail.body.data.collected).toBe("50000.00");
    expect(detail.body.data.outstanding).toBe("250000.00");
    expect(detail.body.data.installments[0].status).toBe("partial");
    expect(detail.body.data.installments[0].paidAmount).toBe("50000.00");

    const overpay = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments`)
      .send({ amount: "250000.01", idempotencyKey: `pay-2-${suffix}` });
    expect(overpay.status).toBe(400);
    expect(overpay.body.errors.amount[0]).toMatch(/still outstanding/);
  });

  it("never edits or deletes a posted payment: a correction is a reversal entry", async () => {
    const unit = await newUnit("REV");
    const created = await draftContract(unit.id, {
      totalAmount: "90000.00",
      plan: { frequency: "monthly", installmentsCount: 3, startDate: "2027-01-01" },
    });
    const contract = created.body.data;
    await auth(A.token).post(`/api/v1/real-estate/sale-contracts/${contract.id}/activate`).send({});

    const paid = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments`)
      .send({ amount: "30000.00", idempotencyKey: `rev-1-${suffix}` });
    expect(paid.status).toBe(201);
    const payment = paid.body.data;
    const before = await prisma.remPayment.findUniqueOrThrow({ where: { id: payment.id } });

    // No route edits or deletes a payment.
    const patch = await auth(A.token)
      .patch(`/api/v1/real-estate/sale-contracts/${contract.id}/payments/${payment.id}`)
      .send({ amount: "1.00" });
    expect(patch.status).toBe(404);
    const del = await auth(A.token).delete(
      `/api/v1/real-estate/sale-contracts/${contract.id}/payments/${payment.id}`,
    );
    expect(del.status).toBe(404);

    const reversed = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments/${payment.id}/reverse`)
      .send({ reason: "cheque bounced" });
    expect(reversed.status).toBe(200);
    expect(reversed.body.data.reversal.amount).toBe("-30000.00");
    expect(reversed.body.data.reversal.method).toBe("reversal");
    expect(reversed.body.data.reversal.reference).toBe(`REVERSAL:${payment.code}`);

    const after = await prisma.remPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(after.status).toBe("reversed");
    expect(String(after.amount)).toBe(String(before.amount));
    expect(JSON.stringify(after.allocations)).toBe(JSON.stringify(before.allocations));

    const detail = await auth(A.token).get(`/api/v1/real-estate/sale-contracts/${contract.id}`);
    expect(detail.body.data.collected).toBe("0.00");
    expect(detail.body.data.outstanding).toBe("90000.00");
    expect(detail.body.data.installments[0].status).toBe("pending");

    const twice = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments/${payment.id}/reverse`)
      .send({ reason: "again" });
    expect(twice.status).toBe(409);
  });

  it("refuses to cancel a contract with money collected unless the refund is explicit", async () => {
    const unit = await newUnit("CANCEL");
    const created = await draftContract(unit.id, {
      totalAmount: "120000.00",
      commissionAmount: "1200.00",
      plan: { frequency: "monthly", installmentsCount: 2, startDate: "2027-01-01" },
    });
    const contract = created.body.data;
    await auth(A.token).post(`/api/v1/real-estate/sale-contracts/${contract.id}/activate`).send({});

    await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/payments`)
      .send({ amount: "60000.00", idempotencyKey: `cancel-1-${suffix}` });

    const blocked = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/cancel`)
      .send({ reason: "buyer changed their mind" });
    expect(blocked.status).toBe(409);
    expect(blocked.body.errors.refund[0]).toMatch(/required/);

    const cancelled = await auth(A.token)
      .post(`/api/v1/real-estate/sale-contracts/${contract.id}/cancel`)
      .send({ reason: "buyer changed their mind", refund: true });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe("cancelled");
    expect(cancelled.body.data.cancelledAt).toBeTruthy();
    expect(cancelled.body.data.installments.every((row: any) => row.status === "void")).toBe(true);
    expect(cancelled.body.data.collected).toBe("0.00");

    const refund = await prisma.remPayment.findFirst({
      where: { saleContractId: contract.id, method: "refund" },
    });
    expect(refund).not.toBeNull();
    expect(refund!.amount.toString()).toBe("-60000");
    expect(refund!.reference).toBe(`REFUND:${contract.code}`);

    expect((await unitRow(unit.id)).occupancyStatus).toBe("vacant");
    const commission = await prisma.remCommission.findFirst({ where: { contractId: contract.id } });
    expect(commission?.status).toBe("cancelled");
  });
});
