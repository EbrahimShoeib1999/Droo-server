import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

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

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

describeSafe("Real Estate S2 — service charges, meters and readings (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  const suffix = Date.now().toString(36);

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
    A = await provisionTenant(app, prisma, "s2s", suffix, "real_estate");
  });

  afterAll(async () => {
    if (A) {
      await cleanupSlice(prisma, A.companyId);
      await cleanupTenant(prisma, A);
    }
    await app.close();
  });

  it("meters a unit, prices its consumption and bills it once", async () => {
    const propertyResponse = await auth(A.token)
      .post("/api/v1/real-estate/properties")
      .send({ nameEn: `Depot ${suffix}` });
    expect({ status: propertyResponse.status, body: propertyResponse.body }).toMatchObject({ status: 201 });
    const property = propertyResponse.body.data;
    const unitResponse = await auth(A.token)
      .post("/api/v1/real-estate/units")
      .send({ propertyId: property.id, name: "12" });
    expect({ status: unitResponse.status, body: unitResponse.body }).toMatchObject({ status: 201 });
    const unit = unitResponse.body.data;

    // ---- a meter on the unit, tariff 0.1800 per kWh ----
    const meterResponse = await auth(A.token)
      .post("/api/v1/real-estate/meters")
      .send({ unitId: unit.id, meterType: "electricity", serialNumber: `M-${suffix}`, unitPrice: "0.1800" });
    expect(meterResponse.status).toBe(201);
    const meter = meterResponse.body.data;
    expect(meter.unitPrice).toBe("0.1800");
    expect(meter.active).toBe(true);

    const duplicateSerial = await auth(A.token)
      .post("/api/v1/real-estate/meters")
      .send({ unitId: unit.id, serialNumber: `M-${suffix}` });
    expect(duplicateSerial.status).toBe(409);

    // ---- first reading: 100.000 kWh ----
    const first = await auth(A.token)
      .post("/api/v1/real-estate/meter-readings")
      .send({ meterId: meter.id, readingDate: daysAgo(10), reading: "100.000" });
    expect(first.status).toBe(201);
    expect(first.body.data.previousReading).toBe("0.000");
    expect(first.body.data.consumption).toBe("100.000");
    expect(first.body.data.amount).toBe("18.00");

    // ---- second reading: 250.500 → 150.500 consumed ----
    const second = await auth(A.token)
      .post("/api/v1/real-estate/meter-readings")
      .send({ meterId: meter.id, readingDate: daysAgo(5), reading: "250.500" });
    expect(second.status).toBe(201);
    expect(second.body.data.previousReading).toBe("100.000");
    expect(second.body.data.consumption).toBe("150.500");
    expect(second.body.data.amount).toBe("27.09"); // 150.5 × 0.18 = 27.09

    // the meter now remembers the newest reading
    const meterAfter = await auth(A.token).get(`/api/v1/real-estate/meters/${meter.id}`);
    expect(meterAfter.body.data.lastReading).toBe("250.500");

    // ---- a reading below the previous one is a 400 that names the field ----
    const backwards = await auth(A.token)
      .post("/api/v1/real-estate/meter-readings")
      .send({ meterId: meter.id, readingDate: daysAgo(1), reading: "200.000" });
    expect(backwards.status).toBe(400);
    expect(backwards.body.errors.reading[0]).toContain("previous reading 250.500");

    // ---- one reading per meter per date ----
    const sameDate = await auth(A.token)
      .post("/api/v1/real-estate/meter-readings")
      .send({ meterId: meter.id, readingDate: daysAgo(5), reading: "260.000" });
    expect(sameDate.status).toBe(409);

    // ---- correcting the newest reading recomputes consumption and amount ----
    const corrected = await auth(A.token)
      .patch(`/api/v1/real-estate/meter-readings/${second.body.data.id}`)
      .send({ reading: "260.500" });
    expect(corrected.status).toBe(200);
    expect(corrected.body.data.consumption).toBe("160.500");
    expect(corrected.body.data.amount).toBe("28.89");

    // ---- an older reading cannot be corrected while a newer one exists ----
    const olderCorrection = await auth(A.token)
      .patch(`/api/v1/real-estate/meter-readings/${first.body.data.id}`)
      .send({ reading: "90.000" });
    expect(olderCorrection.status).toBe(409);
    expect(olderCorrection.body.errors.readingDate[0]).toContain("later reading");

    // ---- billing the reading raises the unit's charge, once ----
    const billed = await auth(A.token).post(`/api/v1/real-estate/meter-readings/${second.body.data.id}/bill`);
    expect(billed.status).toBe(201);
    expect(billed.body.data.billed).toBe(true);
    const chargeId = billed.body.data.chargeId;
    expect(chargeId).toBeTruthy();

    const charge = await auth(A.token).get(`/api/v1/real-estate/service-charges/${chargeId}`);
    expect(charge.status).toBe(200);
    expect(charge.body.data.amount).toBe("28.89");
    expect(charge.body.data.unitId).toBe(unit.id);
    expect(charge.body.data.status).toBe("invoiced");

    const billTwice = await auth(A.token).post(`/api/v1/real-estate/meter-readings/${second.body.data.id}/bill`);
    expect(billTwice.status).toBe(409);

    // a billed reading is frozen
    const correctBilled = await auth(A.token)
      .patch(`/api/v1/real-estate/meter-readings/${second.body.data.id}`)
      .send({ reading: "270.000" });
    expect(correctBilled.status).toBe(409);

    // ---- a raised charge: approve, part-pay, then settle ----
    const raised = await auth(A.token)
      .post("/api/v1/real-estate/service-charges")
      .send({
        unitId: unit.id,
        nameEn: "Building service fee",
        amount: "500.00",
        frequency: "monthly",
        periodStart: daysAgo(30),
        periodEnd: daysAgo(1),
        dueDate: daysAgo(1),
      });
    expect(raised.status).toBe(201);
    expect(raised.body.data.status).toBe("pending");
    expect(raised.body.data.code).toMatch(/^SVC-\d{4}$/);

    const approved = await auth(A.token).post(`/api/v1/real-estate/service-charges/${raised.body.data.id}/approve`);
    expect(approved.body.data.status).toBe("invoiced");

    const partial = await auth(A.token)
      .post(`/api/v1/real-estate/service-charges/${raised.body.data.id}/pay`)
      .send({ amount: "200.00" });
    expect(partial.body.data.paidAmount).toBe("200.00");
    expect(partial.body.data.status).toBe("invoiced");

    const overpay = await auth(A.token)
      .post(`/api/v1/real-estate/service-charges/${raised.body.data.id}/pay`)
      .send({ amount: "400.00" });
    expect(overpay.status).toBe(400);
    expect(overpay.body.errors.amount[0]).toContain("outstanding 300.00");

    const settled = await auth(A.token)
      .post(`/api/v1/real-estate/service-charges/${raised.body.data.id}/pay`)
      .send({});
    expect(settled.body.data.paidAmount).toBe("500.00");
    expect(settled.body.data.status).toBe("paid");

    // ---- server-side totals for the collection screen ----
    const summary = await auth(A.token).get(`/api/v1/real-estate/service-charges/summary?unitId=${unit.id}`);
    expect(summary.status).toBe(200);
    const statuses = summary.body.data.items.map((row: any) => row.status).sort();
    expect(statuses).toEqual(["invoiced", "paid"]);
    expect(summary.body.data.totals.amount).toBe("528.89"); // 28.89 + 500.00
    expect(summary.body.data.totals.paidAmount).toBe("500.00");

    // ---- filters and conventions ----
    const byPeriod = await auth(A.token).get(
      `/api/v1/real-estate/service-charges?unitId=${unit.id}&status=paid&sort=amount:desc`,
    );
    expect(byPeriod.status).toBe(200);
    expect(byPeriod.body.data.total).toBe(1);
    expect(byPeriod.body.data.items[0].amount).toBe("500.00");

    const badSort = await auth(A.token).get("/api/v1/real-estate/service-charges?sort=secret:desc");
    expect(badSort.status).toBe(400);

    const badFrequency = await auth(A.token)
      .post("/api/v1/real-estate/service-charges")
      .send({ unitId: unit.id, nameEn: "Weekly", amount: "10.00", frequency: "weekly" });
    expect(badFrequency.status).toBe(400);
    expect(badFrequency.body.errors.frequency[0]).toContain("allowed:");

    const noTarget = await auth(A.token)
      .post("/api/v1/real-estate/service-charges")
      .send({ nameEn: "Nothing", amount: "10.00" });
    expect(noTarget.status).toBe(400);

    // ---- a deactivated meter takes no readings ----
    const deactivated = await auth(A.token).delete(`/api/v1/real-estate/meters/${meter.id}`);
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.active).toBe(false);

    const afterDeactivate = await auth(A.token)
      .post("/api/v1/real-estate/meter-readings")
      .send({ meterId: meter.id, readingDate: daysAgo(0), reading: "300.000" });
    expect(afterDeactivate.status).toBe(409);
  });
});
