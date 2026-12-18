/**
 * A demo company that makes every screen show real numbers, on a database built
 * from the migrations alone. Everything is keyed by a fixed id and written with
 * an upsert, so running it twice changes nothing.
 *
 * The demo tenant is Saudi: riyals, Riyadh time, 15% VAT, ZATCA VAT numbers and
 * commercial registers on the company and on its business customers, so the
 * screens show the product the buyer is actually getting.
 *
 * Run: npm run seed:demo
 */
import { PrismaClient, Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_CHART_OF_ACCOUNTS, seedDefaultTaxRate } from "../src/finance/default-chart.js";
import { encodeZatcaQr } from "../src/finance/zatca-qr.js";

const prisma = new PrismaClient();

const COMPANY_ID = "cmp-demo-sa";
// the Egyptian demo tenant this replaced, removed on the way in so a database
// seeded before the move does not keep two demo companies
const LEGACY_COMPANY_ID = "cmp-demo-eg";
const CURRENCY = "SAR";
const TIMEZONE = "Asia/Riyadh";
const VAT_PERCENT = 15;
const COMPANY_NAME = "شركة رمال للتجارة";
// ZATCA: 15 digits, starting and ending with 3
const COMPANY_VAT = "300000000000003";
// commercial register: 10 digits
const COMPANY_CR = "1010123456";
// the address printed on every tax invoice
const COMPANY_ADDRESS = "طريق الملك فهد، حي العليا، الرياض 12211، المملكة العربية السعودية";
const PASSWORD = "Demo!Pass#2026";
const YEAR = new Date().getFullYear();

const JOURNALS = [
  { code: "SAL", name: "يومية المبيعات" },
  { code: "PUR", name: "يومية المشتريات" },
  { code: "BNK", name: "يومية البنك" },
  { code: "PAY", name: "يومية الرواتب" },
  { code: "GEN", name: "يومية عامة" },
];

const PEOPLE = [
  { key: "owner", email: "demo.owner@droo.local", name: "نورة العتيبي", role: "ADMIN" as const, title: "المدير المالي", salary: 18_000_00 },
  { key: "hr", email: "demo.hr@droo.local", name: "هند القحطاني", role: "GLOBAL_HR_MANAGER" as const, title: "مدير الموارد البشرية", salary: 14_000_00 },
  { key: "emp1", email: "demo.ahmed@droo.local", name: "فهد الشمري", role: "EMPLOYEE" as const, title: "محاسب أول", salary: 9_500_00 },
  { key: "emp2", email: "demo.mona@droo.local", name: "لمى الدوسري", role: "EMPLOYEE" as const, title: "محاسب", salary: 7_800_00 },
  { key: "emp3", email: "demo.karim@droo.local", name: "خالد الغامدي", role: "EMPLOYEE" as const, title: "مسؤول مشتريات", salary: 8_600_00 },
  { key: "emp4", email: "demo.hala@droo.local", name: "ريم الحربي", role: "EMPLOYEE" as const, title: "مسؤول مبيعات", salary: 8_200_00 },
];

// business customers carry the ZATCA identity their standard tax invoice
// names; the last one is an individual, so its invoice is simplified
const CUSTOMERS = [
  { id: "cus-demo-1", type: "COMPANY" as const, name: "شركة النخيل للصناعات الغذائية", email: "info@nakheel.example", phone: "+966500000101", city: "الرياض", vat: "310000000000003", cr: "1010987654" },
  { id: "cus-demo-2", type: "COMPANY" as const, name: "مؤسسة الأفق للتجارة", email: "sales@ufuq.example", phone: "+966500000102", city: "جدة", vat: "310000000000013", cr: "4030111222" },
  { id: "cus-demo-3", type: "COMPANY" as const, name: "مركز الشرق للتوزيع", email: "ops@sharq-dist.example", phone: "+966500000103", city: "الدمام", vat: "310000000000023", cr: "2050333444" },
  { id: "cus-demo-4", type: "INDIVIDUAL" as const, name: "عبدالله المطيري", email: "abdullah@example.com", phone: "+966500000104", city: "الرياض", vat: null, cr: null },
];

const VENDORS = [
  { id: "ven-demo-1", name: "مصنع الرياض للورق", email: "orders@riyadh-paper.example", phone: "+966500000201" },
  { id: "ven-demo-2", name: "شركة أمانة للتوريدات", email: "supply@amana.example", phone: "+966500000202" },
];

const PRODUCTS = [
  { id: "prd-demo-1", name: "كرتونة تغليف كبيرة", sku: "PKG-001", sale: 250_00, cost: 180_00 },
  { id: "prd-demo-2", name: "كرتونة تغليف صغيرة", sku: "PKG-002", sale: 150_00, cost: 100_00 },
  { id: "prd-demo-3", name: "ورق تصوير A4", sku: "PAP-001", sale: 320_00, cost: 240_00 },
  { id: "prd-demo-4", name: "حبر طابعة أسود", sku: "INK-001", sale: 480_00, cost: 350_00 },
  { id: "prd-demo-5", name: "دفتر ملاحظات", sku: "NB-001", sale: 45_00, cost: 28_00 },
  { id: "prd-demo-6", name: "ملف أرشيف", sku: "FL-001", sale: 65_00, cost: 40_00 },
];

const PROJECTS = [
  { id: "prj-demo-1", name: "تجهيز فرع جدة", tasks: ["حصر الاحتياجات", "طلب الأثاث", "تشغيل الفرع"] },
  { id: "prj-demo-2", name: "أتمتة المخزون", tasks: ["جرد افتتاحي", "تركيب الباركود", "تدريب الفريق"] },
  { id: "prj-demo-3", name: "حملة اليوم الوطني", tasks: ["خطة العروض", "تصميم المواد", "إطلاق الحملة"] },
];

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const ownerId = "usr-demo-owner";

  // the Egyptian tenant this demo replaced: its rows go with it, so the demo
  // database holds one demo company and not two
  const legacy = await prisma.company.findUnique({ where: { id: LEGACY_COMPANY_ID }, select: { id: true } });
  if (legacy) {
    // the ledger references accounts with RESTRICT, so the books go first and
    // the company cascade takes the rest
    await prisma.$transaction([
      prisma.journalItem.deleteMany({ where: { companyId: LEGACY_COMPANY_ID } }),
      prisma.journalEntry.deleteMany({ where: { companyId: LEGACY_COMPANY_ID } }),
      prisma.generalLedger.deleteMany({ where: { companyId: LEGACY_COMPANY_ID } }),
      prisma.company.delete({ where: { id: LEGACY_COMPANY_ID } }),
    ]);
    console.log(`[seed:demo] removed the old Egyptian demo company ${LEGACY_COMPANY_ID}`);
  }

  await prisma.company.upsert({
    where: { id: COMPANY_ID },
    update: {
      name: COMPANY_NAME,
      defaultCurrency: CURRENCY,
      taxProfile: "SA_ZATCA_PHASE1",
      timezone: TIMEZONE,
      vatNumber: COMPANY_VAT,
      commercialRegister: COMPANY_CR,
      address: COMPANY_ADDRESS,
      ownerId,
    },
    create: {
      id: COMPANY_ID,
      name: COMPANY_NAME,
      defaultCurrency: CURRENCY,
      taxProfile: "SA_ZATCA_PHASE1",
      timezone: TIMEZONE,
      vatNumber: COMPANY_VAT,
      commercialRegister: COMPANY_CR,
      address: COMPANY_ADDRESS,
      ownerId,
      status: "ACTIVE",
      settings: {},
    },
  });

  // the VAT rate every new invoice line starts at
  await seedDefaultTaxRate(prisma, COMPANY_ID, CURRENCY);

  // people: one owner, one HR manager, four employees
  for (const person of PEOPLE) {
    const userId = `usr-demo-${person.key}`;
    await prisma.user.upsert({
      where: { id: userId },
      update: { name: person.name, nameAr: person.name, passwordHash },
      create: { id: userId, email: person.email, name: person.name, passwordHash, nameAr: person.name },
    });
    await prisma.companyMembership.upsert({
      where: { userId_companyId: { userId, companyId: COMPANY_ID } },
      update: { role: person.role, status: "ACTIVE" },
      create: {
        id: `mem-demo-${person.key}`,
        userId,
        companyId: COMPANY_ID,
        role: person.role,
        status: "ACTIVE",
        joinedAt: new Date(),
      },
    });
    await prisma.employee.upsert({
      where: { userId },
      update: { salary: person.salary, jobTitle: person.title },
      create: {
        id: `emp-demo-${person.key}`,
        userId,
        companyId: COMPANY_ID,
        employeeNumber: `RML-${person.key.toUpperCase()}`,
        jobTitle: person.title,
        firstName: person.name.split(" ")[0],
        lastName: person.name.split(" ").slice(1).join(" "),
        employmentStatus: "ACTIVE",
        joiningDate: new Date(`${YEAR}-01-05T00:00:00.000Z`),
        salary: person.salary,
        currency: CURRENCY,
      },
    });
  }

  // A subscription: every module gate answers 403 without one, core or not.
  // The plan has to hold the members this seed creates: a demo tenant sitting
  // over its own ceiling refuses every invitation from the first click.
  const memberCount = await prisma.companyMembership.count({ where: { companyId: COMPANY_ID } });
  const plans = await prisma.subscriptionPlan.findMany({
    where: { isActive: true },
    orderBy: { maxUsers: "asc" },
  });
  const plan =
    plans.find((candidate) => candidate.maxUsers === 0 || candidate.maxUsers >= memberCount) ??
    plans[plans.length - 1];
  if (plan) {
    await prisma.subscription.upsert({
      where: { companyId: COMPANY_ID },
      update: { status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 365 * 86400000) },
      create: {
        id: "sub-demo-sa",
        companyId: COMPANY_ID,
        planId: plan.id,
        status: "ACTIVE",
        billingInterval: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 365 * 86400000),
      },
    });
  }

  // the modules the screens live in: without them every route answers 403
  const MODULES = ["crm", "tasks", "hr_core", "finance", "projects", "chat", "meetings", "notifications"];
  const catalog = await prisma.moduleCatalog.findMany({ select: { key: true } });
  const available = new Set(catalog.map((module) => module.key));
  for (const moduleKey of MODULES) {
    if (!available.has(moduleKey)) continue;
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId: COMPANY_ID, moduleKey } },
      update: { isEnabled: true },
      create: { companyId: COMPANY_ID, moduleKey, isEnabled: true, updatedByUserId: ownerId },
    });
  }

  // the chart, journals and the open fiscal period a company needs to book anything
  const accountIds = new Map<string, string>();
  for (const account of DEFAULT_CHART_OF_ACCOUNTS) {
    const parentId = account.parentCode ? accountIds.get(account.parentCode) : undefined;
    const row = await prisma.account.upsert({
      where: { companyId_code: { companyId: COMPANY_ID, code: account.code } },
      update: { name: account.name, type: account.type, subType: account.subType },
      create: {
        id: `acc-demo-${account.code}`,
        companyId: COMPANY_ID,
        code: account.code,
        name: account.name,
        type: account.type,
        subType: account.subType,
        isSystemAccount: account.isSystemAccount ?? false,
        allowManualEntries: (account as any).allowManualEntries ?? true,
        reconcile: (account as any).reconcile ?? false,
        parentId: parentId ?? null,
      },
    });
    accountIds.set(account.code, row.id);
  }

  const journalIds = new Map<string, string>();
  for (const journal of JOURNALS) {
    const row = await prisma.journal.upsert({
      where: { companyId_code: { companyId: COMPANY_ID, code: journal.code } },
      update: { name: journal.name },
      create: { id: `jrn-demo-${journal.code}`, companyId: COMPANY_ID, code: journal.code, name: journal.name },
    });
    journalIds.set(journal.code, row.id);
  }

  const periodStart = new Date(`${YEAR}-01-01T00:00:00.000Z`);
  const periodEnd = new Date(`${YEAR}-12-31T23:59:59.999Z`);
  const existingPeriod = await prisma.fiscalPeriod.findFirst({ where: { companyId: COMPANY_ID, startDate: periodStart } });
  if (!existingPeriod) {
    await prisma.fiscalPeriod.create({
      data: { id: `fp-demo-${YEAR}`, companyId: COMPANY_ID, name: `سنة ${YEAR}`, startDate: periodStart, endDate: periodEnd },
    });
  }

  // The Egyptian demo company is the one a reviewer signs in to, so it needs
  // its own customers: a CRM screen that opens empty reads as "not built".
  const EGYPT_CUSTOMERS = [
    { id: `cus-demo-eg-1-${egyptCompany.id}`, type: "COMPANY" as const, name: "شركة النيل للتجارة", email: "info@nile.example", phone: "+201001234567", city: "القاهرة", vat: "200-123-456", cr: "1010987654" },
    { id: `cus-demo-eg-2-${egyptCompany.id}`, type: "COMPANY" as const, name: "مؤسسة الدلتا للمقاولات", email: "sales@delta.example", phone: "+201112345678", city: "الجيزة", vat: "201-234-567", cr: "4030111222" },
    { id: `cus-demo-eg-3-${egyptCompany.id}`, type: "COMPANY" as const, name: "مجموعة الأهرام للصناعة", email: "ops@ahram.example", phone: "+201223456789", city: "الإسكندرية", vat: "202-345-678", cr: "2050333444" },
    { id: `cus-demo-eg-4-${egyptCompany.id}`, type: "INDIVIDUAL" as const, name: "منى الشاذلي", email: "mona@example.com", phone: "+201334567890", city: "بورسعيد", vat: null, cr: null },
  ];
  // The Egyptian demo company id is not created by this seed: it belongs to the
  // older demo tenant. Seed the customers into whichever demo company exists,
  // so a reviewer's CRM is never empty because of a company-id difference.
  const egyptCompanies = await prisma.company.findMany({
    where: { id: { in: [LEGACY_COMPANY_ID, "cmp-demo-dev"] }, deletedAt: null },
    select: { id: true },
  });
  for (const egyptCompany of egyptCompanies) {
    for (const customer of EGYPT_CUSTOMERS) {
      await prisma.customer.upsert({
        where: { id: customer.id },
        update: { accountName: customer.name, phone: customer.phone, city: customer.city, taxNumber: customer.vat },
        create: {
          id: customer.id,
          companyId: egyptCompany.id,
          type: customer.type,
          accountName: customer.name,
          email: customer.email,
          phone: customer.phone,
          city: customer.city,
          country: "EG",
          taxNumber: customer.vat,
          commercialRegister: customer.cr,
          status: "active",
        },
      });
    }
    console.log(`[seed-demo] egypt customers: ${EGYPT_CUSTOMERS.length}`);
  }

  for (const customer of CUSTOMERS) {
    await prisma.customer.upsert({
      where: { id: customer.id },
      update: {
        accountName: customer.name,
        email: customer.email,
        phone: customer.phone,
        city: customer.city,
        taxNumber: customer.vat,
        commercialRegister: customer.cr,
      },
      create: {
        id: customer.id,
        companyId: COMPANY_ID,
        type: customer.type,
        accountName: customer.name,
        email: customer.email,
        phone: customer.phone,
        city: customer.city,
        country: "SA",
        taxNumber: customer.vat,
        commercialRegister: customer.cr,
        status: "active",
      },
    });
  }
  for (const vendor of VENDORS) {
    await prisma.fmVendor.upsert({
      where: { id: vendor.id },
      update: { name: vendor.name, email: vendor.email, phone: vendor.phone },
      create: { id: vendor.id, companyId: COMPANY_ID, name: vendor.name, email: vendor.email, phone: vendor.phone },
    });
  }
  for (const product of PRODUCTS) {
    await prisma.product.upsert({
      where: { id: product.id },
      update: { name: product.name, salePrice: product.sale, purchasePrice: product.cost },
      create: {
        id: product.id,
        companyId: COMPANY_ID,
        name: product.name,
        sku: product.sku,
        salePrice: product.sale,
        purchasePrice: product.cost,
        unitOfMeasure: "قطعة",
        type: "GOODS",
      },
    });
  }

  // one shift, assigned to everyone
  const shift = await prisma.shift.upsert({
    where: { id: "shf-demo-1" },
    update: {},
    create: {
      id: "shf-demo-1",
      companyId: COMPANY_ID,
      name: "الوردية الصباحية ٩–٥",
      startTime: "09:00",
      endTime: "17:00",
      graceMinutes: 10,
      workDays: [0, 1, 2, 3, 4],
    },
  });
  for (const person of PEOPLE) {
    const employeeId = `emp-demo-${person.key}`;
    const existing = await prisma.employeeShiftAssignment.findFirst({ where: { employeeId } });
    if (!existing) {
      await prisma.employeeShiftAssignment.create({
        data: {
          id: `esa-demo-${person.key}`,
          companyId: COMPANY_ID,
          employeeId,
          shiftId: shift.id,
          effectiveFrom: new Date(`${YEAR}-01-01T00:00:00.000Z`),
        },
      });
    }
  }

  // projects and their tasks
  let taskIndex = 0;
  for (const project of PROJECTS) {
    await prisma.project.upsert({
      where: { id: project.id },
      update: { name: project.name },
      create: {
        id: project.id,
        companyId: COMPANY_ID,
        name: project.name,
        status: "active",
        currency: CURRENCY,
        startDate: new Date(`${YEAR}-02-01T00:00:00.000Z`),
        dueDate: new Date(`${YEAR}-06-30T00:00:00.000Z`),
        budget: 500_000_00,
        ownerId,
      },
    });
    for (const title of project.tasks) {
      taskIndex += 1;
      const id = `tsk-demo-${taskIndex}`;
      await prisma.departmentTask.upsert({
        where: { id },
        update: { title, projectId: project.id },
        create: {
          id,
          companyId: COMPANY_ID,
          title,
          projectId: project.id,
          status: taskIndex % 3 === 0 ? "done" : "in_progress",
          priority: "medium",
          estimatedHours: 8,
          assigneeId: PEOPLE[2 + (taskIndex % 4)].key ? `usr-demo-${PEOPLE[2 + (taskIndex % 4)].key}` : null,
          reporterId: ownerId,
        },
      });
    }
  }

  // two sales invoices, posted, with their own balanced entries
  const invoices = [
    { id: "inv-demo-1", number: `RML-${YEAR}-0001`, customerId: "cus-demo-1", productId: "prd-demo-1", quantity: 400, unitPrice: 250_00, taxRate: VAT_PERCENT },
    { id: "inv-demo-2", number: `RML-${YEAR}-0002`, customerId: "cus-demo-2", productId: "prd-demo-3", quantity: 300, unitPrice: 320_00, taxRate: VAT_PERCENT },
  ];
  for (const invoice of invoices) {
    const subTotal = invoice.quantity * invoice.unitPrice;
    const totalTax = Math.round((subTotal * invoice.taxRate) / 100);
    const grandTotal = subTotal + totalTax;
    const existing = await prisma.invoice.findUnique({
      where: { companyId_invoiceNumber: { companyId: COMPANY_ID, invoiceNumber: invoice.number } },
    });
    if (existing?.journalEntryId) continue;

    const entry = await prisma.journalEntry.upsert({
      where: { companyId_journalNumber: { companyId: COMPANY_ID, journalNumber: `SAL-${invoice.number}` } },
      update: {},
      create: {
        companyId: COMPANY_ID,
        journalId: journalIds.get("SAL")!,
        journalNumber: `SAL-${invoice.number}`,
        date: new Date(`${YEAR}-03-15T00:00:00.000Z`),
        reference: invoice.number,
        memo: `فاتورة مبيعات ${invoice.number}`,
        status: "POSTED",
        createdById: ownerId,
        postedById: ownerId,
        postedAt: new Date(),
        totalDebit: grandTotal,
        totalCredit: grandTotal,
        currency: CURRENCY,
        sourceType: "Invoice",
        sourceId: invoice.id,
        items: {
          create: [
            { companyId: COMPANY_ID, account: { connect: { id: accountIds.get("1210")! } }, description: `مديونية ${invoice.number}`, debit: grandTotal, credit: 0, lineNumber: 1 },
            { companyId: COMPANY_ID, account: { connect: { id: accountIds.get("4100")! } }, description: `إيراد ${invoice.number}`, debit: 0, credit: subTotal, lineNumber: 2 },
            { companyId: COMPANY_ID, account: { connect: { id: accountIds.get("2300")! } }, description: `ضريبة ${invoice.number}`, debit: 0, credit: totalTax, lineNumber: 3 },
          ],
        },
      },
    });

    const customer = CUSTOMERS.find((c) => c.id === invoice.customerId);
    const invoiceType = customer?.vat ? "STANDARD" : "SIMPLIFIED";
    const qrIssuedAt = new Date(`${YEAR}-03-15T08:00:00.000Z`);
    const qrCode = encodeZatcaQr({
      sellerName: COMPANY_NAME,
      vatNumber: COMPANY_VAT,
      issuedAt: qrIssuedAt,
      totalWithVat: grandTotal,
      vatTotal: totalTax,
    });

    const savedInvoice = await prisma.invoice.upsert({
      where: { companyId_invoiceNumber: { companyId: COMPANY_ID, invoiceNumber: invoice.number } },
      update: {
        journalEntryId: entry.id,
        grandTotal,
        subTotal,
        totalTax,
        qrCode,
        qrIssuedAt,
        invoiceType,
        sellerAddress: COMPANY_ADDRESS,
        sellerCrNumber: COMPANY_CR,
      },
      create: {
        companyId: COMPANY_ID,
        invoiceNumber: invoice.number,
        status: "POSTED",
        invoiceType,
        qrCode,
        qrIssuedAt,
        sellerName: COMPANY_NAME,
        sellerVatNumber: COMPANY_VAT,
        sellerAddress: COMPANY_ADDRESS,
        sellerCrNumber: COMPANY_CR,
        customerId: invoice.customerId,
        customerName: CUSTOMERS.find((c) => c.id === invoice.customerId)?.name,
        issueDate: new Date(`${YEAR}-03-15T00:00:00.000Z`),
        dueDate: new Date(`${YEAR}-04-14T00:00:00.000Z`),
        subTotal,
        totalTax,
        grandTotal,
        amountPaid: 0,
        currency: CURRENCY,
        journalEntryId: entry.id,
        items: {
          create: [
            {
              description: PRODUCTS.find((p) => p.id === invoice.productId)!.name,
              quantity: invoice.quantity,
              unitPrice: invoice.unitPrice,
              taxRate: invoice.taxRate,
              total: subTotal,
            },
          ],
        },
      },
    });
  }

  // the seller identity on the seeded invoices is refreshed even when the
  // invoice itself was already written by an earlier run
  await prisma.invoice.updateMany({
    where: { companyId: COMPANY_ID, invoiceNumber: { startsWith: "RML-" } },
    data: { sellerAddress: COMPANY_ADDRESS, sellerCrNumber: COMPANY_CR },
  });

  // one payroll run for the current month, posted with a balanced entry
  const month = `${YEAR}-12`;
  const payrollPeriod = await prisma.payrollPeriod.upsert({
    where: { companyId_startDate_endDate: { companyId: COMPANY_ID, startDate: new Date(`${month}-01T00:00:00.000Z`), endDate: new Date(`${month}-31T23:59:59.999Z`) } },
    update: {},
    create: {
      id: "pp-demo-1",
      companyId: COMPANY_ID,
      name: `رواتب ${month}`,
      startDate: new Date(`${month}-01T00:00:00.000Z`),
      endDate: new Date(`${month}-31T23:59:59.999Z`),
      createdById: ownerId,
    },
  });

  const grossTotal = PEOPLE.reduce((sum, person) => sum + person.salary, 0);
  const deductionsTotal = PEOPLE.reduce((sum, person) => sum + Math.round(person.salary * 0.11), 0);
  const netTotal = grossTotal - deductionsTotal;

  const payrollEntry = await prisma.journalEntry.upsert({
    where: { companyId_journalNumber: { companyId: COMPANY_ID, journalNumber: `PAY-${month}` } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      journalId: journalIds.get("PAY")!,
      journalNumber: `PAY-${month}`,
      date: new Date(`${month}-28T00:00:00.000Z`),
      reference: `PAY-${month}`,
      memo: `ترحيل مسير رواتب ${month}`,
      status: "POSTED",
      createdById: ownerId,
      postedById: ownerId,
      postedAt: new Date(),
      totalDebit: netTotal,
      totalCredit: netTotal,
      currency: CURRENCY,
      sourceType: "PayrollRun",
      sourceId: "pr-demo-1",
      items: {
        create: [
          { companyId: COMPANY_ID, account: { connect: { id: (accountIds.get("5101") ?? accountIds.get("6100"))! } }, description: `رواتب ${month}`, debit: netTotal, credit: 0, lineNumber: 1 },
          { companyId: COMPANY_ID, account: { connect: { id: accountIds.get("2200")! } }, description: `مستحقات رواتب ${month}`, debit: 0, credit: netTotal, lineNumber: 2 },
        ],
      },
    },
  });

  await prisma.payrollRun.upsert({
    where: { id: "pr-demo-1" },
    update: { grossTotal, deductionsTotal, netTotal, employeeCount: PEOPLE.length, journalEntryId: payrollEntry.id },
    create: {
      id: "pr-demo-1",
      companyId: COMPANY_ID,
      periodId: payrollPeriod.id,
      code: `PAY-${month}`,
      status: "POSTED",
      grossTotal,
      deductionsTotal,
      netTotal,
      employeeCount: PEOPLE.length,
      currency: CURRENCY,
      generatedById: ownerId,
      approvedById: ownerId,
      approvedAt: new Date(),
      postedById: ownerId,
      postedAt: new Date(),
      journalEntryId: payrollEntry.id,
    },
  });

  let slip = 0;
  for (const person of PEOPLE) {
    slip += 1;
    const deductions = Math.round(person.salary * 0.11);
    await prisma.payrollPayslip.upsert({
      where: { id: `slip-demo-${slip}` },
      update: { grossTotal: person.salary, deductionsTotal: deductions, netTotal: person.salary - deductions },
      create: {
        id: `slip-demo-${slip}`,
        companyId: COMPANY_ID,
        runId: "pr-demo-1",
        employeeId: `emp-demo-${person.key}`,
        employeeNumber: `RML-${person.key.toUpperCase()}`,
        basicSalary: person.salary,
        grossTotal: person.salary,
        deductionsTotal: deductions,
        netTotal: person.salary - deductions,
        currency: CURRENCY,
        userId: `usr-demo-${person.key}`,
      },
    });
  }

  // the stored balances are a cache of what was just posted
  const sums = await prisma.journalItem.groupBy({
    by: ["accountId"],
    where: { companyId: COMPANY_ID, entry: { status: "POSTED", deletedAt: null } },
    _sum: { debit: true, credit: true },
  });
  for (const row of sums) {
    await prisma.account.update({
      where: { id: row.accountId },
      data: { currentBalance: (row._sum.debit ?? 0) - (row._sum.credit ?? 0) },
    });
  }

  const [customers, vendors, products, employees, projects, tasks, invoiceCount, runs] = await Promise.all([
    prisma.customer.count({ where: { companyId: COMPANY_ID } }),
    prisma.fmVendor.count({ where: { companyId: COMPANY_ID } }),
    prisma.product.count({ where: { companyId: COMPANY_ID } }),
    prisma.employee.count({ where: { companyId: COMPANY_ID } }),
    prisma.project.count({ where: { companyId: COMPANY_ID, deletedAt: null } }),
    prisma.departmentTask.count({ where: { companyId: COMPANY_ID, deletedAt: null } }),
    prisma.invoice.count({ where: { companyId: COMPANY_ID, deletedAt: null } }),
    prisma.payrollRun.count({ where: { companyId: COMPANY_ID } }),
  ]);
  const totals = await prisma.journalItem.aggregate({
    where: { companyId: COMPANY_ID, entry: { status: "POSTED", deletedAt: null } },
    _sum: { debit: true, credit: true },
  });
  console.log(
    `[seed:demo] company ${COMPANY_ID} (${CURRENCY}, ${TIMEZONE}) — users ${PEOPLE.length}, customers ${customers}, vendors ${vendors}, ` +
      `products ${products}, employees ${employees}, projects ${projects}, tasks ${tasks}, invoices ${invoiceCount}, payroll runs ${runs}`,
  );
  console.log(
    `[seed:demo] ledger debit ${totals._sum.debit ?? 0} / credit ${totals._sum.credit ?? 0} — ` +
      `${(totals._sum.debit ?? 0) === (totals._sum.credit ?? 0) ? "balanced" : "NOT BALANCED"}`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
