import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

/** Delete only this slice's rows for one tenant, strictly by companyId. */
async function cleanupSlice(prisma: PrismaService, companyId: string): Promise<void> {
  await prisma.remMeterReading.deleteMany({ where: { companyId } });
  await prisma.remMeter.deleteMany({ where: { companyId } });
  await prisma.remServiceCharge.deleteMany({ where: { companyId } });
  await prisma.remOwnerStatement.deleteMany({ where: { companyId } });
  await prisma.remManagementAgreement.deleteMany({ where: { companyId } });
  await prisma.remUnitOwnership.deleteMany({ where: { companyId } });
  await prisma.remOwnership.deleteMany({ where: { companyId } });
  await prisma.remOwner.deleteMany({ where: { companyId } });
}

describeSafe("Real Estate S2 — owners, shares, statements, payouts (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let C: Tenant;
  const suffix = Date.now().toString(36);
  const today = new Date().toISOString().slice(0, 10);

  // supertest 7 dropped .set() on the bare request: pick the method first, then set the header.
  const auth = (token: string) => {
    const server = app.getHttpServer();
    const withAuth = <T extends { set: (k: string, v: string) => T }>(call: T): T =>
      call.set("Authorization", `Bearer ${token}`);
    return {
      get: (url: string) => withAuth(request(server).get(url)),
      post: (url: string) => withAuth(request(server).post(url)),
      patch: (url: string) => withAuth(request(server).patch(url)),
      put: (url: string) => withAuth(request(server).put(url)),
      delete: (url: string) => withAuth(request(server).delete(url)),
    };
  };

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "s2a", suffix, "real_estate");
    C = await provisionTenant(app, prisma, "s2c", suffix, "real_estate");
  });

  afterAll(async () => {
    if (A) {
      await cleanupSlice(prisma, A.companyId);
      await cleanupTenant(prisma, A);
    }
    if (C) {
      await cleanupSlice(prisma, C.companyId);
      await cleanupTenant(prisma, C);
    }
    await app.close();
  });

  it("runs the owner → shares → agreement → statement → payout flow on real rows", async () => {
    // ---- a property with one unit ----
    const propertyResponse = await auth(A.token)
      .post("/api/v1/real-estate/properties")
      .send({ nameEn: `Tower ${suffix}` });
    expect({ status: propertyResponse.status, body: propertyResponse.body }).toMatchObject({ status: 201 });
    const property = propertyResponse.body.data;
    const unitResponse = await auth(A.token)
      .post("/api/v1/real-estate/units")
      .send({ propertyId: property.id, name: "101", askingRent: 12000 });
    expect({ status: unitResponse.status, body: unitResponse.body }).toMatchObject({ status: 201 });
    const unit = unitResponse.body.data;
    expect(unit.id).toBeTruthy();

    // ---- two owners, 50/50 on the unit ----
    const ownerA = (
      await auth(A.token)
        .post("/api/v1/real-estate/owners")
        .send({ nameEn: `Owner A ${suffix}`, ownerType: "individual", phone: "0500000000" })
    ).body.data;
    const ownerB = (
      await auth(A.token)
        .post("/api/v1/real-estate/owners")
        .send({ nameEn: `Owner B ${suffix}`, ownerType: "company" })
    ).body.data;
    expect(ownerA.code).toMatch(/^OWN-\d{4}$/);
    expect(ownerB.code).not.toBe(ownerA.code);

    const shares = await auth(A.token)
      .put(`/api/v1/real-estate/units/${unit.id}/ownerships`)
      .send({
        ownerships: [
          { ownerId: ownerA.id, sharePercent: "50.00" },
          { ownerId: ownerB.id, sharePercent: "50.00" },
        ],
      });
    expect(shares.status).toBe(200);
    expect(shares.body.data.totalSharePercent).toBe("100.00");
    expect(shares.body.data.items).toHaveLength(2);

    // a set that does not total 100 is refused with a field-keyed error
    const notHundred = await auth(A.token)
      .put(`/api/v1/real-estate/units/${unit.id}/ownerships`)
      .send({
        ownerships: [
          { ownerId: ownerA.id, sharePercent: "60.00" },
          { ownerId: ownerB.id, sharePercent: "30.00" },
        ],
      });
    expect(notHundred.status).toBe(400);
    expect(notHundred.body.errors.ownerships[0]).toContain("must total 100 (got 90.00)");

    // 100.01 is refused too — a rounding slip is not a valid share set
    const overHundred = await auth(A.token)
      .put(`/api/v1/real-estate/units/${unit.id}/ownerships`)
      .send({
        ownerships: [
          { ownerId: ownerA.id, sharePercent: "50.01" },
          { ownerId: ownerB.id, sharePercent: "50.00" },
        ],
      });
    expect(overHundred.status).toBe(400);
    expect(overHundred.body.errors.ownerships[0]).toContain("100.01");

    // three shares that add up exactly are accepted
    const ownerC = (
      await auth(A.token)
        .post("/api/v1/real-estate/owners")
        .send({ nameEn: `Owner C ${suffix}` })
    ).body.data;
    const three = await auth(A.token)
      .put(`/api/v1/real-estate/units/${unit.id}/ownerships`)
      .send({
        ownerships: [
          { ownerId: ownerA.id, sharePercent: "50.00" },
          { ownerId: ownerB.id, sharePercent: "25.00" },
          { ownerId: ownerC.id, sharePercent: "25.00" },
        ],
      });
    expect(three.status).toBe(200);
    expect(three.body.data.totalSharePercent).toBe("100.00");

    // ---- the property-level register validates the same way ----
    const propertyShares = await auth(A.token)
      .put(`/api/v1/real-estate/properties/${property.id}/ownerships`)
      .send({
        ownerships: [
          { ownerName: `Owner A ${suffix}`, sharePercent: "60" },
          { ownerName: `Owner B ${suffix}`, sharePercent: "40", ownerType: "company" },
        ],
      });
    expect(propertyShares.status).toBe(200);
    expect(propertyShares.body.data.totalSharePercent).toBe("100.00");

    const badPropertyShares = await auth(A.token)
      .put(`/api/v1/real-estate/properties/${property.id}/ownerships`)
      .send({ ownerships: [{ ownerName: "Solo", sharePercent: "99.99" }] });
    expect(badPropertyShares.status).toBe(400);
    expect(badPropertyShares.body.errors.ownerships[0]).toContain("99.99");

    // ---- a 10% management agreement scoped to the unit ----
    const agreement = await auth(A.token)
      .post("/api/v1/real-estate/management-agreements")
      .send({
        ownerId: ownerA.id,
        scope: "unit",
        unitId: unit.id,
        feePercent: "10",
        startsAt: new Date(Date.UTC(2020, 0, 1)).toISOString(),
      });
    expect(agreement.status).toBe(201);
    expect(agreement.body.data.feePercent).toBe("10.00");

    // a second active agreement on the same target is a conflict, not a second fee
    const duplicateAgreement = await auth(A.token)
      .post("/api/v1/real-estate/management-agreements")
      .send({ ownerId: ownerA.id, scope: "unit", unitId: unit.id, feePercent: "5", startsAt: new Date().toISOString() });
    expect(duplicateAgreement.status).toBe(409);

    // ---- rent collected on the unit: 1000.00 today ----
    const lease = (
      await auth(A.token)
        .post("/api/v1/real-estate/leases")
        .send({
          unitId: unit.id,
          tenantName: "Tenant",
          startDate: new Date(Date.now() - 30 * 86400000).toISOString(),
          endDate: new Date(Date.now() + 335 * 86400000).toISOString(),
          annualRent: "12000.00",
        })
    ).body.data;
    const activated = await auth(A.token).post(`/api/v1/real-estate/leases/${lease.id}/activate`);
    expect(activated.status).toBe(200);

    const payment = await auth(A.token)
      .post("/api/v1/real-estate/payments")
      .send({ leaseId: lease.id, amount: "1000.00", idempotencyKey: `pay-${suffix}` });
    expect(payment.status).toBe(201);

    // ---- an approved expense on the unit: 200.00, owner A bears 50% ----
    await prisma.remExpense.create({
      data: {
        companyId: A.companyId,
        propertyId: property.id,
        unitId: unit.id,
        category: "maintenance",
        description: "Plumbing",
        amount: "200.00",
        expenseDate: new Date(),
        status: "approved",
      },
    });

    // ---- the statement comes from those movements ----
    const generated = await auth(A.token)
      .post("/api/v1/real-estate/owner-statements")
      .send({ ownerId: ownerA.id, periodStart: today, periodEnd: today });
    expect(generated.status).toBe(201);
    const statement = generated.body.data;

    expect(statement.code).toMatch(/^OWS-\d{4}$/);
    expect(statement.grossCollected).toBe("500.00"); // 1000.00 × 50%
    expect(statement.expenses).toBe("100.00"); // 200.00 × 50%
    expect(statement.managementFees).toBe("50.00"); // 10% of the 500.00 it covers
    expect(statement.netPayout).toBe("350.00");
    expect(statement.balanced).toBe(true);
    expect(statement.lineCount).toBe(3);
    expect(typeof statement.netPayout).toBe("string");

    const byType = (type: string) =>
      statement.lines.filter((line: any) => line.type === type).map((line: any) => line.amount);
    expect(byType("rent_collected")).toEqual(["500.00"]);
    expect(byType("expense")).toEqual(["100.00"]);
    expect(byType("management_fee")).toEqual(["50.00"]);
    // the lines add up to the totals, exactly
    expect(byType("rent_collected").length + byType("expense").length + byType("management_fee").length).toBe(3);

    // ---- one statement per owner and period ----
    const again = await auth(A.token)
      .post("/api/v1/real-estate/owner-statements")
      .send({ ownerId: ownerA.id, periodStart: today, periodEnd: today });
    expect(again.status).toBe(409);

    // ---- approve, then pay ----
    const approved = await auth(A.token).post(`/api/v1/real-estate/owner-statements/${statement.id}/approve`);
    expect(approved.status).toBe(201);
    expect(approved.body.data.status).toBe("approved");

    const approveTwice = await auth(A.token).post(`/api/v1/real-estate/owner-statements/${statement.id}/approve`);
    expect(approveTwice.status).toBe(409);

    const paid = await auth(A.token).post(`/api/v1/real-estate/owner-statements/${statement.id}/pay`).send({});
    expect(paid.status).toBe(201);
    expect(paid.body.data.status).toBe("paid");
    expect(paid.body.data.paidAt).toBeTruthy();

    const payouts = await auth(A.token).get("/api/v1/real-estate/owner-payouts");
    expect(payouts.status).toBe(200);
    expect(payouts.body.data.total).toBe(1);
    expect(payouts.body.data.totals.amount).toBe("350.00");
    expect(payouts.body.data.items[0].code).toBe(statement.code);

    // ---- list conventions ----
    const list = await auth(A.token).get("/api/v1/real-estate/owners?q=Owner A&sort=name:asc&limit=10");
    expect(list.status).toBe(200);
    expect(list.body.data.items.length).toBe(1);
    expect(list.body.data.total).toBe(1);
    expect(list.body.data.items[0].totalSharePercent).toBe("50.00");

    const badSort = await auth(A.token).get("/api/v1/real-estate/owners?sort=password:asc");
    expect(badSort.status).toBe(400);
    expect(badSort.body.errors.sort[0]).toContain("not allowed");

    const unknownParam = await auth(A.token).get("/api/v1/real-estate/owners?statuss=active");
    expect(unknownParam.status).toBe(400);
    expect(unknownParam.body.errors.statuss[0]).toContain("unknown parameter");

    // ---- archiving an owner ----
    const archived = await auth(A.token).delete(`/api/v1/real-estate/owners/${ownerC.id}`);
    expect(archived.status).toBe(200);
    expect(archived.body.data.archived).toBe(true);

    const blocked = await auth(A.token).delete(`/api/v1/real-estate/owners/${ownerA.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.errors._form[0]).toContain("management agreements");

    // ---- another tenant sees nothing ----
    const foreignRead = await auth(C.token).get(`/api/v1/real-estate/owners/${ownerA.id}`);
    expect(foreignRead.status).toBe(404);
    const foreignWrite = await auth(C.token)
      .put(`/api/v1/real-estate/units/${unit.id}/ownerships`)
      .send({ ownerships: [{ ownerId: ownerA.id, sharePercent: "100" }] });
    expect(foreignWrite.status).toBe(404);
  });
});
