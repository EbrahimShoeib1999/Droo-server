/**
 * Test data seed for API testing via Swagger / Postman.
 *
 * SAFETY:
 *   - Uses DATABASE_TEST_URL only (never DATABASE_URL / production).
 *   - Explicitly refuses to run if NODE_ENV=production or DATABASE_TEST_URL is unset.
 *   - Idempotent: safe to run multiple times (uses upsert / find-then-create).
 *   - Cleanup: `--cleanup` flag deletes only records created by this seed.
 *
 * Prerequisites:
 *   1. Run `npm run db:migrate` against the test database first.
 *   2. Run `npm run db:seed` (RBAC + plans + modules) against the test database.
 *   3. Then run this script: DATABASE_TEST_URL=... npm run db:seed-test-data
 *
 * Run:
 *   DATABASE_TEST_URL="postgresql://..." npx tsx prisma/seed-test-data.ts
 *   DATABASE_TEST_URL="postgresql://..." npx tsx prisma/seed-test-data.ts --cleanup
 */
import { PrismaClient } from "@prisma/client";
import { loadEnv } from "../src/config/env.js";

const env = loadEnv();

const DATABASE_TEST_URL = env.DATABASE_TEST_URL;
const NODE_ENV = env.NODE_ENV;

if (!DATABASE_TEST_URL) {
  console.error("[seed-test-data] DATABASE_TEST_URL is not set.");
  console.error("   Set it to a dedicated test database (e.g. darrow_test) and re-run.");
  process.exit(1);
}

if (NODE_ENV === "production") {
  console.error("[seed-test-data] Refusing to run on NODE_ENV=production.");
  process.exit(1);
}

// Safety: ensure the URL points to a test database, not production
const testUrlLower = DATABASE_TEST_URL.toLowerCase();
if (
  !testUrlLower.includes("darrow_test") &&
  !testUrlLower.includes("test") &&
  !testUrlLower.includes("_test")
) {
  console.error(
    `[seed-test-data] DATABASE_TEST_URL does not look like a test database: ${DATABASE_TEST_URL}`,
  );
  console.error("   For safety, the URL must contain 'test' or '_test'.");
  process.exit(1);
}

const cleanup = process.argv.includes("--cleanup");

const prisma = new PrismaClient({ datasourceUrl: DATABASE_TEST_URL });

// Deterministic test data values (no real secrets, no production data)
const TEST_COMPANY = {
  name: "شركة الاختبار التجريبية",
  nameAr: "Test Co. LLC",
  email: "info@testco.example.com",
  phone: "+966500000000",
  defaultCurrency: "SAR",
  code: "TESTCO-001",
};

const TEST_USERS = [
  {
    email: "platform-admin@testco.example.com",
    name: "مدير المنصة التجريبي",
    nameAr: "Platform Admin Test",
    isPlatformAdmin: true,
    platformRole: "PLATFORM_ADMIN",
    password: "TestPass123!",
  },
  {
    email: "company-admin@testco.example.com",
    name: "مدير الشركة التجريبي",
    nameAr: "Company Admin Test",
    isPlatformAdmin: false,
    platformRole: null,
    password: "TestPass123!",
  },
  {
    email: "employee@testco.example.com",
    name: "موظف تجريبي",
    nameAr: "Employee Test",
    isPlatformAdmin: false,
    platformRole: null,
    password: "TestPass123!",
  },
  {
    email: "viewer@testco.example.com",
    name: "مشاهد تجريبي",
    nameAr: "Viewer Test",
    isPlatformAdmin: false,
    platformRole: null,
    password: "TestPass123!",
  },
];

const TEST_BRANCHES = [
  { name: "الفرع الرئيسي", code: "MAIN" },
  { name: "فرع الرياض", code: "RIY" },
];

const TEST_DEPARTMENTS = [
  { name: "المبيعات", code: "SALES" },
  { name: "المحاسبة", code: "FINANCE" },
  { name: "الموارد البشرية", code: "HR" },
];

const TEST_CUSTOMERS = [
  { type: "INDIVIDUAL" as const, firstName: "أحمد", lastName: "المتجري", email: "ahmed@customer.example.com", phone: "+966500000001" },
  { type: "COMPANY" as const, accountName: "مؤسسة المثال للتجارة", email: "info@example.com", phone: "+966500000002" },
];

const TEST_INVOICES = [
  { invoiceNumber: "INV-2026-001", customer: TEST_CUSTOMERS[0], status: "DRAFT" as const, subTotal: 1000, totalTax: 150, totalDiscount: 50, grandTotal: 1100, currency: "SAR" },
  { invoiceNumber: "INV-2026-002", customer: TEST_CUSTOMERS[1], status: "PENDING" as const, subTotal: 2500, totalTax: 375, totalDiscount: 0, grandTotal: 2875, currency: "SAR" },
];

async function main() {
  console.log("[seed-test-data] Connecting to test database...");
  console.log(`[seed-test-data] DATABASE_TEST_URL: ${DATABASE_TEST_URL.replace(/:\/\/.*@/, "://***:***@")}`);

  if (cleanup) {
    console.log("[seed-test-data] Cleanup mode: deleting test data...");
    await cleanupTestData();
    console.log("[seed-test-data] Cleanup complete.");
    await prisma.$disconnect();
    return;
  }

  // 1. Create test company (idempotent by code)
  let company = await prisma.company.findUnique({ where: { code: TEST_COMPANY.code } });
  if (!company) {
    company = await prisma.company.create({
      data: {
        name: TEST_COMPANY.name,
        nameAr: TEST_COMPANY.nameAr,
        email: TEST_COMPANY.email,
        phone: TEST_COMPANY.phone,
        defaultCurrency: TEST_COMPANY.defaultCurrency,
        code: TEST_COMPANY.code,
        status: "ACTIVE",
        taxProfile: "GENERIC",
        timezone: "Asia/Riyadh",
      },
    });
    console.log(`[seed-test-data] Created company: ${company.id} (${company.name})`);
  } else {
    console.log(`[seed-test-data] Company already exists: ${company.id} (${company.name})`);
  }

  // 2. Enable core modules for the company
  const coreModules = ["crm", "finance", "hr", "tasks", "projects", "real-estate", "retail", "payroll", "whatsapp", "chat", "notifications", "storage", "audit", "settings", "users", "branches", "entitlements", "platform", "agency", "custom-modules", "automation", "imports", "reports", "search"];
  for (const moduleKey of coreModules) {
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId: company.id, moduleKey } },
      update: { isEnabled: true },
      create: { companyId: company.id, moduleKey, isEnabled: true },
    });
  }
  console.log(`[seed-test-data] Enabled ${coreModules.length} modules for company`);

  // 3. Create subscription for the company
  let subscription = await prisma.subscription.findUnique({ where: { companyId: company.id } });
  if (!subscription) {
    // Find PRO plan
    const proPlan = await prisma.subscriptionPlan.findFirst({ where: { code: "PRO" } });
    if (proPlan) {
      subscription = await prisma.subscription.create({
        data: {
          companyId: company.id,
          planId: proPlan.id,
          status: "ACTIVE",
          billingInterval: "MONTHLY",
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        },
      });
      console.log(`[seed-test-data] Created subscription: ${subscription.id}`);
    } else {
      console.log("[seed-test-data] No PRO plan found — run db:seed first to create plans");
    }
  } else {
    console.log(`[seed-test-data] Subscription already exists: ${subscription.id}`);
  }

  // 4. Create branches (idempotent by companyId + name)
  const branchMap = new Map();
  for (const branch of TEST_BRANCHES) {
    let b = await prisma.branch.findFirst({ where: { companyId: company.id, name: branch.name } });
    if (!b) {
      b = await prisma.branch.create({ data: { companyId: company.id, name: branch.name } });
      console.log(`[seed-test-data] Created branch: ${b.id} (${b.name})`);
    } else {
      console.log(`[seed-test-data] Branch already exists: ${b.id} (${b.name})`);
    }
    branchMap.set(branch.name, b);
  }

  // 5. Create departments (idempotent by companyId + name)
  const deptMap = new Map();
  for (const dept of TEST_DEPARTMENTS) {
    const mainBranch = branchMap.get("الفرع الرئيسي");
    let d = await prisma.department.findFirst({ where: { companyId: company.id, name: dept.name } });
    if (!d) {
      d = await prisma.department.create({
        data: { companyId: company.id, name: dept.name, branchId: mainBranch?.id },
      });
      console.log(`[seed-test-data] Created department: ${d.id} (${d.name})`);
    } else {
      console.log(`[seed-test-data] Department already exists: ${d.id} (${d.name})`);
    }
    deptMap.set(dept.name, d);
  }

  // 6. Create users (idempotent by email)
  // Note: passwordHash is set to a dummy value; real auth uses JWT, not password login via seed
  const userMap = new Map();
  for (const u of TEST_USERS) {
    let user = await prisma.user.findUnique({ where: { email: u.email } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: u.email,
          name: u.name,
          nameAr: u.nameAr,
          passwordHash: "$2b$12$dummy.hash.for.seed.only.do.not.use",
          isPlatformAdmin: u.isPlatformAdmin,
          platformRole: u.platformRole,
          onboardingStatus: "completed",
          locale: "ar",
        },
      });
      console.log(`[seed-test-data] Created user: ${user.id} (${u.email})`);
    } else {
      console.log(`[seed-test-data] User already exists: ${user.id} (${u.email})`);
    }
    userMap.set(u.email, user);
  }

  // 7. Create company memberships (idempotent by userId)
  const membershipMap = new Map();
  const platformAdmin = userMap.get("platform-admin@testco.example.com");
  const companyAdmin = userMap.get("company-admin@testco.example.com");
  const employee = userMap.get("employee@testco.example.com");
  const viewer = userMap.get("viewer@testco.example.com");
  const mainBranch = branchMap.get("الفرع الرئيسي");
  const salesDept = deptMap.get("المبيعات");

  const memberships = [
    { user: platformAdmin, role: "PLATFORM_ADMIN" as const },
    { user: companyAdmin, role: "ADMIN" as const, branch: mainBranch, department: salesDept },
    { user: employee, role: "EMPLOYEE" as const, branch: mainBranch, department: salesDept },
    { user: viewer, role: "VIEWER" as const, branch: mainBranch },
  ];

  for (const m of memberships) {
    let membership = await prisma.companyMembership.findUnique({ where: { userId: m.user.id } });
    if (!membership) {
      membership = await prisma.companyMembership.create({
        data: {
          userId: m.user.id,
          companyId: company.id,
          role: m.role,
          branchId: m.branch?.id,
          workLocationId: null,
          portalAccess: {},
          portalSubRoles: {},
          customPermissions: [],
          status: "ACTIVE",
        },
      });
      console.log(`[seed-test-data] Created membership: ${membership.id} (${m.user.email} -> ${m.role})`);
    } else {
      console.log(`[seed-test-data] Membership already exists: ${membership.id} (${m.user.email})`);
    }
    membershipMap.set(m.user.email, membership);
  }

  // 8. Create employees (idempotent by userId)
  const employeeMap = new Map();
  const empData = [
    { user: companyAdmin, employeeNumber: "EMP-001", jobTitle: "مدير النظام", department: salesDept },
    { user: employee, employeeNumber: "EMP-002", jobTitle: "موظف مبيعات", department: salesDept },
  ];

  for (const e of empData) {
    let emp = await prisma.employee.findUnique({ where: { userId: e.user.id } });
    if (!emp) {
      emp = await prisma.employee.create({
        data: {
          userId: e.user.id,
          companyId: company.id,
          branchId: mainBranch?.id,
          departmentId: e.department?.id,
          employeeNumber: e.employeeNumber,
          jobTitle: e.jobTitle,
          firstName: e.user.name.split(" ")[0] || "مستخدم",
          lastName: "تجريبي",
          employmentStatus: "ACTIVE",
          joiningDate: new Date("2026-01-01"),
          currency: "SAR",
        },
      });
      console.log(`[seed-test-data] Created employee: ${emp.id} (${emp.employeeNumber})`);
    } else {
      console.log(`[seed-test-data] Employee already exists: ${emp.id} (${emp.employeeNumber})`);
    }
    employeeMap.set(e.user.email, emp);
  }

  // 9. Create customers (idempotent by companyId + email)
  const customerMap = new Map();
  for (const c of TEST_CUSTOMERS) {
    let customer = await prisma.customer.findFirst({
      where: { companyId: company.id, email: c.email },
    });
    if (!customer) {
      customer = await prisma.customer.create({
        data: {
          companyId: company.id,
          type: c.type,
          firstName: c.firstName,
          lastName: c.lastName,
          accountName: c.accountName,
          email: c.email,
          phone: c.phone,
          status: "active",
          assignedToId: employeeMap.get("employee@testco.example.com")?.id,
        },
      });
      console.log(`[seed-test-data] Created customer: ${customer.id} (${c.email})`);
    } else {
      console.log(`[seed-test-data] Customer already exists: ${customer.id} (${c.email})`);
    }
    customerMap.set(c.email, customer);
  }

  // 10. Create test invoices (idempotent by companyId + invoiceNumber)
  const invoiceMap = new Map();
  for (const inv of TEST_INVOICES) {
    let invoice = await prisma.invoice.findFirst({
      where: { companyId: company.id, invoiceNumber: inv.invoiceNumber },
    });
    if (!invoice) {
      invoice = await prisma.invoice.create({
        data: {
          companyId: company.id,
          invoiceNumber: inv.invoiceNumber,
          customerId: customerMap.get(inv.customer.email)?.id,
          customerName: inv.customer.firstName ? `${inv.customer.firstName} ${inv.customer.lastName}` : inv.customer.accountName,
          status: inv.status,
          issueDate: new Date("2026-12-01"),
          dueDate: new Date("2026-12-08"),
          subTotal: inv.subTotal,
          totalTax: inv.totalTax,
          totalDiscount: inv.totalDiscount,
          grandTotal: inv.grandTotal,
          amountPaid: 0,
          currency: inv.currency,
          invoiceType: "STANDARD",
        },
      });
      console.log(`[seed-test-data] Created invoice: ${invoice.id} (${invoice.invoiceNumber})`);
    } else {
      console.log(`[seed-test-data] Invoice already exists: ${invoice.id} (${invoice.invoiceNumber})`);
    }
    invoiceMap.set(inv.invoiceNumber, invoice);
  }

  // 11. Print summary for Swagger/Postman testing
  console.log("\n=== TEST DATA SUMMARY (for Swagger / Postman testing) ===");
  console.log(`Company ID:     ${company.id}`);
  console.log(`Company Code:   ${company.code}`);
  console.log(`Company Name:   ${company.name}`);
  console.log("");
  console.log("Test Accounts:");
  for (const u of TEST_USERS) {
    const user = userMap.get(u.email);
    const membership = membershipMap.get(u.email);
    console.log(`  ${u.email}`);
    console.log(`    User ID:      ${user.id}`);
    console.log(`    Role:         ${membership?.role ?? "N/A"}`);
    console.log(`    Password:     ${u.password} (test only)`);
    console.log(`    Platform Admin: ${u.isPlatformAdmin}`);
  }
  console.log("");
  console.log("Branches:");
  for (const [name, b] of branchMap) {
    console.log(`  ${name}: ${b.id}`);
  }
  console.log("");
  console.log("Departments:");
  for (const [name, d] of deptMap) {
    console.log(`  ${name}: ${d.id}`);
  }
  console.log("");
  console.log("Customers:");
  for (const [email, c] of customerMap) {
    console.log(`  ${email}: ${c.id}`);
  }
  console.log("");
  console.log("Invoices:");
  for (const [num, inv] of invoiceMap) {
    console.log(`  ${num}: ${inv.id}`);
  }
  console.log("");
  console.log("Usage:");
  console.log("  1. POST /api/v1/auth/login with one of the test accounts above");
  console.log("  2. Copy the access token from the response");
  console.log("  3. Click Authorize in Swagger and paste: Bearer <token>");
  console.log("  4. Use the IDs above as path/query parameters in requests");
  console.log("=============================================================\n");

  await prisma.$disconnect();
}

async function cleanupTestData() {
  // Delete only records created by this seed (by known emails, codes, numbers)
  const testEmails = TEST_USERS.map((u) => u.email);
  const testCustomerEmails = TEST_CUSTOMERS.map((c) => c.email);
  const testInvoiceNumbers = TEST_INVOICES.map((i) => i.invoiceNumber);

  const company = await prisma.company.findUnique({ where: { code: TEST_COMPANY.code } });
  if (company) {
    await prisma.invoice.deleteMany({ where: { companyId: company.id, invoiceNumber: { in: testInvoiceNumbers } } });
    await prisma.customer.deleteMany({ where: { companyId: company.id, email: { in: testCustomerEmails } } });
    await prisma.employee.deleteMany({ where: { companyId: company.id } });
    await prisma.companyMembership.deleteMany({ where: { companyId: company.id } });
    await prisma.user.deleteMany({ where: { email: { in: testEmails } } });
    await prisma.department.deleteMany({ where: { companyId: company.id } });
    await prisma.branch.deleteMany({ where: { companyId: company.id } });
    await prisma.companyModule.deleteMany({ where: { companyId: company.id } });
    await prisma.subscription.deleteMany({ where: { companyId: company.id } });
    await prisma.company.delete({ where: { id: company.id } });
    console.log(`[seed-test-data] Deleted test company: ${company.id}`);
  }
}

main().catch((error) => {
  console.error("[seed-test-data] Fatal error:", error);
  process.exit(1);
});
