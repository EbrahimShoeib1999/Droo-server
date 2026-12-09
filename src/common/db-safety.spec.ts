import {
  assertEnvSafety,
  assertDatabaseIdentity,
  assertSafeToWrite,
  isForbiddenDbName,
  loadDbSafetyConfig,
  DbSafetyError,
} from "./db-safety.js";

const base = {
  nodeEnv: "test",
  disposableFlag: "true",
  allowWrites: "true",
  expectedDb: "neondb_e2e",
};

describe("db-safety gates", () => {
  it("passes with all flags set and a disposable expected DB", () => {
    expect(() => assertEnvSafety(base)).not.toThrow();
  });

  it("rejects NODE_ENV=production", () => {
    expect(() => assertEnvSafety({ ...base, nodeEnv: "production" })).toThrow(DbSafetyError);
  });

  it("rejects missing E2E_DISPOSABLE_DB", () => {
    expect(() => assertEnvSafety({ ...base, disposableFlag: undefined })).toThrow(DbSafetyError);
    expect(() => assertEnvSafety({ ...base, disposableFlag: "false" })).toThrow(DbSafetyError);
  });

  it("rejects missing E2E_ALLOW_DB_WRITES", () => {
    expect(() => assertEnvSafety({ ...base, allowWrites: undefined })).toThrow(DbSafetyError);
  });

  it("rejects missing E2E_EXPECTED_DB", () => {
    expect(() => assertEnvSafety({ ...base, expectedDb: undefined })).toThrow(DbSafetyError);
    expect(() => assertEnvSafety({ ...base, expectedDb: "  " })).toThrow(DbSafetyError);
  });

  it("rejects the shared 'neondb' as expected DB", () => {
    expect(isForbiddenDbName("neondb")).toBe(true);
    expect(isForbiddenDbName("NEONDB")).toBe(true);
    expect(() => assertEnvSafety({ ...base, expectedDb: "neondb" })).toThrow(DbSafetyError);
  });

  it("assertDatabaseIdentity rejects neondb and mismatches", async () => {
    await expect(assertDatabaseIdentity("neondb", "neondb_e2e")).rejects.toBeInstanceOf(DbSafetyError);
    await expect(assertDatabaseIdentity("other", "neondb_e2e")).rejects.toBeInstanceOf(DbSafetyError);
    await expect(assertDatabaseIdentity("neondb_e2e", "neondb_e2e")).resolves.toBeUndefined();
  });

  it("assertSafeToWrite aborts before querying when flags are unsafe", async () => {
    const query = jest.fn();
    await expect(
      assertSafeToWrite(query as any, {
        NODE_ENV: "test",
        E2E_DISPOSABLE_DB: "false",
        E2E_ALLOW_DB_WRITES: "true",
        E2E_EXPECTED_DB: "neondb_e2e",
      }),
    ).rejects.toBeInstanceOf(DbSafetyError);
    expect(query).not.toHaveBeenCalled();
  });

  it("loadDbSafetyConfig reads env names without exposing values", () => {
    const cfg = loadDbSafetyConfig({ E2E_EXPECTED_DB: "x" } as any);
    expect(cfg.expectedDb).toBe("x");
  });
});