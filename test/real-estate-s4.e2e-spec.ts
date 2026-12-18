import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, provisionTenant, cleanupTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

const iso = (daysFromNow: number) => new Date(Date.now() + daysFromNow * 86400000).toISOString();

describeSafe("Real Estate S4 — leasing, collection, maintenance (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    // lowercase labels: the harness stores the email as given, login normalizes to lowercase
    A = await provisionTenant(app, prisma, "a", suffix, "real_estate");
    B = await provisionTenant(app, prisma, "b", suffix, "real_estate");
  });

  afterAll(async () => {
    for (const tenant of [A, B]) {
      if (!tenant) continue;
      const cid = tenant.companyId;
      await prisma.remReceipt.deleteMany({ where: { companyId: cid } });
      await prisma.remPayment.deleteMany({ where: { companyId: cid } });
      await prisma.remDeposit.deleteMany({ where: { companyId: cid } });
      await prisma.remInstallment.deleteMany({ where: { companyId: cid } });
      await prisma.remInspection.deleteMany({ where: { companyId: cid } });
      await prisma.remLease.deleteMany({ where: { companyId: cid } });
      await prisma.remMaintenanceRequest.deleteMany({ where: { companyId: cid } });
      await prisma.remExpense.deleteMany({ where: { companyId: cid } });
      await prisma.remLateFeePolicy.deleteMany({ where: { companyId: cid } });
      await prisma.remUnit.deleteMany({ where: { companyId: cid } });
      await prisma.remBuilding.deleteMany({ where: { companyId: cid } });
      await prisma.remProperty.deleteMany({ where: { companyId: cid } });
      await cleanupTenant(prisma, tenant);
    }
    await app.close();
  });

  const auth = (token: string) => {
    const server = () => request(app.getHttpServer());
    const header = { Authorization: `Bearer ${token}` };
    return {
      get: (url: string) => server().get(url).set(header),
      post: (url: string) => server().post(url).set(header),
      patch: (url: string) => server().patch(url).set(header),
      delete: (url: string) => server().delete(url).set(header),
    };
  };

  async function makeUnit(token: string, label: string) {
    const property = await auth(token)
      .post("/api/v1/real-estate/properties")
      .send({ nameEn: `S4 Property ${label}` });
    if (property.status !== 201) console.log("PROP ERR", property.status, JSON.stringify(property.body));
    expect(property.status).toBe(201);
    const unit = await auth(token)
      .post("/api/v1/real-estate/units")
      .send({ propertyId: property.body.data.id, name: `Unit ${label}` });
    if (unit.status !== 201) console.log("UNIT ERR", unit.status, JSON.stringify(unit.body));
    expect(unit.status).toBe(201);
    return { propertyId: property.body.data.id as string, unitId: unit.body.data.id as string };
  }

  async function makeLease(token: string, unitId: string, extra: Record<string, unknown> = {}) {
    const res = await auth(token)
      .post("/api/v1/real-estate/leases")
      .send({
        unitId,
        tenantName: "Tenant One",
        tenantPhone: "+966500000001",
        startDate: iso(0),
        endDate: iso(365),
        annualRent: "120000.00",
        paymentFrequency: "monthly",
        depositAmount: "5000.00",
        ...extra,
      });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  it("creates a lease, activates it, and the schedule adds up to the contract rent to the fils", async () => {
    const { unitId } = await makeUnit(A.token, "life");
    const lease = await makeLease(A.token, unitId, { annualRent: "100000.00" });

    const activated = await auth(A.token).post(`/api/v1/real-estate/leases/${lease.id}/activate`).send({});
    expect(activated.status).toBe(200);
    const data = activated.body.data;
    expect(data.status).toBe("active");
    expect(data.installments.length).toBe(12);

    const sum = data.installments.reduce((total: number, row: any) => total + Number(row.amount), 0);
    expect(sum.toFixed(2)).toBe("100000.00");

    // deposit + unit occupancy are part of the same activation
    const deposits = await auth(A.token).get(`/api/v1/real-estate/deposits?leaseId=${lease.id}`);
    expect(deposits.status).toBe(200);
    expect(deposits.body.data.items[0].amount).toBe("5000.00");
    const unit = await prisma.remUnit.findUnique({ where: { id: unitId } });
    expect(unit?.occupancyStatus).toBe("occupied");

    // pagination envelope + total from the same filter
    const list = await auth(A.token).get("/api/v1/real-estate/leases?limit=5&sort=annualRent:desc");
    expect(list.status).toBe(200);
    expect(list.body.data).toMatchObject({ page: 1, limit: 5 });
    expect(typeof list.body.data.total).toBe("number");
    expect(list.body.data.items.length).toBeGreaterThan(0);

    const badSort = await auth(A.token).get("/api/v1/real-estate/leases?sort=bogus:asc");
    expect(badSort.status).toBe(400);
  });

  it("allows exactly one active lease per unit under concurrent activation", async () => {
    const { unitId } = await makeUnit(A.token, "race");
    const drafts = [];
    for (let index = 0; index < 4; index += 1) {
      drafts.push(await makeLease(A.token, unitId, { tenantName: `Racer ${index}` }));
    }
    const results = await Promise.all(
      drafts.map((draft) => auth(A.token).post(`/api/v1/real-estate/leases/${draft.id}/activate`).send({})),
    );
    const statuses = results.map((res) => res.status).sort();
    expect(statuses.filter((status) => status === 200).length).toBe(1);
    expect(statuses.filter((status) => status === 409).length).toBe(3);
    const active = await prisma.remLease.count({ where: { companyId: A.companyId, unitId, status: "active" } });
    expect(active).toBe(1);
  });

  it("posts partial payments idempotently, refuses overpayment, and reverses instead of editing", async () => {
    const { unitId } = await makeUnit(A.token, "pay");
    const lease = await makeLease(A.token, unitId, { annualRent: "12000.00", paymentFrequency: "monthly" });
    await auth(A.token).post(`/api/v1/real-estate/leases/${lease.id}/activate`).send({});

    const key = `idem-${suffix}-1`;
    const first = await auth(A.token)
      .post("/api/v1/real-estate/payments")
      .send({ leaseId: lease.id, amount: "500.00", method: "cash", idempotencyKey: key });
    expect(first.status).toBe(201);
    expect(first.body.data.receipt.code).toMatch(/^RCP-/);

    const replay = await auth(A.token)
      .post("/api/v1/real-estate/payments")
      .send({ leaseId: lease.id, amount: "500.00", method: "cash", idempotencyKey: key });
    expect(replay.status).toBe(201);
    expect(replay.body.data.id).toBe(first.body.data.id);
    const payments = await prisma.remPayment.count({ where: { companyId: A.companyId, leaseId: lease.id } });
    expect(payments).toBe(1);

    const installments = await auth(A.token).get(`/api/v1/real-estate/installments?leaseId=${lease.id}`);
    const partially = installments.body.data.items.find((row: any) => row.status === "partial");
    expect(partially.paidAmount).toBe("500.00");

    const over = await auth(A.token)
      .post("/api/v1/real-estate/payments")
      .send({ leaseId: lease.id, amount: "999999.00", idempotencyKey: `idem-${suffix}-2` });
    expect(over.status).toBe(400);

    const reversed = await auth(A.token)
      .post(`/api/v1/real-estate/payments/${first.body.data.id}/reverse`)
      .send({ reason: "cheque bounced" });
    expect(reversed.status).toBe(200);
    expect(reversed.body.data.reversal.amount).toBe("-500.00");
    const afterReverse = await auth(A.token).get(`/api/v1/real-estate/installments?leaseId=${lease.id}`);
    expect(afterReverse.body.data.items.every((row: any) => row.paidAmount === "0.00")).toBe(true);

    const twice = await auth(A.token)
      .post(`/api/v1/real-estate/payments/${first.body.data.id}/reverse`)
      .send({ reason: "again" });
    expect(twice.status).toBe(409);
  });

  it("ages arrears into 0-30/31-60/61-90/90+ and computes the late fee on the server", async () => {
    const { unitId } = await makeUnit(A.token, "arrears");
    const lease = await makeLease(A.token, unitId, { annualRent: "1200.00", paymentFrequency: "monthly", depositAmount: "0" });
    await auth(A.token).post(`/api/v1/real-estate/leases/${lease.id}/activate`).send({});

    // rewrite the schedule into four aged, unpaid installments
    await prisma.remInstallment.deleteMany({ where: { leaseId: lease.id } });
    const plan = [
      { sequenceNo: 1, daysAgo: 100, amount: "100.00" },
      { sequenceNo: 2, daysAgo: 70, amount: "100.00" },
      { sequenceNo: 3, daysAgo: 40, amount: "100.00" },
      { sequenceNo: 4, daysAgo: 10, amount: "100.00" },
    ];
    for (const row of plan) {
      await prisma.remInstallment.create({
        data: {
          companyId: A.companyId,
          leaseId: lease.id,
          sequenceNo: row.sequenceNo,
          dueDate: new Date(Date.now() - row.daysAgo * 86400000),
          amount: row.amount,
          status: "pending",
        },
      });
    }

    const policy = await auth(A.token)
      .post("/api/v1/real-estate/late-fee-policies")
      .send({ feeType: "percent", feeValue: "10", graceDays: 5, maxFee: "1000", appliesTo: "installment" });
    expect(policy.status).toBe(201);

    const arrears = await auth(A.token).get("/api/v1/real-estate/arrears?limit=50");
    expect(arrears.status).toBe(200);
    const row = arrears.body.data.items.find((item: any) => item.leaseId === lease.id);
    expect(row).toBeTruthy();
    expect(row.buckets).toEqual({ "0-30": "100.00", "31-60": "100.00", "61-90": "100.00", "90+": "100.00" });
    expect(row.overdueAmount).toBe("400.00");
    expect(row.bucket).toBe("90+");
    // 10% of each of the four 100.00 installments, all past the 5-day grace
    expect(row.lateFeeAmount).toBe("40.00");

    const filtered = await auth(A.token).get("/api/v1/real-estate/arrears?bucket=90%2B");
    expect(filtered.body.data.items.every((item: any) => Number(item.buckets["90+"]) > 0)).toBe(true);

    const fees = await auth(A.token).get(`/api/v1/real-estate/leases/${lease.id}/late-fees`);
    expect(fees.status).toBe(200);
    expect(fees.body.data.totals.overdueAmount).toBe("400.00");
    expect(fees.body.data.totals.lateFeeAmount).toBe("40.00");

    const reminder = await auth(A.token).post("/api/v1/real-estate/collection/reminders").send({ leaseId: lease.id });
    expect(reminder.status).toBe(200);
    expect(reminder.body.data.overdueAmount).toBe("400.00");
  });

  it("runs a maintenance request to completion and books the owner's expense", async () => {
    const { unitId, propertyId } = await makeUnit(A.token, "maint");
    const created = await auth(A.token)
      .post("/api/v1/real-estate/maintenance-requests")
      .send({ unitId, title: "Leaking tap", priority: "high", reportedByName: "Tenant One" });
    expect(created.status).toBe(201);
    const id = created.body.data.id;

    const skipped = await auth(A.token)
      .post(`/api/v1/real-estate/maintenance-requests/${id}/status`)
      .send({ status: "completed" });
    expect(skipped.status).toBe(409);

    expect((await auth(A.token).post(`/api/v1/real-estate/maintenance-requests/${id}/status`).send({ status: "assigned" })).status).toBe(200);
    expect((await auth(A.token).post(`/api/v1/real-estate/maintenance-requests/${id}/status`).send({ status: "in_progress" })).status).toBe(200);
    const completed = await auth(A.token)
      .post(`/api/v1/real-estate/maintenance-requests/${id}/status`)
      .send({ status: "completed", note: "replaced washer", costAmount: "250.00" });
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe("completed");
    expect(completed.body.data.costAmount).toBe("250.00");

    const expenses = await prisma.remExpense.findMany({ where: { companyId: A.companyId, propertyId } });
    expect(expenses.length).toBe(1);
    expect(expenses[0].amount.toFixed(2)).toBe("250.00");
    expect(expenses[0].status).toBe("approved");
  });

  it("keeps tenants isolated", async () => {
    const { unitId } = await makeUnit(A.token, "iso");
    const lease = await makeLease(A.token, unitId);

    const foreignRead = await auth(B.token).get(`/api/v1/real-estate/leases/${lease.id}`);
    expect(foreignRead.status).toBe(404);

    const foreignPay = await auth(B.token)
      .post("/api/v1/real-estate/payments")
      .send({ leaseId: lease.id, amount: "10.00", idempotencyKey: `iso-${suffix}` });
    expect(foreignPay.status).toBe(400);

    const listB = await auth(B.token).get("/api/v1/real-estate/leases");
    expect(listB.status).toBe(200);
    expect(listB.body.data.items.length).toBe(0);
  });
});
