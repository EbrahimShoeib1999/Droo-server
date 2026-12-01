import { PrismaService } from "./src/common/prisma.service";
import { loadEnv } from "./src/config/env";

const env = loadEnv();

async function main() {
  // We can't easily create a PrismaService outside of Nest, so let's check via the seed data
  console.log("Checking module catalog would require DB access");
  process.exit(0);
}

main();
