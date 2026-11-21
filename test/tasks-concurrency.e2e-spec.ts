import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";

const RUN_ID = Date.now().toString(36);

describe("Department Tasks - Concurrency & Idempotency Guarantee (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  // Tenant A
  let companyAId: string;
  let userAId: string;
  let tokenA: string;

  // Tenant B
  let companyBId: string;
  let userBId: string;
  let tokenB: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = moduleRef.get(PrismaService);

    // Setup Tenant A
    const emailA = `tenant-a-${RUN_ID}@darrow.test`;
    const regResA = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: emailA,
        password: "Password123!",
        name: "Tenant A Lead",
        companyName: `Tenant A Corp ${RUN_ID}`,
      })
      .expect(201);
    userAId = regResA.body.data.id;
    const memA = await prisma.companyMembership.findUnique({ where: { userId: userAId } });
    companyAId = memA!.companyId;

    const loginA = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: emailA, password: "Password123!" })
      .expect(200);
    tokenA = loginA.body.data.accessToken;

    // Setup Tenant B
    const emailB = `tenant-b-${RUN_ID}@darrow.test`;
    const regResB = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: emailB,
        password: "Password123!",
        name: "Tenant B Lead",
        companyName: `Tenant B Corp ${RUN_ID}`,
      })
      .expect(201);
    userBId = regResB.body.data.id;
    const memB = await prisma.companyMembership.findUnique({ where: { userId: userBId } });
    companyBId = memB!.companyId;

    const loginB = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: emailB, password: "Password123!" })
      .expect(200);
    tokenB = loginB.body.data.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  // Helper to create contract in a given company
  async function createTestContract(companyId: string, services: any[], title = "Test Contract") {
    return prisma.crmContract.create({
      data: {
        companyId,
        title,
        status: "final",
        approvalStatus: "approved",
        form: {
          contractNumber: `CTR-${Date.now().toString(36).toUpperCase()}`,
          client: { name: "Concurrency Test Client" },
          services,
        },
      },
    });
  }

  // ---------------------------------------------------------------------------
  // SCENARIO 1: Two simultaneous requests for the same service item
  // ---------------------------------------------------------------------------
  it("Scenario 1: Two simultaneous requests for the same service item create exactly 1 task (no duplicate)", async () => {
    const serviceId = `srv-duo-${Date.now()}`;
    const contract = await createTestContract(companyAId, [
      {
        id: serviceId,
        name: "Simultaneous Conversion Test",
        department: "tech",
        estimatedHours: 20,
        subtasks: [
          { id: "sub-1", title: "Subtask 1", sequenceOrder: 1, estimatedHours: 10 },
          { id: "sub-2", title: "Subtask 2", sequenceOrder: 2, estimatedHours: 10 },
        ],
      },
    ]);

    // Send 2 simultaneous requests via Promise.all
    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract.id, selectedServiceIds: [serviceId] }),
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract.id, selectedServiceIds: [serviceId] }),
    ]);

    expect([res1.status, res2.status]).toEqual([201, 201]);

    const results = [res1.body.data, res2.body.data];
    const createdResponses = results.filter((r) => r.createdCount === 1);
    const alreadyConvertedResponses = results.filter((r) => r.alreadyConverted === true);

    expect(createdResponses.length).toBe(1);
    expect(alreadyConvertedResponses.length).toBe(1);

    // Verify DB: exactly 1 main task exists for this contract and service item
    const mainTasks = await prisma.departmentTask.findMany({
      where: {
        companyId: companyAId,
        contractId: contract.id,
        serviceItemId: serviceId,
        parentId: null,
      },
    });
    expect(mainTasks.length).toBe(1);

    // Verify subtasks: exactly 2 subtasks exist linked to that single main task
    const subtasks = await prisma.departmentTask.findMany({
      where: {
        companyId: companyAId,
        contractId: contract.id,
        serviceItemId: serviceId,
        parentId: mainTasks[0].id,
      },
    });
    expect(subtasks.length).toBe(2);
  });

  // ---------------------------------------------------------------------------
  // SCENARIO 2: Multiple simultaneous requests (5 concurrent requests)
  // ---------------------------------------------------------------------------
  it("Scenario 2: Multiple simultaneous requests (5 concurrent) result in exactly 1 task creation and 4 idempotent responses", async () => {
    const serviceId = `srv-multi-${Date.now()}`;
    const contract = await createTestContract(companyAId, [
      {
        id: serviceId,
        name: "Heavy Concurrency Burst",
        department: "marketing",
        estimatedHours: 15,
        subtasks: [{ id: "sub-burst", title: "Burst Subtask", sequenceOrder: 1, estimatedHours: 5 }],
      },
    ]);

    const promises = Array.from({ length: 5 }).map(() =>
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract.id, selectedServiceIds: [serviceId] })
    );

    const responses = await Promise.all(promises);

    for (const res of responses) {
      expect(res.status).toBe(201);
    }

    const created = responses.filter((r) => r.body.data.createdCount === 1);
    const idempotent = responses.filter((r) => r.body.data.alreadyConverted === true && r.body.data.createdCount === 0);

    expect(created.length).toBe(1);
    expect(idempotent.length).toBe(4);

    const dbTasks = await prisma.departmentTask.findMany({
      where: {
        companyId: companyAId,
        contractId: contract.id,
        serviceItemId: serviceId,
        parentId: null,
      },
    });
    expect(dbTasks.length).toBe(1);
  });

  // ---------------------------------------------------------------------------
  // SCENARIO 3: Retry after successful conversion
  // ---------------------------------------------------------------------------
  it("Scenario 3: Retry after successful conversion cleanly returns alreadyConverted with 0 tasks created", async () => {
    const serviceId = `srv-retry-success-${Date.now()}`;
    const contract = await createTestContract(companyAId, [
      {
        id: serviceId,
        name: "Sequential Retry Service",
        department: "sales",
        estimatedHours: 8,
      },
    ]);

    // Initial conversion
    const firstRes = await request(app.getHttpServer())
      .post("/api/v1/tasks/convert-contract")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ contractId: contract.id, selectedServiceIds: [serviceId] })
      .expect(201);

    expect(firstRes.body.data.createdCount).toBe(1);

    // Subsequent retry
    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/tasks/convert-contract")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ contractId: contract.id, selectedServiceIds: [serviceId] })
      .expect(201);

    expect(retryRes.body.data.alreadyConverted).toBe(true);
    expect(retryRes.body.data.createdCount).toBe(0);
    expect(retryRes.body.data.tasks).toEqual([]);

    // DB has strictly 1 task
    const totalTasks = await prisma.departmentTask.count({
      where: { companyId: companyAId, contractId: contract.id, serviceItemId: serviceId },
    });
    expect(totalTasks).toBe(1);
  });

  // ---------------------------------------------------------------------------
  // SCENARIO 4: Retry after transaction rollback
  // ---------------------------------------------------------------------------
  it("Scenario 4: Retry after transaction rollback cleanly succeeds and creates the task", async () => {
    const serviceId = `srv-rollback-${Date.now()}`;
    const fakeUserId = "usr-non-existent-99999";

    // Contract with an invalid responsibleUserId that triggers BadRequestException inside validation
    const contract = await createTestContract(companyAId, [
      {
        id: serviceId,
        name: "Rollback Test Service",
        department: "operations",
        estimatedHours: 12,
        responsibleUserId: fakeUserId,
      },
    ]);

    // First attempt fails due to cross-company / non-existent user validation
    const failRes = await request(app.getHttpServer())
      .post("/api/v1/tasks/convert-contract")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ contractId: contract.id, selectedServiceIds: [serviceId] })
      .expect(400);

    const errorMessage = typeof failRes.body.message === "string"
      ? failRes.body.message
      : JSON.stringify(failRes.body);
    expect(errorMessage).toContain("does not belong to this company");

    // Verify DB: zero tasks were created (clean rollback)
    const countBefore = await prisma.departmentTask.count({
      where: { companyId: companyAId, contractId: contract.id },
    });
    expect(countBefore).toBe(0);

    // Update contract to fix the responsible user
    await prisma.crmContract.update({
      where: { id: contract.id },
      data: {
        form: {
          contractNumber: "CTR-FIXED",
          services: [
            {
              id: serviceId,
              name: "Rollback Test Service",
              department: "operations",
              estimatedHours: 12,
              responsibleUserId: userAId, // valid user
            },
          ],
        },
      },
    });

    // Retry succeeds
    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/tasks/convert-contract")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ contractId: contract.id, selectedServiceIds: [serviceId] })
      .expect(201);

    expect(retryRes.body.data.createdCount).toBe(1);

    const countAfter = await prisma.departmentTask.count({
      where: { companyId: companyAId, contractId: contract.id, serviceItemId: serviceId },
    });
    expect(countAfter).toBe(1);
  });

  // ---------------------------------------------------------------------------
  // SCENARIO 5: Different service items in the same contract
  // ---------------------------------------------------------------------------
  it("Scenario 5: Concurrent requests for different service items in the same contract both succeed without conflicts", async () => {
    const serviceA = `srv-diff-a-${Date.now()}`;
    const serviceB = `srv-diff-b-${Date.now()}`;

    const contract = await createTestContract(companyAId, [
      { id: serviceA, name: "Frontend Development", department: "tech", estimatedHours: 30 },
      { id: serviceB, name: "Backend Development", department: "tech", estimatedHours: 40 },
    ]);

    // Request A targets serviceA, Request B targets serviceB concurrently
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract.id, selectedServiceIds: [serviceA] }),
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract.id, selectedServiceIds: [serviceB] }),
    ]);

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);

    expect(resA.body.data.createdCount).toBe(1);
    expect(resB.body.data.createdCount).toBe(1);

    // Verify DB has both tasks created
    const taskA = await prisma.departmentTask.findFirst({
      where: { companyId: companyAId, contractId: contract.id, serviceItemId: serviceA, parentId: null },
    });
    const taskB = await prisma.departmentTask.findFirst({
      where: { companyId: companyAId, contractId: contract.id, serviceItemId: serviceB, parentId: null },
    });

    expect(taskA).toBeTruthy();
    expect(taskB).toBeTruthy();
    expect(taskA!.id).not.toBe(taskB!.id);
  });

  // ---------------------------------------------------------------------------
  // SCENARIO 6: Different contracts in parallel
  // ---------------------------------------------------------------------------
  it("Scenario 6: Concurrent requests for different contracts proceed independently without blocking or deadlocking", async () => {
    const srv1 = `srv-c1-${Date.now()}`;
    const srv2 = `srv-c2-${Date.now()}`;

    const [contract1, contract2] = await Promise.all([
      createTestContract(companyAId, [{ id: srv1, name: "Contract 1 Service", department: "legal" }]),
      createTestContract(companyAId, [{ id: srv2, name: "Contract 2 Service", department: "hr" }]),
    ]);

    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract1.id }),
      request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contract2.id }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    expect(res1.body.data.createdCount).toBe(1);
    expect(res2.body.data.createdCount).toBe(1);
  });

  // ---------------------------------------------------------------------------
  // SCENARIO 7: Cross-tenant conversion attempts
  // ---------------------------------------------------------------------------
  it("Scenario 7: Cross-tenant conversion attempt is rejected with 404 CONTRACT_NOT_FOUND", async () => {
    const srvCross = `srv-cross-${Date.now()}`;
    // Contract belongs to Tenant A
    const contractA = await createTestContract(companyAId, [
      { id: srvCross, name: "Confidential Tenant A Contract", department: "executive" },
    ]);

    // Tenant B attempts to convert Tenant A's contract
    const crossRes = await request(app.getHttpServer())
      .post("/api/v1/tasks/convert-contract")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ contractId: contractA.id })
      .expect(404);

    const errorBody = crossRes.body;
    expect(
      errorBody.code === "CONTRACT_NOT_FOUND" ||
      errorBody.message?.includes("Contract not found") ||
      (typeof errorBody.message === "object" && errorBody.message?.code === "CONTRACT_NOT_FOUND")
    ).toBe(true);

    // Verify Tenant A's contract was NOT converted
    const contractCheck = await prisma.crmContract.findUnique({ where: { id: contractA.id } });
    expect(contractCheck!.convertedToTasks).toBe(false);

    // Verify 0 tasks exist for this contract in either tenant
    const tasksCount = await prisma.departmentTask.count({
      where: { contractId: contractA.id },
    });
    expect(tasksCount).toBe(0);
  });
});
