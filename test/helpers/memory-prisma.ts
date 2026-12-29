import { Prisma } from "@prisma/client";
import { ROLE_GRANTS } from "../../src/permissions/manifest.js";

type Row = Record<string, any>;

const membershipColumns = new Set(
  Prisma.dmmf.datamodel.models.find((m) => m.name === "CompanyMembership")!.fields.map((f) => f.name),
);

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === "OR") return want.some((w: Row) => matches(row, w));
    if (key === "AND") return want.every((w: Row) => matches(row, w));
    const have = row[key];
    if (want === null || typeof want !== "object" || want instanceof Date) return (have ?? null) === want;
    if ("in" in want) return want.in.includes(have);
    if ("not" in want) return have !== want.not;
    if ("gte" in want || "lte" in want || "gt" in want || "lt" in want) return true;
    return have !== undefined && matches(have, want);
  });
}

/**
 * A small in-memory stand-in for PrismaService, for the access-control tests
 * that need no real SQL. It models the two things those checks depend on:
 * a failed transaction leaves nothing behind, and SELECT … FOR UPDATE makes a
 * second transaction wait until the first one ends.
 */
export class MemoryPrisma {
  [model: string]: any;
  tables: Record<string, Row[]> = {};
  private seq = 0;
  private lockTail: Promise<void> = Promise.resolve();

  constructor(models: string[]) {
    for (const model of [...models, "rolePermission"]) {
      this.tables[model] = [];
      this[model] = this.delegate(model, null);
    }
    this.tables.rolePermission = Object.entries(ROLE_GRANTS).flatMap(([role, atoms]) =>
      atoms.map((atom) => ({ role: role.toUpperCase(), atom, permission: { atom } })),
    );
  }

  private delegate(model: string, undo: Array<() => void> | null) {
    const table = () => this.tables[model];
    // Callers get copies, as from a database, never the stored row.
    const read = (row: Row | undefined) => (row ? this.withRelations(model, { ...row }) : null);
    const find = (where: Row) => table().find((row) => matches(this.withRelations(model, { ...row }), where));
    const clean = (data: Row) =>
      Object.fromEntries(
        Object.entries(data)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => {
            if (v === null && (k === "portalAccess" || k === "portalSubRoles")) {
              throw new Error(`Argument ${k} must not be null: use Prisma.DbNull`);
            }
            return [k, v === Prisma.DbNull ? null : v];
          }),
      );
    const remove = (row: Row) => {
      const index = table().indexOf(row);
      table().splice(index, 1);
      undo?.push(() => table().splice(index, 0, row));
    };
    return {
      findUnique: async ({ where }: any) => read(find(where)),
      findFirst: async ({ where }: any) => read(find(where)),
      findMany: async ({ where }: any = {}) =>
        table().map((row) => read(row)!).filter((row) => matches(row, where)),
      count: async ({ where }: any = {}) => table().filter((row) => matches(row, where)).length,
      create: async ({ data }: any) => {
        const row: Row = { id: `${model}-${++this.seq}`, ...clean(data) };
        if (model === "companyMembership") {
          if (table().some((r) => r.userId === row.userId)) {
            throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
          }
          row.customPermissions ??= [];
        }
        table().push(row);
        undo?.push(() => table().splice(table().indexOf(row), 1));
        return read(row);
      },
      update: async ({ where, data }: any) => {
        const row = find(where);
        if (!row) throw Object.assign(new Error("Record not found"), { code: "P2025" });
        const before = { ...row };
        Object.assign(row, clean(data));
        undo?.push(() => Object.assign(row, before));
        return read(row);
      },
      updateMany: async ({ where, data }: any) => {
        const rows = table().filter((row) => matches(row, where));
        for (const row of rows) {
          const before = { ...row };
          Object.assign(row, clean(data));
          undo?.push(() => Object.assign(row, before));
        }
        return { count: rows.length };
      },
      delete: async ({ where }: any) => {
        const row = find(where);
        if (!row) throw Object.assign(new Error("Record not found"), { code: "P2025" });
        remove(row);
        return row;
      },
      deleteMany: async ({ where }: any) => {
        const rows = table().filter((row) => matches(row, where));
        rows.forEach(remove);
        return { count: rows.length };
      },
    };
  }

  private withRelations(model: string, row: Row): Row {
    const by = (table: string, id: string) => this.tables[table]?.find((r) => r.id === id);
    if (row.companyId && model === "companyMembership") row.company = by("company", row.companyId);
    if (row.userId) row.user = by("user", row.userId);
    if (row.employeeId) row.employee = by("employee", row.employeeId);
    if (model === "user") {
      row.memberships = this.tables.companyMembership.find((m) => m.userId === row.id) ?? null;
    }
    return row;
  }

  async $transaction<T>(work: (tx: any) => Promise<T>): Promise<T> {
    const undo: Array<() => void> = [];
    let release: (() => void) | null = null;
    const tx: Row = {
      $executeRawUnsafe: async () => 0,
      $executeRaw: async () => 0,
      $queryRaw: async (strings: TemplateStringsArray, ...values: any[]) => {
        const query = Prisma.sql(strings, ...values);
        // The raw query names real columns: a typo here only fails in Postgres.
        for (const [, name] of query.sql.matchAll(/"(\w+)"/g)) {
          if (name !== "CompanyMembership" && !membershipColumns.has(name)) {
            throw new Error(`column "${name}" does not exist`);
          }
        }
        if (!/FOR UPDATE\s*$/.test(query.sql)) throw new Error("expected SELECT … FOR UPDATE");
        if (!release) {
          const previous = this.lockTail;
          this.lockTail = new Promise((resolve) => (release = resolve));
          await previous;
        }
        const [companyId, ...userIds] = query.values as string[];
        return this.tables.companyMembership
          .filter((m) => m.companyId === companyId)
          .filter(
            (m) =>
              userIds.includes(m.userId) ||
              (m.status === "ACTIVE" && ["ADMIN", "SUPER_ADMIN"].includes(m.role)),
          )
          .map(({ userId, role, status }) => ({ userId, role, status }));
      },
    };
    for (const model of Object.keys(this.tables)) tx[model] = this.delegate(model, undo);
    try {
      return await work(tx);
    } catch (error) {
      undo.reverse().forEach((step) => step());
      throw error;
    } finally {
      (release as (() => void) | null)?.();
    }
  }
}
