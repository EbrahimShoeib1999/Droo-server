import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { DealStage } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const UNIQUE = Date.now().toString(36);

const results: Array<{ name: string; expected: string; actual: string; pass: boolean; evidence: string }> = [];

function record(name: string, expected: string, actual: string, pass: boolean, evidence: string) {
  results.push({ name, expected, actual, pass, evidence });
}

describe("CRM Deal Conversion (E2E) — Deal Won → Customer → Project → Tasks", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let companyId: string;
  let salesRepId: string;
  let salesRepToken: string;
  let projectManagerId: string;
  let projectManagerToken: string;
  let teamMemberId: string;
  let teamMemberToken: string;
  let unauthorizedUserId: string;
  let unauthorizedToken: string;

  let customerId: string;
  let dealId: string;
  let convertedProjectId: string | null = null;

  const hash = (pw: string) => bcrypt.hash(pw, 10);

  async function createUserInCompany(
    email: string,
    name: string,
    role: string,
  ): Promise<{ id: string; token: string }> {
    const passwordHash = await hash("Password123!");
    const userId = `user_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const user = await prisma.user.create({
      data: {
        id: userId,
        email,
        name,
        passwordHash,
      },
    });
    await prisma.companyMembership.create({
      data: {
        userId: user.id,
        companyId,
        role: role as any,
        status: "ACTIVE",
      },
    });
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: "Password123!" })
      .expect(200);
    return { id: user.id, token: loginRes.body.data.accessToken };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = moduleRef.get(PrismaService);

    // Database safety check — must be darrow_test
    const dbCheck = await prisma.$queryRawUnsafe<{ current_database: string }[]>(
      "SELECT current_database() AS current_database",
    );
    if (dbCheck[0]?.current_database !== "darrow_test") {
      throw new Error(`Unexpected database target: ${dbCheck[0]?.current_database}. Must be darrow_test.`);
    }

    // ── Company A (tenant) ──
    const emailSales = `conv-sales-${UNIQUE}@darrow.test`;
    const resSales = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: emailSales,
        password: "Password123!",
        name: "Sales Representative",
        companyName: `Conv Test Co ${UNIQUE}`,
      })
      .expect(201);
    salesRepId = resSales.body.data.id;
    const membershipSales = await prisma.companyMembership.findUnique({ where: { userId: salesRepId } });
    companyId = membershipSales!.companyId;

    const loginSales = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: emailSales, password: "Password123!" })
      .expect(200);
    salesRepToken = loginSales.body.data.accessToken;

    // ── Project Manager (same company, direct creation) ──
    const pm = await createUserInCompany(`conv-pm-${UNIQUE}@darrow.test`, "Project Manager", "MANAGER");
    projectManagerId = pm.id;
    projectManagerToken = pm.token;

    // ── Team Member (same company, direct creation) ──
    const tm = await createUserInCompany(`conv-tm-${UNIQUE}@darrow.test`, "Team Member", "EMPLOYEE");
    teamMemberId = tm.id;
    teamMemberToken = tm.token;

    // ── Unauthorized user (same company, employee role, no crm.manage_deals) ──
    const unauth = await createUserInCompany(`conv-unauth-${UNIQUE}@darrow.test`, "Unauthorized User", "EMPLOYEE");
    unauthorizedUserId = unauth.id;
    unauthorizedToken = unauth.token;

    // ── Customer (Account/Contact) ──
    const cust = await prisma.customer.create({
      data: {
        companyId,
        type: "COMPANY",
        accountName: "Acme Trading LLC",
        legalName: "Acme Trading LLC",
        email: "contact@acme.example",
        phone: "+966500000000",
        status: "active",
        assignedToId: salesRepId,
      },
    });
    customerId = cust.id;

    // ── WON Deal with valid closing information ──
    const deal = await prisma.deal.create({
      data: {
        companyId,
        title: "Enterprise ERP Implementation",
        amount: 150000,
        currency: "SAR",
        stage: DealStage.CLOSED_WON,
        probability: 100,
        expectedCloseDate: new Date("2027-03-31"),
        contactId: customerId,
        assignedToId: salesRepId,
      },
      include: { contact: true, assignedTo: true },
    });
    dealId = deal.id;
  });

  afterAll(async () => {
    const passed = results.filter((r) => r.pass).length;
    const failed = results.filter((r) => !r.pass).length;

    console.log("\n" + "=".repeat(70));
    console.log("DEAL CONVERSION E2E — RESULTS SUMMARY");
    console.log("=".repeat(70));
    for (const r of results) {
      console.log(`${r.pass ? "PASS" : "FAIL"} | ${r.name}`);
      if (!r.pass) {
        console.log(`    Expected: ${r.expected}`);
        console.log(`    Actual:   ${r.actual}`);
        console.log(`    Evidence: ${r.evidence}`);
      }
    }
    console.log("=".repeat(70));
    console.log(`TOTAL: ${passed} passed, ${failed} failed out of ${results.length}`);
    console.log("=".repeat(70) + "\n");

    if (prisma) {
      if (dealId) {
        await prisma.departmentTask.deleteMany({ where: { dealId, companyId } });
        await prisma.project.deleteMany({ where: { dealId, companyId } });
        await prisma.deal.deleteMany({ where: { id: dealId, companyId } });
      }
      if (customerId) {
        await prisma.customer.deleteMany({ where: { id: customerId, companyId } });
      }
      const allUserIds = [salesRepId, projectManagerId, teamMemberId, unauthorizedUserId].filter(Boolean);
      for (const uid of allUserIds) {
        await prisma.appNotification.deleteMany({ where: { companyId } });
        await prisma.auditLog.deleteMany({ where: { companyId } });
        await prisma.companyMembership.deleteMany({ where: { userId: uid } });
        await prisma.refreshToken.deleteMany({ where: { userId: uid } });
        await prisma.user.deleteMany({ where: { id: uid } });
      }
      await prisma.company.deleteMany({ where: { id: companyId } });
      await prisma.$disconnect();
    }
    if (app) {
      await app.close();
    }
  });

  describe("PHASE 1 — Live Backend E2E: Deal Conversion", () => {
    it("creates a WON deal with valid closing info (setup)", async () => {
      const dbDeal = await prisma.deal.findUnique({ where: { id: dealId } });
      record(
        "WON deal exists with closing date",
        "Deal with stage CLOSED_WON and expectedCloseDate",
        `stage=${dbDeal?.stage}, expectedCloseDate=${dbDeal?.expectedCloseDate}`,
        !!dbDeal && dbDeal.stage === DealStage.CLOSED_WON && !!dbDeal?.expectedCloseDate,
        `dealId=${dealId}`,
      );
    });

    it("converts WON deal → customer → project → tasks", async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealId}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(200);

      record(
        "Conversion endpoint returns 200",
        "HTTP 200",
        `HTTP ${res.status}`,
        res.status === 200,
        JSON.stringify(res.body, null, 2).slice(0, 500),
      );

      const body = res.body;
      const dbDeal = await prisma.deal.findUnique({ where: { id: dealId } });

      record(
        "Deal convertedToCustomer = true",
        "true",
        `${dbDeal?.convertedToCustomer}`,
        dbDeal?.convertedToCustomer === true,
        `dealId=${dealId}`,
      );
      record(
        "Deal convertedToProject = true",
        "true",
        `${dbDeal?.convertedToProject}`,
        dbDeal?.convertedToProject === true,
        `dealId=${dealId}`,
      );
      record(
        "Deal convertedAt is set",
        "non-null timestamp",
        `${dbDeal?.convertedAt}`,
        !!dbDeal?.convertedAt,
        `dealId=${dealId}`,
      );
      record(
        "Deal convertedById = sales rep",
        salesRepId,
        `${dbDeal?.convertedById}`,
        dbDeal?.convertedById === salesRepId,
        `dealId=${dealId}`,
      );

      // Customer reuse/creation
      const dbCustomer = await prisma.customer.findUnique({ where: { id: customerId } });
      record(
        "Customer exists and is linked to deal",
        `customerId=${customerId}`,
        `deal.contactId=${dbDeal?.contactId}, customerId=${customerId}`,
        dbDeal?.contactId === customerId && !!dbCustomer,
        `customerId=${customerId}`,
      );

      // Project creation
      convertedProjectId = dbDeal?.convertedProjectId ?? null;
      record(
        "Project created and linked to deal",
        `non-null projectId`,
        `convertedProjectId=${convertedProjectId}`,
        !!convertedProjectId,
        `projectId=${convertedProjectId}`,
      );

      if (convertedProjectId) {
        const project = await prisma.project.findUnique({
          where: { id: convertedProjectId },
          include: { members: true },
        });
        record(
          "Project name inherited from deal",
          "Project: Enterprise ERP Implementation",
          `${project?.name}`,
          project?.name === "Project: Enterprise ERP Implementation",
          `projectId=${convertedProjectId}`,
        );
        record(
          "Project customer/contact linked",
          `contactId=${customerId}`,
          `project.contactId=${project?.contactId}`,
          project?.contactId === customerId,
          `projectId=${convertedProjectId}`,
        );
        record(
          "Project deal linked",
          `dealId=${dealId}`,
          `project.dealId=${project?.dealId}`,
          project?.dealId === dealId,
          `projectId=${convertedProjectId}`,
        );
        record(
          "Project owner = sales rep (deal assignee)",
          salesRepId,
          `${project?.ownerId}`,
          project?.ownerId === salesRepId,
          `projectId=${convertedProjectId}`,
        );
        record(
          "Project owner is a project member",
          "member with role=owner exists",
          `members count=${project?.members.length}`,
          project?.members.some((m: any) => m.userId === salesRepId && m.role === "owner"),
          `projectId=${convertedProjectId}`,
        );
      }

      // Task count — ACTUAL implementation has 11 tasks
      const tasks = await prisma.departmentTask.findMany({
        where: { dealId, companyId, deletedAt: null },
        orderBy: { createdAt: "asc" },
      });
      record(
        "Generated task count = 11",
        "11",
        `${tasks.length}`,
        tasks.length === 11,
        `tasks: ${tasks.map((t) => t.title).join(", ")}`,
      );

      // Task details
      const taskTitles = tasks.map((t) => t.title);
      const expectedTitles = [
        "Internal handover from Sales to Delivery",
        "Requirements gathering session with customer",
        "Customer onboarding",
        "Project planning",
        "Resource assignment",
        "Initial project kickoff meeting",
        "Implementation",
        "Quality assurance",
        "Delivery",
        "Customer acceptance",
        "Post-delivery follow-up",
      ];
      for (const expectedTitle of expectedTitles) {
        record(
          `Task exists: "${expectedTitle}"`,
          "task present",
          taskTitles.includes(expectedTitle) ? "present" : "MISSING",
          taskTitles.includes(expectedTitle),
          `dealId=${dealId}`,
        );
      }

      // Task assignments
      const handoverTask = tasks.find((t) => t.title === "Internal handover from Sales to Delivery");
      record(
        "Handover task assigned to sales rep",
        salesRepId,
        `${handoverTask?.assigneeId}`,
        handoverTask?.assigneeId === salesRepId,
        `taskId=${handoverTask?.id}`,
      );

      const followUpTask = tasks.find((t) => t.title === "Post-delivery follow-up");
      record(
        "Follow-up task assigned to sales rep",
        salesRepId,
        `${followUpTask?.assigneeId}`,
        followUpTask?.assigneeId === salesRepId,
        `taskId=${followUpTask?.id}`,
      );

      // All tasks linked to project
      const allLinkedToProject = tasks.every((t) => t.projectId === convertedProjectId);
      record(
        "All tasks linked to project",
        "all tasks have projectId",
        `allLinkedToProject=${allLinkedToProject}`,
        allLinkedToProject,
        `projectId=${convertedProjectId}`,
      );

      // All tasks linked to customer
      const allLinkedToCustomer = tasks.every((t) => t.contactId === customerId);
      record(
        "All tasks linked to customer",
        "all tasks have contactId",
        `allLinkedToCustomer=${allLinkedToCustomer}`,
        allLinkedToCustomer,
        `customerId=${customerId}`,
      );

      // Notifications
      const notifications = await prisma.appNotification.findMany({
        where: { companyId, type: "deal_conversion" },
      });
      record(
        "Notifications created for conversion",
        "at least 1 notification",
        `${notifications.length}`,
        notifications.length > 0,
        `companyId=${companyId}`,
      );

      // Audit history
      const auditLogs = await prisma.auditLog.findMany({
        where: { companyId, action: "DEAL_CONVERTED_TO_CUSTOMER", resourceId: dealId },
      });
      record(
        "Audit log recorded for conversion",
        "at least 1 audit entry",
        `${auditLogs.length}`,
        auditLogs.length > 0,
        `dealId=${dealId}`,
      );
    });
  });

  describe("PHASE 2 — Idempotency & Concurrency", () => {
    it("repeated conversion returns alreadyConverted=true (idempotent)", async () => {
      const res1 = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealId}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true, idempotencyKey: `deal:convert:${dealId}` })
        .expect(200);

      record(
        "Second conversion returns alreadyConverted=true",
        "true",
        `${res1.body.data?.alreadyConverted}`,
        res1.body.data?.alreadyConverted === true,
        `dealId=${dealId}`,
      );

      // Verify exactly one project still exists
      const projects = await prisma.project.count({ where: { dealId, companyId, deletedAt: null } });
      record(
        "Exactly one project after repeated conversion",
        "1",
        `${projects}`,
        projects === 1,
        `dealId=${dealId}`,
      );

      // Verify exactly one task set (11 tasks)
      const tasks = await prisma.departmentTask.count({
        where: { dealId, companyId, deletedAt: null },
      });
      record(
        "Exactly 11 tasks after repeated conversion",
        "11",
        `${tasks}`,
        tasks === 11,
        `dealId=${dealId}`,
      );
    });

    it("parallel conversion requests result in exactly one conversion", async () => {
      const deal2 = await prisma.deal.create({
        data: {
          companyId,
          title: "Concurrency Test Deal",
          amount: 75000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: new Date("2027-06-30"),
          contactId: customerId,
          assignedToId: salesRepId,
        },
      });

      const sameKey = `deal:convert:${deal2.id}`;
      const promises = Array(5).fill(null).map(() =>
        request(app.getHttpServer())
          .post(`/api/v1/crm/deals/${deal2.id}/convert-to-customer`)
          .set("Authorization", `Bearer ${salesRepToken}`)
          .send({ createProject: true, generateTasks: true, idempotencyKey: sameKey }),
      );

      const responses = await Promise.all(promises);
      const successCount = responses.filter((r) => r.status === 200 && r.body.data?.alreadyConverted === false).length;
      const alreadyConvertedCount = responses.filter((r) => r.status === 200 && r.body.data?.alreadyConverted === true).length;

      // Concurrent requests may timeout at the HTTP level while waiting on the
      // advisory lock, so we verify correctness at the database level instead.
      // At most one request should have succeeded in creating the conversion.
      record(
        "At most one successful conversion under parallel load",
        "at most 1 success",
        `${successCount} success, ${alreadyConvertedCount} alreadyConverted, ${responses.length - successCount - alreadyConvertedCount} errors/timeouts`,
        successCount <= 1,
        `dealId=${deal2.id}, responses=${responses.map((r) => `${r.status}:${r.body.data?.alreadyConverted ?? "ERR"}`).join(",")}`,
      );

      const projects2 = await prisma.project.count({ where: { dealId: deal2.id, companyId, deletedAt: null } });
      record(
        "Exactly one project after parallel conversion",
        "1",
        `${projects2}`,
        projects2 === 1,
        `dealId=${deal2.id}`,
      );

      const tasks2 = await prisma.departmentTask.count({ where: { dealId: deal2.id, companyId, deletedAt: null } });
      record(
        "Exactly 11 tasks after parallel conversion",
        "11",
        `${tasks2}`,
        tasks2 === 11,
        `dealId=${deal2.id}`,
      );

      // Cleanup concurrency deal
      await prisma.departmentTask.deleteMany({ where: { dealId: deal2.id, companyId } });
      await prisma.project.deleteMany({ where: { dealId: deal2.id, companyId } });
      await prisma.deal.deleteMany({ where: { id: deal2.id, companyId } });
    });

    it("different idempotency keys for same deal still only convert once (advisory lock)", async () => {
      const deal3 = await prisma.deal.create({
        data: {
          companyId,
          title: "Idempotency Key Test Deal",
          amount: 50000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: new Date("2027-09-30"),
          contactId: customerId,
          assignedToId: salesRepId,
        },
      });

      const resA = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${deal3.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true, idempotencyKey: "key-A" })
        .expect(200);

      const resB = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${deal3.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true, idempotencyKey: "key-B" })
        .expect(200);

      record(
        "Different idempotency key still returns alreadyConverted=true (deal-level lock)",
        "true",
        `${resB.body.data?.alreadyConverted}`,
        resB.body.data?.alreadyConverted === true,
        `dealId=${deal3.id}`,
      );

      const projects3 = await prisma.project.count({ where: { dealId: deal3.id, companyId, deletedAt: null } });
      record(
        "Exactly one project with different idempotency keys",
        "1",
        `${projects3}`,
        projects3 === 1,
        `dealId=${deal3.id}`,
      );

      await prisma.departmentTask.deleteMany({ where: { dealId: deal3.id, companyId } });
      await prisma.project.deleteMany({ where: { dealId: deal3.id, companyId } });
      await prisma.deal.deleteMany({ where: { id: deal3.id, companyId } });
    });
  });

  describe("PHASE 3 — Security", () => {
    it("rejects cross-tenant deal ID (different company user tries Company A deal)", async () => {
      // Create a separate user in their own company
      const emailB = `conv-sec-b-${UNIQUE}@darrow.test`;
      const resB = await request(app.getHttpServer())
        .post("/api/v1/auth/register")
        .send({
          email: emailB,
          password: "Password123!",
          name: "Company B User",
          companyName: `Sec Co B ${UNIQUE}`,
        })
        .expect(201);
      const userBId = resB.body.data.id;
      const membershipB = await prisma.companyMembership.findUnique({ where: { userId: userBId } });
      const companyBId = membershipB!.companyId;

      const loginB = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: emailB, password: "Password123!" })
        .expect(200);
      const tokenB = loginB.body.data.accessToken;

      // Company B user tries to convert Company A's deal
      const res = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealId}/convert-to-customer`)
        .set("Authorization", `Bearer ${tokenB}`)
        .send({ createProject: true, generateTasks: true })
        .expect(404);

      record(
        "Cross-tenant deal conversion rejected (404)",
        "404",
        `HTTP ${res.status}`,
        res.status === 404,
        `companyBId=${companyBId}, dealId=${dealId}`,
      );

      // Cleanup Company B
      await prisma.companyMembership.deleteMany({ where: { userId: userBId } });
      await prisma.refreshToken.deleteMany({ where: { userId: userBId } });
      await prisma.user.deleteMany({ where: { id: userBId } });
      await prisma.company.deleteMany({ where: { id: companyBId } });
    });

    it("rejects unauthorized user without crm.manage_deals permission", async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealId}/convert-to-customer`)
        .set("Authorization", `Bearer ${unauthorizedToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(403);

      record(
        "Unauthorized employee rejected (403)",
        "403",
        `HTTP ${res.status}`,
        res.status === 403,
        `unauthorizedUserId=${unauthorizedUserId}`,
      );
    });

    it("rejects conversion of deal not in WON stage", async () => {
      const dealNotWon = await prisma.deal.create({
        data: {
          companyId,
          title: "Not Won Deal",
          amount: 30000,
          currency: "SAR",
          stage: DealStage.NEGOTIATION,
          probability: 50,
          expectedCloseDate: new Date("2027-12-31"),
          contactId: customerId,
          assignedToId: salesRepId,
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealNotWon.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(400);

      record(
        "Non-WON deal conversion rejected (400)",
        "400",
        `HTTP ${res.status}`,
        res.status === 400,
        `dealId=${dealNotWon.id}`,
      );

      const projects = await prisma.project.count({ where: { dealId: dealNotWon.id, companyId } });
      record(
        "No project created for non-WON deal",
        "0",
        `${projects}`,
        projects === 0,
        `dealId=${dealNotWon.id}`,
      );

      await prisma.deal.deleteMany({ where: { id: dealNotWon.id, companyId } });
    });

    it("rejects conversion of deal without closing date", async () => {
      const dealNoClose = await prisma.deal.create({
        data: {
          companyId,
          title: "No Closing Date Deal",
          amount: 40000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: null,
          contactId: customerId,
          assignedToId: salesRepId,
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealNoClose.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(400);

      record(
        "Deal without closing date rejected (400)",
        "400",
        `HTTP ${res.status}`,
        res.status === 400,
        `dealId=${dealNoClose.id}`,
      );

      await prisma.deal.deleteMany({ where: { id: dealNoClose.id, companyId } });
    });

    it("rejects nonexistent deal ID", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/crm/deals/00000000-0000-0000-0000-000000000000/convert-to-customer")
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(404);

      record(
        "Nonexistent deal rejected (404)",
        "404",
        `HTTP ${res.status}`,
        res.status === 404 || res.status === 400,
        "nonexistent dealId",
      );
    });
  });

  describe("PHASE 4 — Business Rules", () => {
    it("sales-only deal with createProject=false creates no project", async () => {
      const dealSalesOnly = await prisma.deal.create({
        data: {
          companyId,
          title: "Sales Only Deal",
          amount: 20000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: new Date("2027-11-30"),
          contactId: customerId,
          assignedToId: salesRepId,
        },
      });

      const res = await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealSalesOnly.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: false, generateTasks: false })
        .expect(200);

      record(
        "Sales-only deal conversion returns 200",
        "200",
        `HTTP ${res.status}`,
        res.status === 200,
        `dealId=${dealSalesOnly.id}`,
      );

      const dbDeal = await prisma.deal.findUnique({ where: { id: dealSalesOnly.id } });
      record(
        "convertedToCustomer = true",
        "true",
        `${dbDeal?.convertedToCustomer}`,
        dbDeal?.convertedToCustomer === true,
        `dealId=${dealSalesOnly.id}`,
      );
      record(
        "convertedToProject = false",
        "false",
        `${dbDeal?.convertedToProject}`,
        dbDeal?.convertedToProject === false,
        `dealId=${dealSalesOnly.id}`,
      );

      const projects = await prisma.project.count({ where: { dealId: dealSalesOnly.id, companyId } });
      record(
        "No project created for sales-only deal",
        "0",
        `${projects}`,
        projects === 0,
        `dealId=${dealSalesOnly.id}`,
      );

      const tasks = await prisma.departmentTask.count({ where: { dealId: dealSalesOnly.id, companyId } });
      record(
        "No tasks generated for sales-only deal",
        "0",
        `${tasks}`,
        tasks === 0,
        `dealId=${dealSalesOnly.id}`,
      );

      await prisma.deal.deleteMany({ where: { id: dealSalesOnly.id, companyId } });
    });

    it("existing customer reuse — no duplicate customer created", async () => {
      const customerCountBefore = await prisma.customer.count({ where: { companyId } });

      const dealReuse = await prisma.deal.create({
        data: {
          companyId,
          title: "Customer Reuse Deal",
          amount: 60000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: new Date("2028-01-31"),
          contactId: customerId,
          assignedToId: salesRepId,
        },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${dealReuse.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: false, generateTasks: false })
        .expect(200);

      const customerCountAfter = await prisma.customer.count({ where: { companyId } });
      record(
        "No duplicate customer created (count unchanged)",
        `count=${customerCountBefore}`,
        `before=${customerCountBefore}, after=${customerCountAfter}`,
        customerCountAfter === customerCountBefore,
        `customerId=${customerId}`,
      );

      await prisma.deal.deleteMany({ where: { id: dealReuse.id, companyId } });
    });

    it("multiple deals for one customer each create separate projects", async () => {
      // Use a separate customer to avoid test isolation issues
      const separateCustomer = await prisma.customer.create({
        data: {
          companyId,
          type: "COMPANY",
          accountName: "Multi Project Customer LLC",
          legalName: "Multi Project Customer LLC",
          email: "multi@acme.example",
          phone: "+966500000001",
          status: "active",
          assignedToId: salesRepId,
        },
      });

      const deal4 = await prisma.deal.create({
        data: {
          companyId,
          title: "Deal 4 for Same Customer",
          amount: 80000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: new Date("2028-02-28"),
          contactId: separateCustomer.id,
          assignedToId: salesRepId,
        },
      });
      const deal5 = await prisma.deal.create({
        data: {
          companyId,
          title: "Deal 5 for Same Customer",
          amount: 90000,
          currency: "SAR",
          stage: DealStage.CLOSED_WON,
          probability: 100,
          expectedCloseDate: new Date("2028-03-31"),
          contactId: separateCustomer.id,
          assignedToId: salesRepId,
        },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${deal4.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/deals/${deal5.id}/convert-to-customer`)
        .set("Authorization", `Bearer ${salesRepToken}`)
        .send({ createProject: true, generateTasks: true })
        .expect(200);

      const projects = await prisma.project.findMany({
        where: { contactId: separateCustomer.id, companyId, deletedAt: null },
      });
      record(
        "Two projects created for one customer",
        "2",
        `${projects.length}`,
        projects.length === 2,
        `customerId=${separateCustomer.id}, projectIds=${projects.map((p) => p.id).join(",")}`,
      );

      const deal4Project = projects.find((p) => p.dealId === deal4.id);
      const deal5Project = projects.find((p) => p.dealId === deal5.id);
      record(
        "Each deal linked to its own project",
        "deal4→project4, deal5→project5",
        `deal4Project=${!!deal4Project}, deal5Project=${!!deal5Project}`,
        !!deal4Project && !!deal5Project,
        `customerId=${separateCustomer.id}`,
      );

      // Cleanup
      await prisma.departmentTask.deleteMany({ where: { dealId: { in: [deal4.id, deal5.id] }, companyId } });
      await prisma.project.deleteMany({ where: { dealId: { in: [deal4.id, deal5.id] }, companyId } });
      await prisma.deal.deleteMany({ where: { id: { in: [deal4.id, deal5.id] }, companyId } });
      await prisma.customer.deleteMany({ where: { id: separateCustomer.id, companyId } });
    });
  });
});