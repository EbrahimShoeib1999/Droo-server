/**
 * Database E2E safety harness (no secrets).
 *
 * Pure, testable guards that MUST pass before any write-based E2E test runs.
 * The DB identity check is separate so the env/flag logic is unit-testable
 * without a connection.
 */

export class DbSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbSafetyError";
  }
}

export interface DbSafetyConfig {
  nodeEnv: string | undefined;
  disposableFlag: string | undefined;
  allowWrites: string | undefined;
  expectedDb: string | undefined;
}

export function loadDbSafetyConfig(env: NodeJS.ProcessEnv = process.env): DbSafetyConfig {
  return {
    nodeEnv: env.NODE_ENV,
    disposableFlag: env.E2E_DISPOSABLE_DB,
    allowWrites: env.E2E_ALLOW_DB_WRITES,
    expectedDb: env.E2E_EXPECTED_DB,
  };
}

/** Reject the known shared database name. */
export function isForbiddenDbName(name: string | undefined): boolean {
  return !!name && name.trim().toLowerCase() === "neondb";
}

/**
 * Pure env/flag gate. Throws DbSafetyError if any condition is unsafe.
 * Does NOT connect to any database.
 */
export function assertEnvSafety(cfg: DbSafetyConfig): void {
  if (cfg.nodeEnv === "production") {
    throw new DbSafetyError("Refusing to run: NODE_ENV=production");
  }
  if (cfg.disposableFlag !== "true") {
    throw new DbSafetyError("Refusing to run: E2E_DISPOSABLE_DB must be 'true'");
  }
  if (cfg.allowWrites !== "true") {
    throw new DbSafetyError("Refusing to run: E2E_ALLOW_DB_WRITES must be 'true'");
  }
  if (!cfg.expectedDb || cfg.expectedDb.trim() === "") {
    throw new DbSafetyError("Refusing to run: E2E_EXPECTED_DB is required");
  }
  if (isForbiddenDbName(cfg.expectedDb)) {
    throw new DbSafetyError("Refusing to run: shared database 'neondb' is forbidden");
  }
}

/**
 * Verify the live database identity matches the expected disposable DB.
 * Also rejects the shared 'neondb' name outright.
 */
export async function assertDatabaseIdentity(
  currentDb: string,
  expected: string,
): Promise<void> {
  if (isForbiddenDbName(currentDb)) {
    throw new DbSafetyError("Refusing to run: connected to shared database 'neondb'");
  }
  if (!expected || currentDb !== expected) {
    throw new DbSafetyError(
      `Refusing to run: current_database() '${currentDb}' != expected '${expected}'`,
    );
  }
}

/**
 * Full gate: env flags + live identity. Call in beforeAll BEFORE any write.
 * `queryCurrentDb` is injected for testability.
 */
export async function assertSafeToWrite(
  queryCurrentDb: () => Promise<string>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const cfg = loadDbSafetyConfig(env);
  assertEnvSafety(cfg);
  const current = await queryCurrentDb();
  await assertDatabaseIdentity(current, cfg.expectedDb as string);
}