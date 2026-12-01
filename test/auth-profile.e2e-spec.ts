import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Auth Profile (e2e) — PATCH /auth/profile", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);

  const email1 = `profile-e2e-1-${suffix}@darrow.test`;
  const email2 = `profile-e2e-2-${suffix}@darrow.test`;
  const password = "ProfileE2E123!";
  let token1: string;
  let token2: string;
  let userId1: string;

  async function login(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    if (response.status !== 200) {
      throw new Error(`Login failed (${response.status}): ${JSON.stringify(response.body)}`);
    }
    return response.body.data.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const passwordHash = await bcrypt.hash(password, 10);
    const user1 = await prisma.user.create({
      data: {
        id: `e2e-profile-1-${suffix}`,
        email: email1,
        passwordHash,
        name: "Profile User One",
        nameAr: "",
      },
    });
    userId1 = user1.id;

    await prisma.user.create({
      data: {
        id: `e2e-profile-2-${suffix}`,
        email: email2,
        passwordHash,
        name: "Profile User Two",
        nameAr: "",
      },
    });

    // Create company memberships so login works
    const company1 = await prisma.company.create({
      data: {
        id: `e2e-profile-co-1-${suffix}`,
        name: "Profile E2E Co 1",
        defaultCurrency: "SAR",
        settings: {},
        ownerId: user1.id,
      },
    });
    await prisma.companyMembership.create({
      data: {
        userId: user1.id,
        companyId: company1.id,
        role: "ADMIN",
        joinedAt: new Date(),
        status: "ACTIVE",
      },
    });

    const company2 = await prisma.company.create({
      data: {
        id: `e2e-profile-co-2-${suffix}`,
        name: "Profile E2E Co 2",
        defaultCurrency: "SAR",
        settings: {},
        ownerId: `e2e-profile-2-${suffix}`,
      },
    });
    await prisma.companyMembership.create({
      data: {
        userId: `e2e-profile-2-${suffix}`,
        companyId: company2.id,
        role: "ADMIN",
        joinedAt: new Date(),
        status: "ACTIVE",
      },
    });

    token1 = await login(email1);
    token2 = await login(email2);
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany({ where: { user: { email: { in: [email1, email2] } } } });
    await prisma.companyMembership.deleteMany({ where: { userId: { in: [userId1, `e2e-profile-2-${suffix}`] } } });
    await prisma.company.deleteMany({ where: { id: { in: [`e2e-profile-co-1-${suffix}`, `e2e-profile-co-2-${suffix}`] } } });
    await prisma.user.deleteMany({ where: { email: { in: [email1, email2] } } });
    await app?.close();
  });

  it("rejects unauthenticated profile update with 401", async () => {
    await request(app.getHttpServer())
      .patch("/api/v1/auth/profile")
      .send({ name: "Hacker" })
      .expect(401);
  });

  it("rejects invalid input with 400", async () => {
    await request(app.getHttpServer())
      .patch("/api/v1/auth/profile")
      .set("Authorization", `Bearer ${token1}`)
      .send({ name: 123 })
      .expect(400);
  });

  it("updates profile and persists in PostgreSQL", async () => {
    const response = await request(app.getHttpServer())
      .patch("/api/v1/auth/profile")
      .set("Authorization", `Bearer ${token1}`)
      .send({ name: "Updated Profile Name", nameAr: "اسم محدث", avatar: "https://example.com/avatar.png" })
      .expect(200);

    expect(response.body.data.name).toBe("Updated Profile Name");
    expect(response.body.data.nameAr).toBe("اسم محدث");
    expect(response.body.data.avatar).toBe("https://example.com/avatar.png");

    // Verify PostgreSQL persistence
    const persisted = await prisma.user.findUnique({ where: { id: userId1 } });
    expect(persisted?.name).toBe("Updated Profile Name");
    expect(persisted?.nameAr).toBe("اسم محدث");
    expect(persisted?.avatar).toBe("https://example.com/avatar.png");
  });

  it("reloading page displays saved values (GET /auth/me)", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token1}`)
      .expect(200);

    expect(response.body.data.name).toBe("Updated Profile Name");
  });

  it("another user cannot modify the first user's profile", async () => {
    // User 2 updates their own profile
    await request(app.getHttpServer())
      .patch("/api/v1/auth/profile")
      .set("Authorization", `Bearer ${token2}`)
      .send({ name: "User Two Updated" })
      .expect(200);

    // User 1's profile should be unchanged
    const user1 = await prisma.user.findUnique({ where: { id: userId1 } });
    expect(user1?.name).toBe("Updated Profile Name");

    // User 2's profile should be updated
    const user2 = await prisma.user.findUnique({ where: { email: email2 } });
    expect(user2?.name).toBe("User Two Updated");
  });

  it("handles partial update (only name)", async () => {
    const response = await request(app.getHttpServer())
      .patch("/api/v1/auth/profile")
      .set("Authorization", `Bearer ${token1}`)
      .send({ name: "Partial Update Name" })
      .expect(200);

    expect(response.body.data.name).toBe("Partial Update Name");
    // nameAr should be preserved from previous update
    expect(response.body.data.nameAr).toBe("اسم محدث");
  });
});
