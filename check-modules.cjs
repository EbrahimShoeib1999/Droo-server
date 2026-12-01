const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const modules = await prisma.moduleCatalog.findMany({
    select: { key: true, name: true, isActive: true },
    orderBy: { key: "asc" },
  });
  console.log("ModuleCatalog entries:");
  for (const m of modules) {
    console.log(`  ${m.key.padEnd(30)} | ${m.name} | active=${m.isActive}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
