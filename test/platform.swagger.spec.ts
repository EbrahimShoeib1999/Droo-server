import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { setupSwagger } from "../src/swagger";

/**
 * Swagger/OpenAPI smoke test: boots the real AppModule (dev DB), asserts the
 * OpenAPI JSON is served under the real global prefix, is valid, contains the
 * Platform controllers, and exposes Bearer auth. No production data is touched.
 */
describe("Platform Swagger (OpenAPI)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it("serves OpenAPI JSON at /api/v1/docs-json", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/docs-json").expect(200);
    expect(res.body.openapi).toBeDefined();
    expect(res.body.info.title).toContain("D-Arrow Platform Admin API");
  });

  it("documents the Platform controller paths (no duplicate prefix)", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/docs-json").expect(200);
    const paths = Object.keys(res.body.paths);
    expect(paths.some((p) => p.startsWith("/api/v1/platform"))).toBe(true);
    // no duplicated prefix
    expect(paths.some((p) => p.includes("/api/v1/api/"))).toBe(false);
    // a representative set of domains
    for (const suffix of ["companies", "plans", "subscriptions", "modules", "staff", "jobs", "notifications", "audit", "health", "impersonation", "trials", "roles", "sessions", "onboarding", "usage", "invoices", "overrides"]) {
      expect(paths.some((p) => p.includes(`/platform/${suffix}`))).toBe(true);
    }
  });

  it("declares Bearer auth + tags", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/docs-json").expect(200);
    expect(res.body.components?.securitySchemes?.bearer).toBeDefined();
    const tags = (res.body.tags ?? []).map((t: any) => t.name);
    expect(tags).toContain("Platform");
    expect(tags).toContain("Auth");
  });

  it("includes DTO schemas (from class-validator via the swagger plugin)", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/docs-json").expect(200);
    const schemas = Object.keys(res.body.components?.schemas ?? {});
    expect(schemas.length).toBeGreaterThan(0);
  });
});
