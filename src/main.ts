import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./app-setup";
import { setupSwagger } from "./swagger";
import { loadEnv } from "./config/env";
import { PrismaService } from "./common/prisma.service";
import { config as dotenvConfig } from "dotenv";

// Load .env file into process.env before anything else reads it
dotenvConfig();

/**
 * Exported so tests can assert boot failures (an invalid environment rejects before the
 * server binds a port). The `require.main` guard keeps this module importable without
 * side effects; the guard converts any boot failure into a non-zero exit (fail fast).
 */
export async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  const swagger = setupSwagger(app);
  await app.listen(env.PORT);

  // Database connectivity status (never prints the connection string/credentials).
  let dbStatus = "unknown";
  try {
    const prisma = app.get(PrismaService);
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = "connected";
  } catch {
    dbStatus = "unavailable";
  }

  const line = "─".repeat(52);
  console.log(`\n${line}`);
  console.log("  D-Arrow API Started");
  console.log(`  Environment:        ${env.NODE_ENV}`);
  console.log(`  API Base URL:       http://localhost:${env.PORT}/api/v1`);
  if (swagger) {
    console.log(`  Swagger UI:         ${swagger.uiUrl}`);
    console.log(`  OpenAPI JSON:       ${swagger.jsonUrl}`);
  } else {
    console.log("  Swagger UI:         disabled (SWAGGER_ENABLED=false)");
  }
  console.log(`  Database:           ${dbStatus}`);
  console.log(`${line}\n`);
}

if (require.main === module) {
  bootstrap().catch((error: unknown) => {
    console.error(`[boot] fatal: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}