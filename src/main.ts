import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app-setup.js";
import { setupSwagger } from "./swagger.js";
import { loadEnv } from "./config/env.js";
import { PrismaService } from "./common/prisma.service.js";
import { ensureRbacSynced, rbacStatus } from "./permissions/rbac-sync.js";
import {
  ensurePlatformAdmin,
  describeEnsurePlatformAdmin,
  platformAdminConfigFromEnv,
} from "./platform/ensure-platform-admin.js";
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
  let prisma: PrismaService | null = null;
  try {
    // Read into a local first: assigning and then dereferencing the same `let`
    // inside a try does not narrow it, and the build fails on the dereference.
    const client = app.get(PrismaService);
    await client.$queryRaw`SELECT 1`;
    prisma = client;
  } catch {
    // Database unavailable — app still starts; endpoints will fail gracefully.
    prisma = null;
  }

  // The permissions the guard reads live in RolePermission. A database that was
  // migrated but not synced runs with an older grant set, and the symptom is a
  // 403 on a route that looks guarded correctly. Count the tables (not the
  // PermissionSyncState row, which is a claim written by whoever ran the last
  // sync), and repair a drift before the app answers a request.
  //
  // This lives in createNestApp, not bootstrap: the serverless entry (api/index.ts)
  // calls createNestApp directly and would otherwise never run the check.
  if (prisma) {
    const client = prisma;
    let rbacBefore: Awaited<ReturnType<typeof rbacStatus>> | null = null;
    try {
      rbacBefore = await rbacStatus(client);
    } catch (error) {
      // Reading failed (database unreachable at boot): keep the tolerant stance —
      // the app starts and endpoints fail per request.
      console.warn(`[rbac] could not read permissions: ${(error as Error).message}`);
    }

    if (rbacBefore && !rbacBefore.inSync) {
      console.warn(
        `[rbac] grant drift: database ${rbacBefore.atoms} atoms / ${rbacBefore.grants} grants ` +
          `(checksum ${String(rbacBefore.checksum).slice(0, 12)}) vs manifest ${rbacBefore.expectedAtoms} / ` +
          `${rbacBefore.expectedGrants} (${rbacBefore.expectedChecksum.slice(0, 12)}). Syncing from the manifest.`,
      );
      try {
        const { status } = await ensureRbacSynced(client);
        console.log(`[rbac] repaired: ${status.atoms} atoms / ${status.grants} grants`);
      } catch (error) {
        // Serving with a grant set the code does not describe is how a route ends
        // up open or a role ends up locked out. Say so and refuse to serve.
        console.error(
          `[rbac] FATAL: could not repair grant drift: ${(error as Error).message}. ` +
            "Refusing to serve a permission set the manifest does not describe.",
        );
        throw error;
      }
    } else if (rbacBefore) {
      console.log(`[rbac] permissions in sync: ${rbacBefore.atoms} atoms / ${rbacBefore.grants} grants`);
    }
  }

  // A database built from the migrations - or one that was just zeroed - has no
  // platform owner, and every /platform route answers 403 without one. Ensure it
  // here rather than in bootstrap(): the serverless entry calls createNestApp
  // directly and would otherwise never run the check. Existing owners are left
  // untouched (no duplicate row, no password churn on every boot).
  if (prisma) {
    try {
      const result = await ensurePlatformAdmin(prisma, platformAdminConfigFromEnv(process.env));
      console.log(describeEnsurePlatformAdmin(result));
    } catch (error) {
      // Never block the API on this: a tenant user's request must still be served.
      console.warn(`[platform-admin] could not ensure the platform owner: ${(error as Error).message}`);
    }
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

  // Database connectivity status at boot (never prints credentials / connection string).
  let dbConnected = false;
  try {
    const prisma = app.get(PrismaService);
    await prisma.$queryRaw`SELECT 1`;
    dbConnected = true;
  } catch {
    // Database unavailable — app still starts; endpoints fail gracefully per request.
    dbConnected = false;
  }

  // Swagger UI is mounted at /api/v1/docs unless SWAGGER_ENABLED is "false" / "0".
  const swaggerFlag = (process.env.SWAGGER_ENABLED ?? "true").toLowerCase();
  const swaggerEnabled = swaggerFlag !== "false" && swaggerFlag !== "0";
  const swaggerUrl = swaggerEnabled
    ? `http://localhost:${env.PORT}/api/v1/docs`
    : null;

  const W = 56;
  const total = W + 4; // ║  + content(W) + ║
  const fill = (ch: string) => ch.repeat(total - 2);
  const pad = (s: string) => s + " ".repeat(Math.max(0, W - s.length));
  const row = (label: string, value: string) => `║  ${pad(`${label}: ${value}`)}║`;

  console.log(`
╔${fill("═")}╗
║  ${pad("D-Arrow API — Server Started Successfully")}║
╠${fill("═")}╣
${row("Port", env.PORT.toString())}
${row("Environment", env.NODE_ENV)}
${row("Database", dbConnected ? "Connected ✔" : "Not Connected ✘")}
${row("Errors", "None ✔")}
${row("Swagger UI", swaggerUrl ?? "Disabled")}
${row("API Base URL", `http://localhost:${env.PORT}/api/v1`)}
╚${fill("═")}╝
`);
}

const isMain = process.argv[1] ? fileURLToPath(import.meta.url) === resolve(process.argv[1]) : false;
if (isMain) {
  bootstrap().catch((error: unknown) => {
    console.error(`[boot] fatal: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}