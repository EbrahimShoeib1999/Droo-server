import { INestApplication } from "@nestjs/common";
import supertest from "supertest";

/** supertest ships ESM+CJS; under ts-jest the callable sits on `.default`. */
const request: any = (supertest as any).default ?? supertest;
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, cleanupTenant, provisionTenant, Tenant } from "./helpers/e2e-harness.js";

const describeSafe = process.env.NODE_ENV === "production" ? describe.skip : describe;

/**
 * S1 — projects, phases, buildings, floors, units, availability grid.
 * Everything here runs against the real database and the real HTTP stack, so a
 * regression in the tree, the counters, or a state transition fails the build.
 */
describeSafe("Real estate S1 — projects and units (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: Tenant;
  let B: Tenant;
  const suffix = Date.now().toString(36);

  let projectId: string;
  let phaseId: string;
  let buildingId: string;
  let floorId: string;
  let unitIds: string[] = [];

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    A = await provisionTenant(app, prisma, "s1a", suffix, "real_estate");
    B = await provisionTenant(app, prisma, "s1b", suffix, "real_estate");
  });

  afterAll(async () => {
    await cleanupTenant(prisma, A);
    await cleanupTenant(prisma, B);
    await app.close();
  });

  const as = (token: string) => {
    const agent: any = request(app.getHttpServer());
    const auth = (test: any) => test.set("Authorization", `Bearer ${token}`);
    return {
      get: (url: string) => auth(agent.get(url)),
      post: (url: string) => auth(agent.post(url)),
      patch: (url: string) => auth(agent.patch(url)),
      delete: (url: string) => auth(agent.delete(url)),
    };
  };
  const api = () => as(A.token);
  const base = "/api/v1/real-estate";

  it("builds Project > Phase > Building > Floor > Unit and derives the unit parents", async () => {
    const project = await api().post(`${base}/projects`).send({
      nameEn: `Tower ${suffix}`,
      city: "Riyadh",
      budgetAmount: "5000000",
      startDate: "2026-01-01",
    });
    expect(project.status).toBe(201);
    expect(project.body.data.code).toMatch(/^PRJ-/);
    projectId = project.body.data.id;

    const phase = await api().post(`${base}/projects/${projectId}/phases`).send({
      nameEn: "Phase 1",
      budgetAmount: "2000000",
      progressPercent: 50,
    });
    expect(phase.status).toBe(201);
    phaseId = phase.body.data.id;

    const building = await api().post(`${base}/buildings`).send({
      nameEn: "Tower A",
      projectId,
      phaseId,
    });
    expect(building.status).toBe(201);
    buildingId = building.body.data.id;

    const floor = await api().post(`${base}/buildings/${buildingId}/floors`).send({ name: "Ground", level: 0 });
    expect(floor.status).toBe(201);
    floorId = floor.body.data.id;

    const duplicateFloor = await api()
      .post(`${base}/buildings/${buildingId}/floors`)
      .send({ name: "Ground again", level: 0 });
    expect(duplicateFloor.status).toBe(409);
    expect(duplicateFloor.body.errors.level).toBeDefined();

    const bulk = await api().post(`${base}/units/bulk`).send({
      buildingId,
      units: [
        { name: "101", unitType: "apartment", area: 120, askingRent: "4500", floorId, images: ["https://cdn.test/101.jpg"] },
        { name: "102", unitType: "apartment", area: 95, askingRent: "3200", floorId },
        { name: "201", unitType: "penthouse", area: 220, askingRent: "9000" },
      ],
    });
    expect(bulk.status).toBe(201);
    expect(bulk.body.data.created).toBe(3);
    unitIds = bulk.body.data.items.map((unit: any) => unit.id);

    for (const unit of bulk.body.data.items) {
      expect(unit.occupancyStatus).toBe("available");
      expect(unit.projectId).toBe(projectId);
      expect(unit.phaseId).toBe(phaseId);
      expect(unit.propertyId).toBeNull();
    }
    expect(bulk.body.data.items[0].images).toEqual(["https://cdn.test/101.jpg"]);
  });

  it("refuses a duplicate unit code inside one building, and names the row", async () => {
    const single = await api()
      .post(`${base}/units`)
      .send({ buildingId, code: `DUP-${suffix}`, name: "dup" });
    expect(single.status).toBe(201);

    const clash = await api()
      .post(`${base}/units`)
      .send({ buildingId, code: `DUP-${suffix}`, name: "dup again" });
    expect(clash.status).toBe(409);
    expect(clash.body.errors.code).toBeDefined();

    const inBatch = await api().post(`${base}/units/bulk`).send({
      buildingId,
      units: [
        { name: "ok", code: `B-${suffix}-1` },
        { name: "clash", code: `B-${suffix}-1` },
      ],
    });
    expect(inBatch.status).toBe(400);
    expect(inBatch.body.errors["units[1].code"]).toBeDefined();
    // nothing was written: the batch is one transaction
    const count = await prisma.remUnit.count({ where: { companyId: A.companyId, code: `B-${suffix}-1` } });
    expect(count).toBe(0);
  });

  it("aggregates the availability grid on the server", async () => {
    const grid = await api().get(`${base}/availability?projectId=${projectId}`);
    expect(grid.status).toBe(200);
    const data = grid.body.data;
    expect(data.project.id).toBe(projectId);
    expect(data.buildings).toHaveLength(1);
    expect(data.buildings[0].floors).toHaveLength(1);
    expect(data.buildings[0].unassignedUnits).toHaveLength(2);
    expect(data.summary.totalUnits).toBe(4);
    expect(data.summary.byStatus.available).toBe(4);
    expect(data.summary.occupancyRate).toBe(0);

    const unscoped = await api().get(`${base}/availability`);
    expect(unscoped.status).toBe(400);
    expect(unscoped.body.errors.projectId).toBeDefined();
  });

  it("moves unit state only through the workflow, with a 409 for every illegal move", async () => {
    const direct = await api().patch(`${base}/units/${unitIds[0]}`).send({ occupancyStatus: "sold" });
    expect(direct.status).toBe(409);
    expect(direct.body.errors.occupancyStatus).toBeDefined();

    const soldWithoutContract = await api().post(`${base}/units/${unitIds[0]}/status`).send({ status: "sold" });
    expect(soldWithoutContract.status).toBe(409);

    const reserved = await api()
      .post(`${base}/units/${unitIds[0]}/status`)
      .send({ status: "reserved", reason: "buyer viewing" });
    expect(reserved.status).toBe(200);
    expect(reserved.body.data.occupancyStatus).toBe("reserved");

    const illegal = await api().post(`${base}/units/${unitIds[0]}/status`).send({ status: "maintenance" });
    expect(illegal.status).toBe(409);

    const unknown = await api().post(`${base}/units/${unitIds[0]}/status`).send({ status: "bogus" });
    expect(unknown.status).toBe(400);
    expect(unknown.body.errors.status).toBeDefined();

    const hold = await api().post(`${base}/units/${unitIds[1]}/hold`).send({ note: "AC repair" });
    expect(hold.status).toBe(200);
    expect(hold.body.data.occupancyStatus).toBe("maintenance");
    expect(hold.body.data.maintenanceHold).toBe(true);

    const release = await api().post(`${base}/units/${unitIds[1]}/release-hold`).send({});
    expect(release.status).toBe(200);
    expect(release.body.data.occupancyStatus).toBe("available");
    expect(release.body.data.maintenanceHold).toBe(false);
  });

  it("lets exactly one of two concurrent reservations win", async () => {
    const target = unitIds[2];
    const [first, second] = await Promise.all([
      api().post(`${base}/units/${target}/status`).send({ status: "reserved" }),
      api().post(`${base}/units/${target}/status`).send({ status: "reserved" }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);

    const after = await api().get(`${base}/units/${target}`);
    expect(after.body.data.occupancyStatus).toBe("reserved");
  });

  it("the database itself refuses a second active lease on the same unit", async () => {
    const unitId = unitIds[1];
    const make = (code: string) =>
      prisma.remLease.create({
        data: {
          companyId: A.companyId,
          unitId,
          code,
          tenantName: "Tenant",
          status: "active",
          startDate: new Date("2026-12-01"),
          endDate: new Date("2027-11-30"),
          annualRent: "54000",
        },
      });

    const results = await Promise.allSettled([make(`RACE-A-${suffix}`), make(`RACE-B-${suffix}`)]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as any).code).toBe("P2002");

    // With the lease live, the unit cannot be freed by a status change.
    const free = await api().post(`${base}/units/${unitId}/status`).send({ status: "available" });
    expect(free.status).toBe(409);
    expect(free.body.errors._form).toBeDefined();
  });

  it("lists with pagination, an allow-listed sort, and 400 for anything else", async () => {
    const page = await api().get(`${base}/units?buildingId=${buildingId}&limit=2&sort=area:desc&minArea=0`);
    expect(page.status).toBe(200);
    expect(page.body.data.total).toBe(3);
    expect(page.body.data.items).toHaveLength(2);
    expect(page.body.data.items[0].area).toBeGreaterThanOrEqual(page.body.data.items[1].area);
    // the counters follow the same filter as the page, minus the status filter
    expect(page.body.data.summary.totalUnits).toBe(3);

    const badSort = await api().get(`${base}/units?sort=bogus:desc`);
    expect(badSort.status).toBe(400);
    expect(badSort.body.errors.sort).toBeDefined();

    const unknownParam = await api().get(`${base}/units?nope=1`);
    expect(unknownParam.status).toBe(400);

    const filtered = await api().get(`${base}/units?buildingId=${buildingId}&occupancyStatus=reserved`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.items.every((unit: any) => unit.occupancyStatus === "reserved")).toBe(true);
  });

  it("keeps tenants apart", async () => {
    const other = await as(B.token).get(`${base}/units/${unitIds[0]}`);
    expect(other.status).toBe(404);
    const otherList = await as(B.token).get(`${base}/units`);
    expect(otherList.status).toBe(200);
    expect(otherList.body.data.total).toBe(0);
  });

  it("computes progress and budget against the booked cost", async () => {
    await prisma.remExpense.create({
      data: {
        companyId: A.companyId,
        projectId,
        category: "construction",
        description: "Concrete",
        amount: "1250000",
        status: "approved",
      },
    });
    const milestone = await api()
      .post(`${base}/projects/${projectId}/milestones`)
      .send({ name: "Structure", weight: 3, dueDate: "2027-03-01" });
    expect(milestone.status).toBe(201);
    expect(milestone.body.data.overdue).toBe(false);

    const completed = await api().post(`${base}/milestones/${milestone.body.data.id}/complete`);
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe("done");

    const contractor = await api()
      .post(`${base}/projects/${projectId}/contractors`)
      .send({ name: "Al-Bina", contractValue: "1200000" });
    expect(contractor.status).toBe(201);

    const detail = await api().get(`${base}/projects/${projectId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.progress.fromPhases).toBe(50);
    expect(detail.body.data.progress.fromMilestones).toBe(100);
    expect(detail.body.data.budget.actualCost).toBe("1250000");
    expect(detail.body.data.budget.actualCostSource).toBe("expenses");
    expect(detail.body.data.budget.usedPercent).toBe(25);
    expect(detail.body.data.counts.units).toBe(4);

    const blocked = await api().delete(`${base}/projects/${projectId}`);
    expect(blocked.status).toBe(409);
  });
});
