import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { JwtStrategy } from "./strategies/jwt.strategy.js";
import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";
import { ProvisioningService } from "../entitlements/provisioning.service.js";
import { configureApp } from "../app-setup.js";
import { loadEnv } from "../config/env.js";

const SESSION_SECONDS = 7 * 24 * 60 * 60;
const APP_ORIGIN = "https://new-droo-nu.vercel.app";

type RefreshRow = {
  id: string;
  token: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
};

function mockPrisma(user: any) {
  const refreshRows = new Map<string, RefreshRow>();
  let nextId = 1;
  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id === user.id || where.email === user.email) return user;
        return null;
      }),
      update: jest.fn(async () => user),
    },
    companyMembership: {
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async () => null),
    },
    userPresence: { upsert: jest.fn(async () => ({})) },
    refreshToken: {
      create: jest.fn(async ({ data }: any) => {
        const row: RefreshRow = {
          id: `session-${nextId++}`,
          token: data.token,
          userId: data.userId,
          expiresAt: data.expiresAt,
          createdAt: new Date(),
        };
        refreshRows.set(row.token, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const row = refreshRows.get(where.token);
        return row ? { ...row, user } : null;
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const [token, row] of refreshRows) {
          if (
            where.id
              ? row.id === where.id
              : where.token
                ? token === where.token
                : false
          ) {
            refreshRows.delete(token);
            count++;
          }
        }
        return { count };
      }),
    },
    $transaction: jest.fn(async (callback: (tx: any) => unknown) =>
      callback(prisma),
    ),
  };
  return { prisma, refreshRows };
}

describe("7-day login session HTTP flow", () => {
  let app: INestApplication;
  let jwt: JwtService;
  let refreshRows: Map<string, RefreshRow>;
  let user: any;
  const prior = {
    cookieSameSite: process.env.AUTH_COOKIE_SAMESITE,
    refreshInBody: process.env.AUTH_REFRESH_IN_BODY,
  };

  beforeAll(async () => {
    process.env.AUTH_COOKIE_SAMESITE = "none";
    delete process.env.AUTH_REFRESH_IN_BODY;
    const env = loadEnv();
    user = {
      id: "session-test-user",
      email: "session-test@example.test",
      passwordHash: await bcrypt.hash("SessionTest123!", 4),
      name: "Session Test",
      nameAr: "",
      isPlatformAdmin: true,
      deletedAt: null,
      platformRole: "PLATFORM_ADMIN",
    };
    const mock = mockPrisma(user);
    refreshRows = mock.refreshRows;

    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: "jwt" }),
        JwtModule.register({
          secret: env.JWT_SECRET,
          signOptions: { expiresIn: `${env.JWT_ACCESS_TTL_SECONDS}s` },
        }),
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        JwtStrategy,
        RateLimitGuard,
        { provide: PrismaService, useValue: mock.prisma },
        { provide: EntitlementService, useValue: {} },
        { provide: ProvisioningService, useValue: {} },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
    if (prior.cookieSameSite === undefined)
      delete process.env.AUTH_COOKIE_SAMESITE;
    else process.env.AUTH_COOKIE_SAMESITE = prior.cookieSameSite;
    if (prior.refreshInBody === undefined)
      delete process.env.AUTH_REFRESH_IN_BODY;
    else process.env.AUTH_REFRESH_IN_BODY = prior.refreshInBody;
  });

  it("signs in, issues a 7-day httpOnly refresh cookie, refreshes an expired access JWT, and authenticates /me", async () => {
    const preflight = await request(app.getHttpServer())
      .options("/api/v1/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type")
      .expect(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(preflight.headers["access-control-allow-credentials"]).toBe("true");
    expect(preflight.headers["access-control-allow-methods"]).toContain("POST");

    const deniedPreflight = await request(app.getHttpServer())
      .options("/api/v1/auth/refresh")
      .set("Origin", "https://outside.example")
      .set("Access-Control-Request-Method", "POST")
      .expect(204);
    expect(
      deniedPreflight.headers["access-control-allow-origin"],
    ).toBeUndefined();
    expect(
      deniedPreflight.headers["access-control-allow-credentials"],
    ).toBeUndefined();

    const loginStartedAt = Date.now();
    const login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", APP_ORIGIN)
      .send({ email: user.email, password: "SessionTest123!" })
      .expect(200);

    const loginCookie = login.headers["set-cookie"]?.[0] as string;
    expect(loginCookie).toContain("Max-Age=604800");
    expect(loginCookie).toContain("HttpOnly");
    expect(loginCookie).toContain("SameSite=None");
    expect(loginCookie).toContain("Secure");
    expect(login.body.data.refreshToken).toBeUndefined();
    expect(login.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(login.headers["access-control-allow-credentials"]).toBe("true");

    const accessClaims = jwt.decode(login.body.data.accessToken) as {
      iat: number;
      exp: number;
    };
    expect(accessClaims.exp - accessClaims.iat).toBe(900);

    const refreshToken = decodeURIComponent(
      loginCookie.split(";")[0].split("=")[1],
    );
    const loginRow = refreshRows.get(refreshToken);
    expect(loginRow).toBeDefined();
    expect(
      Math.abs(
        loginRow!.expiresAt.getTime() -
          loginRow!.createdAt.getTime() -
          SESSION_SECONDS * 1000,
      ),
    ).toBeLessThan(100);
    expect(loginRow!.createdAt.getTime()).toBeGreaterThanOrEqual(
      loginStartedAt,
    );

    const expiredAccessToken = jwt.sign(
      { userId: user.id, email: user.email, role: "PLATFORM_ADMIN" },
      { expiresIn: -1 },
    );
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expiredAccessToken}`)
      .expect(401);

    const refreshed = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", loginCookie.split(";")[0])
      .send({})
      .expect(200);
    const rotatedCookie = refreshed.headers["set-cookie"]?.[0] as string;
    expect(rotatedCookie).toContain("Max-Age=604800");
    expect(rotatedCookie).toContain("HttpOnly");
    expect(rotatedCookie).toContain("SameSite=None");
    expect(rotatedCookie).toContain("Secure");
    expect(refreshed.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(refreshed.headers["access-control-allow-credentials"]).toBe("true");
    expect(refreshed.body.data.refreshToken).toBeUndefined();
    expect(rotatedCookie.split(";")[0]).not.toBe(loginCookie.split(";")[0]);

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${refreshed.body.data.accessToken}`)
      .expect(200)
      .expect(({ body }) => expect(body.data.userId).toBe(user.id));
  });

  it("rejects the refresh session just past its 7-day expiry boundary", async () => {
    const login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", APP_ORIGIN)
      .send({ email: user.email, password: "SessionTest123!" })
      .expect(200);
    const cookiePair = (login.headers["set-cookie"]?.[0] as string).split(
      ";",
    )[0];
    const refreshToken = decodeURIComponent(cookiePair.split("=")[1]);
    const row = refreshRows.get(refreshToken)!;
    // Model the first instant after the configured seven-day expiry without
    // waiting a week in real time; refresh() must reject and remove this row.
    row.expiresAt = new Date(Date.now() - 1);

    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", cookiePair)
      .send({})
      .expect(401);
    expect(refreshRows.has(refreshToken)).toBe(false);
  });
});
