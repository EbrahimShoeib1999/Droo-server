import { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { loadEnv } from "./config/env.js";

export function setupSwagger(app: INestApplication): { uiUrl: string; jsonUrl: string } | null {
  const env = loadEnv();
  const flag = (process.env.SWAGGER_ENABLED ?? "true").toLowerCase();
  if (flag === "false" || flag === "0") return null;

  const config = new DocumentBuilder()
    .setTitle("D-Arrow API")
    .setDescription("D-Arrow NestJS backend API")
    .setVersion("1.0.0")
    .addServer(
      env.NODE_ENV === "production"
        ? (env.PUBLIC_API_BASE_URL ?? "https://droo-server-production.up.railway.app/api/v1")
        : `http://localhost:${env.PORT}/api/v1`,
      env.NODE_ENV === "production" ? "Production Railway" : "Local development",
    )
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Access token from POST /api/v1/auth/login",
      },
      "bearer",
    )
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (_controllerKey, methodKey) => methodKey,
  });

  const prefix = "api/v1";
  const uiPath = `${prefix}/docs`;
  SwaggerModule.setup(uiPath, app, document, {
    swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, filter: true },
    customSiteTitle: "D-Arrow API Docs",
  });

  return {
    uiUrl: `http://localhost:${env.PORT}/${uiPath}`,
    jsonUrl: `http://localhost:${env.PORT}/${prefix}/docs-json`,
  };
}