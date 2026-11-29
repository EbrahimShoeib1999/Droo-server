const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");

const envPath = path.resolve(__dirname, ".env");
const line = fs.readFileSync(envPath, "utf8").split(/\r?\n/).find((entry) => entry.startsWith("DATABASE_URL="));
if (!line) throw new Error("DATABASE_URL is missing");

const prisma = new PrismaClient({ datasourceUrl: line.slice("DATABASE_URL=".length) });

async function main() {
  const database = await prisma.$queryRawUnsafe(
    "SELECT current_database() AS database, inet_server_addr()::text AS server_address, inet_server_port() AS server_port",
  );
  const demoAccount = await prisma.user.findUnique({
    where: { email: "platform.admin@d-arrow.local" },
    select: {
      id: true,
      isPlatformAdmin: true,
      deletedAt: true,
      _count: { select: { memberships: true } },
    },
  });
  const companies = await prisma.company.findMany({
    select: {
      id: true,
      name: true,
      deletedAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
  const plans = await prisma.subscriptionPlan.findMany({
    select: { id: true, code: true, name: true, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  const modules = await prisma.moduleCatalog.findMany({
    select: { id: true, key: true, name: true, isActive: true },
    orderBy: { key: "asc" },
  });
  const tables = await prisma.$queryRawUnsafe(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('Company', 'CompanyMembership', 'SubscriptionPlan', 'ModuleCatalog', 'CompanySubscription', 'SubscriptionHistory', 'CompanyModule', 'PlatformModuleOverride', 'PlatformAuditLog') ORDER BY table_name",
  );
  console.log(JSON.stringify({ database: database[0], demoAccount, tables, companies, plans, modules }));
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
