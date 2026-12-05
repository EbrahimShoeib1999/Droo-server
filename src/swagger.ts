import { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { loadEnv } from "./config/env.js";

/**
 * Centralized OpenAPI/Swagger configuration for the D-Arrow Platform Admin API.
 * Enabled in development by default; disable with SWAGGER_ENABLED=false.
 * The UI/JSON are served under the SAME global prefix as the API (api/v1) so the
 * prefix is never duplicated (e.g. /api/v1/docs, /api/v1/docs-json).
 */
export function setupSwagger(app: INestApplication): { uiUrl: string; jsonUrl: string } | null {
  const env = loadEnv();
  const flag = (process.env.SWAGGER_ENABLED ?? "true").toLowerCase();
  if (flag === "false" || flag === "0") return null;

  const config = new DocumentBuilder()
    .setTitle("D-Arrow Platform Admin API")
    .setDescription(
      "D-Arrow Platform Control Plane built with NestJS, Prisma and PostgreSQL. " +
        "All Platform routes require a Bearer JWT obtained from POST /api/v1/auth/login " +
        "and an active platform-staff account. Responses are wrapped as { data, message }; " +
        "errors use { message, statusCode, errors? }. Pagination payloads contain " +
        "{ items, total, page, limit } inside `data`. Use Authorize after login.",
    )
    .setVersion("1.0.0")
    .addServer(`http://localhost:${env.PORT}`, "Local development")
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Access token from POST /api/v1/auth/login",
      },
      "bearer",
    )
    .addTag("Platform", "Platform Control Plane (base platform-admin gate)")
    .addTag("Auth", "Login, refresh, logout and tenant identity")
    .addTag("Tenants", "Companies and tenant lifecycle")
    .addTag("Global Users", "Cross-tenant user directory")
    .addTag("Plans", "Subscription plans and entitlements")
    .addTag("Subscriptions", "Company subscriptions and history")
    .addTag("Trials", "Trial claims")
    .addTag("Module Catalog", "Global module catalog")
    .addTag("Company Modules", "Per-company module activation")
    .addTag("Overrides", "Platform module overrides")
    .addTag("Invoices", "Platform invoice view")
    .addTag("Usage", "Platform usage view")
    .addTag("Staff", "Platform staff management")
    .addTag("Roles & Permissions", "Platform RBAC catalog")
    .addTag("Sessions", "Platform staff sessions")
    .addTag("Impersonation", "Audited support access")
    .addTag("Onboarding", "Onboarding funnel")
    .addTag("Health", "Platform health view")
    .addTag("Jobs", "Platform jobs and execution history")
    .addTag("Notifications", "Platform notifications")
    .addTag("Audit", "Platform audit log")
    .addTag("Entitlements", "Effective entitlement inspection and reconciliation")
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (_controllerKey, methodKey) => methodKey,
  });

  const prefix = "api/v1";
  const uiPath = `${prefix}/docs`;
  SwaggerModule.setup(uiPath, app, document, {
    swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, filter: true },
    customSiteTitle: "D-Arrow Platform Admin API Docs",
  });

  return {
    uiUrl: `http://localhost:${env.PORT}/${uiPath}`,
    jsonUrl: `http://localhost:${env.PORT}/${prefix}/docs-json`,
  };
}
