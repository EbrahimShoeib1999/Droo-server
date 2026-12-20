import { ensureRbacSynced, manifestTotals, rbacStatus, syncRbacNow } from "./rbac-sync.js";

/**
 * A stand-in for PrismaClient that holds the three numbers the sync cares about.
 * `writable: false` simulates a database that refuses the repair (read-only role,
 * failing migration), so the loud-failure path can be tested without one.
 */
function fakePrisma(initial: { atoms: number; grants: number; checksum: string | null }, options: { writable?: boolean } = {}) {
  const writable = options.writable !== false;
  const state = { ...initial };
  const calls = { lock: 0, transactions: 0, deleteMany: 0, createMany: 0, upsert: 0 };

  const tx = {
    $queryRaw: async () => {
      calls.lock += 1;
      return [];
    },
    permission: {
      count: async () => state.atoms,
      deleteMany: async () => {
        if (!writable) throw new Error("read-only database");
        calls.deleteMany += 1;
        state.atoms = 0;
      },
      createMany: async ({ data }: { data: unknown[] }) => {
        if (!writable) throw new Error("read-only database");
        calls.createMany += 1;
        state.atoms = data.length;
      },
    },
    rolePermission: {
      count: async () => state.grants,
      deleteMany: async () => {
        if (!writable) throw new Error("read-only database");
        state.grants = 0;
      },
      createMany: async ({ data }: { data: unknown[] }) => {
        if (!writable) throw new Error("read-only database");
        calls.createMany += 1;
        state.grants = data.length;
      },
    },
    permissionSyncState: {
      findUnique: async () => ({ manifestChecksum: state.checksum }),
      upsert: async ({ create }: { create: { manifestChecksum: string } }) => {
        if (!writable) throw new Error("read-only database");
        calls.upsert += 1;
        state.checksum = create.manifestChecksum;
      },
    },
  };

  const prisma = {
    permission: { count: async () => state.atoms },
    rolePermission: { count: async () => state.grants },
    permissionSyncState: { findUnique: async () => ({ manifestChecksum: state.checksum }) },
    $transaction: async (fn: (client: typeof tx) => unknown) => {
      calls.transactions += 1;
      return fn(tx);
    },
  };

  return { prisma: prisma as never, state, calls };
}

describe("rbac sync", () => {
  const manifest = manifestTotals();

  it("reports in sync when the tables hold what the manifest declares", async () => {
    const { prisma } = fakePrisma({ atoms: manifest.atomCount, grants: manifest.grantCount, checksum: manifest.checksum });
    const status = await rbacStatus(prisma);
    expect(status.inSync).toBe(true);
    expect(status.atoms).toBe(manifest.atomCount);
    expect(status.grants).toBe(manifest.grantCount);
  });

  it("reports drift for the measured 746880e database (115 atoms / 490 grants, sync row claiming 119/510)", async () => {
    const { prisma } = fakePrisma({ atoms: 115, grants: 490, checksum: manifest.checksum });
    const status = await rbacStatus(prisma);
    expect(status.inSync).toBe(false);
    expect(status.atoms).toBe(115);
    expect(status.grants).toBe(490);
    expect(status.expectedAtoms).toBe(manifest.atomCount);
    expect(status.expectedGrants).toBe(manifest.grantCount);
  });

  it("treats a matching count with a stale checksum as drift", async () => {
    const { prisma } = fakePrisma({ atoms: manifest.atomCount, grants: manifest.grantCount, checksum: "stale" });
    expect((await rbacStatus(prisma)).inSync).toBe(false);
  });

  it("repairs a drift under the advisory lock and converges", async () => {
    const { prisma, state, calls } = fakePrisma({ atoms: 115, grants: 490, checksum: null });
    const { repaired, status } = await ensureRbacSynced(prisma);
    expect(repaired).toBe(true);
    expect(status.inSync).toBe(true);
    expect(state.atoms).toBe(manifest.atomCount);
    expect(state.grants).toBe(manifest.grantCount);
    expect(state.checksum).toBe(manifest.checksum);
    expect(calls.lock).toBe(1);
  });

  it("writes nothing when the second instance finds the work already done", async () => {
    const { prisma, calls } = fakePrisma({ atoms: manifest.atomCount, grants: manifest.grantCount, checksum: manifest.checksum });
    const result = await syncRbacNow(prisma, { ifDrifted: true });
    expect(result.skipped).toBe(true);
    expect(calls.lock).toBe(1);
    expect(calls.deleteMany).toBe(0);
    expect(calls.createMany).toBe(0);
    expect(calls.upsert).toBe(0);
  });

  it("throws instead of serving when the repair cannot write", async () => {
    const { prisma } = fakePrisma({ atoms: 115, grants: 490, checksum: null }, { writable: false });
    await expect(ensureRbacSynced(prisma)).rejects.toThrow(/read-only database/);
  });
});
