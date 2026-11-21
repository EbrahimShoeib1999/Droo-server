import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";

const UNIQUE = Date.now().toString(36);

describe("Department Tasks (e2e) — Multi-Tenant Isolation & IDOR Security", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let companyAId: string;
  let userAId: string;
  let tokenA: string;

  let companyBId: string;
  let userBId: string;
  let tokenB: string;

  let taskBId: string;
  let sprintBId: string;
  let contractBId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = moduleRef.get(PrismaService);

    // Register Company A
    const emailA = `tasks-sec-a-${UNIQUE}@darrow.test`;
    const resA = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: emailA,
        password: "Password123!",
        name: "User A",
        companyName: `Company A ${UNIQUE}`,
      })
      .expect(201);

    userAId = resA.body.data.id;
    const membershipA = await prisma.companyMembership.findUnique({ where: { userId: userAId } });
    companyAId = membershipA!.companyId;

    const loginResA = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: emailA, password: "Password123!" })
      .expect(200);
    tokenA = loginResA.body.data.accessToken;

    // Register Company B
    const emailB = `tasks-sec-b-${UNIQUE}@darrow.test`;
    const resB = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: emailB,
        password: "Password123!",
        name: "User B",
        companyName: `Company B ${UNIQUE}`,
      })
      .expect(201);

    userBId = resB.body.data.id;
    const membershipB = await prisma.companyMembership.findUnique({ where: { userId: userBId } });
    companyBId = membershipB!.companyId;

    const loginResB = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: emailB, password: "Password123!" })
      .expect(200);
    tokenB = loginResB.body.data.accessToken;

    // Seed data for Company B
    const taskB = await prisma.departmentTask.create({
      data: {
        companyId: companyBId,
        title: "Confidential B Task",
        description: "Company B Secret",
        reporterId: userBId,
      },
    });
    taskBId = taskB.id;

    const sprintB = await prisma.sprint.create({
      data: {
        companyId: companyBId,
        name: "Company B Secret Sprint",
        startDate: new Date(),
        endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    sprintBId = sprintB.id;

    const contractB = await prisma.crmContract.create({
      data: {
        companyId: companyBId,
        title: "Company B Private Contract",
        form: { services: [{ id: "srv-b", name: "B Service" }] },
      },
    });
    contractBId = contractB.id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe("Tenant Isolation Enforcement", () => {
    it("SEC-01: Tenant A cannot read Tenant B's task (returns 404)", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/tasks/${taskBId}`)
        .set("Authorization", `Bearer ${tokenA}`)
        .expect(404);
    });

    it("SEC-02: Tenant A cannot update Tenant B's task (returns 404)", async () => {
      await request(app.getHttpServer())
        .put(`/api/v1/tasks/${taskBId}`)
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ title: "Hacked Title" })
        .expect(404);
    });

    it("SEC-03: Tenant A cannot delete Tenant B's task (returns 404)", async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/tasks/${taskBId}`)
        .set("Authorization", `Bearer ${tokenA}`)
        .expect(404);
    });

    it("SEC-04: Tenant A cannot assign a task to Tenant B's user (rejected with 400)", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/tasks")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({
          title: "Cross Tenant Assignment",
          assigneeId: userBId,
        })
        .expect(400);
    });

    it("SEC-05: Tenant A cannot create a subtask with parentId belonging to Tenant B (rejected with 400)", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/tasks")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({
          title: "Injected Subtask",
          parentId: taskBId,
        })
        .expect(400);
    });

    it("SEC-06: Tenant A cannot link task to Tenant B's sprint (rejected with 400)", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/tasks")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({
          title: "Sprint Injection Task",
          sprintId: sprintBId,
        })
        .expect(400);
    });

    it("SEC-07: Tenant A cannot convert contract belonging to Tenant B (returns 404)", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ contractId: contractBId })
        .expect(404);
    });
  });
});
