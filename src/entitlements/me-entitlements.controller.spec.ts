import "reflect-metadata";
import { ExecutionContext, INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AuthorizationService } from "../authorization/authorization.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PrismaService } from "../common/prisma.service.js";
import { PermissionsService } from "../permissions/permissions.service.js";
import { EntitlementService } from "./entitlement.service.js";
import { MeEntitlementsController } from "./me-entitlements.controller.js";

describe("MeEntitlementsController", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MeEntitlementsController],
      providers: [
        {
          provide: PrismaService,
          useValue: {
            moduleCatalog: { findMany: async () => [] },
            companyModule: { findMany: async () => [] },
            subscription: { findUnique: async () => null },
            platformSetting: { findMany: async () => [] },
          },
        },
        {
          provide: EntitlementService,
          useValue: {
            getSubscription: async () => null,
            getEffectiveAccess: async () => [],
            validateSubscriptionRow: () => ({ closesAt: null, reason: "NO_SUBSCRIPTION" }),
            getFeatureAccess: async () => [],
          },
        },
        {
          provide: PermissionsService,
          useValue: { rolePermissions: async () => ({ permissions: [] }) },
        },
        {
          provide: AuthorizationService,
          useValue: {
            load: async () => ({
              version: "authz-test-version",
              role: { slug: "admin", kind: "system", customRoleId: null },
              permissions: new Set<string>(),
              scopes: {},
              branchIds: [],
              isOwner: false,
            }),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          context.switchToHttp().getRequest().user = {
            userId: "user-1",
            email: "user@example.test",
            role: "admin",
            companyId: "company-1",
          };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns the entitlements JSON and authorization version header", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/me/entitlements")
      .timeout({ response: 1000 })
      .expect(200)
      .expect("X-Authz-Version", "authz-test-version");

    expect(response.body).toMatchObject({
      companyId: "company-1",
      role: "admin",
      modules: [],
      permissions: [],
    });
  });
});
