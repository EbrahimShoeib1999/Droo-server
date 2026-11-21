import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";

const UNIQUE = Date.now().toString(36);

describe("Department Tasks & Contract Conversion (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let companyId: string;
  let userId: string;
  let token: string;

  let contractId: string;
  let customerId: string;
  let taskId: string;
  let sprintId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = moduleRef.get(PrismaService);

    // Register Company & User
    const email = `tasks-e2e-${UNIQUE}@darrow.test`;
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email,
        password: "Password123!",
        name: "Tasks E2E User",
        companyName: `Tasks E2E Company ${UNIQUE}`,
      })
      .expect(201);

    userId = res.body.data.id;
    const membership = await prisma.companyMembership.findUnique({ where: { userId } });
    companyId = membership!.companyId;

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: "Password123!" })
      .expect(200);

    token = loginRes.body.data.accessToken;

    // Create a customer for contract reference
    const customer = await prisma.customer.create({
      data: {
        companyId,
        firstName: "Client",
        lastName: "Alpha",
        accountName: "Alpha Client Corp",
      },
    });
    customerId = customer.id;

    // Create a contract with services and subtasks
    const contract = await prisma.crmContract.create({
      data: {
        companyId,
        title: "Software Delivery Agreement",
        status: "final",
        approvalStatus: "approved",
        contactId: customerId,
        form: {
          contractNumber: "AGR-2026-001",
          client: { name: "Alpha Client Corp" },
          services: [
            {
              id: "srv-001",
              name: "Cloud Architecture Design",
              department: "tech",
              estimatedHours: 40,
              durationDays: 14,
              responsibleUserId: userId,
              subtasks: [
                { id: "sub-1", title: "Infrastructure Blueprint", sequenceOrder: 1, estimatedHours: 20 },
                { id: "sub-2", title: "Security Review", sequenceOrder: 2, estimatedHours: 20 },
              ],
            },
          ],
        },
      },
    });
    contractId = contract.id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe("1. Tasks CRUD & History", () => {
    it("POST /api/v1/tasks — should create a new department task", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/tasks")
        .set("Authorization", `Bearer ${token}`)
        .send({
          title: "Setup CI/CD Pipeline",
          description: "Configure GitHub Actions and staging environment",
          priority: "high",
          department: "tech",
          estimatedHours: 10,
          tags: ["devops", "ci"],
        })
        .expect(201);

      expect(res.body.data).toBeDefined();
      expect(res.body.data.title).toBe("Setup CI/CD Pipeline");
      expect(res.body.data.status).toBe("todo");
      expect(res.body.data.priority).toBe("high");
      expect(res.body.data.history).toHaveLength(1);
      expect(res.body.data.history[0].action).toBe("created");

      taskId = res.body.data.id;
    });

    it("GET /api/v1/tasks — should list department tasks with pagination", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/tasks")
        .set("Authorization", `Bearer ${token}`)
        .query({ page: 1, pageSize: 10 })
        .expect(200);

      expect(res.body.data.data).toBeInstanceOf(Array);
      expect(res.body.data.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.total).toBeGreaterThanOrEqual(1);
    });

    it("GET /api/v1/tasks/:id — should retrieve task details", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/tasks/${taskId}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(res.body.data.id).toBe(taskId);
      expect(res.body.data.title).toBe("Setup CI/CD Pipeline");
    });

    it("PUT /api/v1/tasks/:id — should update status and record history", async () => {
      const res = await request(app.getHttpServer())
        .put(`/api/v1/tasks/${taskId}`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          status: "done",
          priority: "urgent",
        })
        .expect(200);

      expect(res.body.data.status).toBe("done");
      expect(res.body.data.priority).toBe("urgent");
      expect(res.body.data.completedAt).toBeDefined();
      expect(res.body.data.history.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("2. Comments & Time Logs", () => {
    it("POST /api/v1/tasks/:taskId/comments — should add a comment", async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/tasks/${taskId}/comments`)
        .set("Authorization", `Bearer ${token}`)
        .send({ content: "Pipeline staging deployment completed successfully." })
        .expect(201);

      expect(res.body.data.content).toBe("Pipeline staging deployment completed successfully.");
      expect(res.body.data.authorId).toBe(userId);
    });

    it("GET /api/v1/tasks/:taskId/comments — should list comments", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/tasks/${taskId}/comments`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(res.body.data).toHaveLength(1);
    });

    it("POST /api/v1/tasks/:id/time-logs — should log billable hours", async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/tasks/${taskId}/time-logs`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          hours: 3,
          minutes: 45,
          description: "Configured workflow runners",
        })
        .expect(201);

      expect(res.body.data.hours).toBe(3);
      expect(res.body.data.minutes).toBe(45);
    });
  });

  describe("3. Sprints Management", () => {
    it("POST /api/v1/sprints — should create a sprint", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/sprints")
        .set("Authorization", `Bearer ${token}`)
        .send({
          name: "Sprint 42 — Core Delivery",
          startDate: new Date().toISOString(),
          endDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          goal: "Ship WP-09 Department Tasks",
        })
        .expect(201);

      expect(res.body.data.name).toBe("Sprint 42 — Core Delivery");
      sprintId = res.body.data.id;
    });

    it("GET /api/v1/sprints — should list sprints", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/sprints")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("4. Contract-to-Task Conversion (Transactional & Idempotent)", () => {
    it("POST /api/v1/tasks/convert-contract — should atomically convert contract services into tasks & subtasks", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${token}`)
        .send({ contractId })
        .expect(201);

      expect(res.body.data.success).toBe(true);
      expect(res.body.data.createdCount).toBe(1);
      expect(res.body.data.tasks).toHaveLength(1);

      const mainTask = res.body.data.tasks[0];
      expect(mainTask.contractId).toBe(contractId);
      expect(mainTask.serviceItemId).toBe("srv-001");
      expect(mainTask.assigneeId).toBe(userId);

      // Verify subtasks were created in database
      const subtasks = await prisma.departmentTask.findMany({
        where: { parentId: mainTask.id },
        orderBy: { sequenceOrder: "asc" },
      });
      expect(subtasks).toHaveLength(2);
      expect(subtasks[0].title).toBe("Infrastructure Blueprint");
      expect(subtasks[0].sequenceOrder).toBe(1);
      expect(subtasks[1].title).toBe("Security Review");
      expect(subtasks[1].sequenceOrder).toBe(2);

      // Verify contract updated
      const updatedContract = await prisma.crmContract.findUnique({ where: { id: contractId } });
      expect(updatedContract?.convertedToTasks).toBe(true);
    });

    it("POST /api/v1/tasks/convert-contract — should be idempotent on retry and avoid duplicates", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/tasks/convert-contract")
        .set("Authorization", `Bearer ${token}`)
        .send({ contractId })
        .expect(201);

      expect(res.body.data.alreadyConverted).toBe(true);
      expect(res.body.data.createdCount).toBe(0);
      expect(res.body.data.tasks).toHaveLength(0);
    });
  });

  describe("5. Soft Deletion", () => {
    it("DELETE /api/v1/tasks/:id — should soft delete the task", async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/tasks/${taskId}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);

      // Subsequent findOne should return 404
      await request(app.getHttpServer())
        .get(`/api/v1/tasks/${taskId}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(404);
    });
  });
});
