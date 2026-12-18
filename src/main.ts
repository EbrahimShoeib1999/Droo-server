import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app-setup.js";
import { setupSwagger } from "./swagger.js";
import { loadEnv } from "./config/env.js";
import { PrismaService } from "./common/prisma.service.js";
import { config as dotenvConfig } from "dotenv";

// Load .env file into process.env before anything else reads it
dotenvConfig();

let appInstance: Awaited<ReturnType<typeof NestFactory.create>> | null = null;

/**
 * Creates and configures the NestJS application without listening on a port.
 * Safe to call from serverless handlers (Vercel) — returns the app instance
 * that the caller can use to handle requests.
 */
export async function createNestApp() {
  if (appInstance) return appInstance;

  const env = loadEnv();
  // rawBody keeps the exact request bytes: the WhatsApp webhook verifies Meta HMAC
  // over them, and a re-serialised body would fail that check.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app);
  setupSwagger(app);

  // Initialize the app so it's ready to handle serverless requests (no port binding).
  await app.init();

  // Database connectivity check (never prints connection string/credentials).
  try {
    const prisma = app.get(PrismaService);
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    // Database unavailable — app still starts; endpoints will fail gracefully.
  }

  appInstance = app;
  return app;
}

/**
 * Bootstrap for standalone local development: listen on a port.
 * Only runs when this file is executed directly (not imported).
 */
export async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await createNestApp();
  await app.listen(env.PORT, "0.0.0.0");

  const line = "─".repeat(52);
  console.log(`\n${line}`);
  console.log("  D-Arrow API Started");
  console.log(`  Environment:        ${env.NODE_ENV}`);
  console.log(`  API Base URL:       http://localhost:${env.PORT}/api/v1`);
  console.log(`${line}\n`);
}

const isMain = process.argv[1] ? fileURLToPath(import.meta.url) === resolve(process.argv[1]) : false;
if (isMain) {
  bootstrap().catch((error: unknown) => {
    console.error(`[boot] fatal: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}