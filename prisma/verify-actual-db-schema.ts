import { PrismaClient } from "@prisma/client";
import { loadEnv } from "../src/config/env.js";

const env = loadEnv();
const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });

async function verifyDatabaseTables() {
  console.log("===============================================================================");
  console.log("   D-ARROW DATABASE SCHEMA VERIFICATION — POSTGRESQL 'darrow_dev'             ");
  console.log(`   Connected to: ${env.DATABASE_URL ? env.DATABASE_URL.replace(/:[^:@]+@/, ':***@') : 'local'}`);
  console.log("===============================================================================\n");

  const crmTables = [
    'CrmContract',
    'CrmQuotation',
    'CrmTask',
    'CrmNote',
    'CrmAttachment',
    'CrmClientReport',
    'CrmContactClassification',
  ];

  // 1. Check Table Existence
  const tablesResult: any[] = await prisma.$queryRaw`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name = ANY(${crmTables});
  `;
  const existingTables = new Set(tablesResult.map((r: any) => r.table_name));

  console.log("--- 1. TABLE EXISTENCE AUDIT ---");
  for (const t of crmTables) {
    const exists = existingTables.has(t);
    console.log(`  Table [${t}]: ${exists ? 'EXISTS (OK)' : 'MISSING (FAIL)'}`);
    if (!exists) throw new Error(`Missing table: ${t}`);
  }

  // 2. Column details for each table
  console.log("\n--- 2. COLUMNS & TYPES AUDIT ---");
  for (const t of crmTables) {
    const cols: any[] = await prisma.$queryRaw`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${t}
      ORDER BY ordinal_position;
    `;
    console.log(`\n  Table ${t} (${cols.length} columns):`);
    for (const c of cols) {
      console.log(`    - ${c.column_name}: ${c.data_type} (nullable: ${c.is_nullable})`);
    }
  }

  // 3. Unique & Foreign Key Constraints
  console.log("\n--- 3. CONSTRAINTS AUDIT (PK, FK, UNIQUE) ---");
  for (const t of crmTables) {
    const constraints: any[] = await prisma.$queryRaw`
      SELECT tc.constraint_name, tc.constraint_type, kcu.column_name
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = 'public' AND tc.table_name = ${t};
    `;
    console.log(`\n  Table ${t} constraints:`);
    for (const c of constraints) {
      console.log(`    - [${c.constraint_type}] ${c.constraint_name} on column: ${c.column_name}`);
    }
  }

  // 4. Indexes Audit
  console.log("\n--- 4. INDEXES AUDIT ---");
  for (const t of crmTables) {
    const indexes: any[] = await prisma.$queryRaw`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = ${t};
    `;
    console.log(`\n  Table ${t} indexes (${indexes.length}):`);
    for (const idx of indexes) {
      console.log(`    - ${idx.indexname}: ${idx.indexdef}`);
    }
  }

  // 5. Query counts
  console.log("\n--- 5. LIVE RECORD COUNTS IN POSTGRESQL ---");
  const [contractsCount, quotationsCount, tasksCount, notesCount, attachmentsCount, reportsCount, classificationsCount] = await Promise.all([
    prisma.crmContract.count(),
    prisma.crmQuotation.count(),
    prisma.crmTask.count(),
    prisma.crmNote.count(),
    prisma.crmAttachment.count(),
    prisma.crmClientReport.count(),
    prisma.crmContactClassification.count(),
  ]);

  console.log(`  CrmContract rows: ${contractsCount}`);
  console.log(`  CrmQuotation rows: ${quotationsCount}`);
  console.log(`  CrmTask rows: ${tasksCount}`);
  console.log(`  CrmNote rows: ${notesCount}`);
  console.log(`  CrmAttachment rows: ${attachmentsCount}`);
  console.log(`  CrmClientReport rows: ${reportsCount}`);
  console.log(`  CrmContactClassification rows: ${classificationsCount}`);

  console.log("\n===============================================================================");
  console.log("   DATABASE AUDIT RESULT: 100% VERIFIED — ALL 7 CRM TABLES ACTIVE IN POSTGRESQL");
  console.log("===============================================================================");
}

verifyDatabaseTables()
  .catch((e) => {
    console.error("DB Verification Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
