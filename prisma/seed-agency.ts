/**
 * Marketing-agency demo tenant.
 *
 * Idempotent: re-running updates the same rows by their fixed ids. It writes only
 * to the database DATABASE_URL points at, and never touches production.
 *
 *   npm run seed:agency
 */
import { PrismaClient, Prisma, CustomerType, DealStage } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const PASSWORD = "Demo!Pass#2026";

const AGENCY = "cmp-demo-agency";
const D = (v: number | string) => new Prisma.Decimal(v);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function upsertCompany() {
  await prisma.company.upsert({
    where: { id: AGENCY },
    update: { name: "Cairo Creative Agency", nameAr: "القاهرة كرييتف", defaultCurrency: "EGP", timezone: "Africa/Cairo" },
    create: {
      id: AGENCY,
      name: "Cairo Creative Agency",
      nameAr: "القاهرة كرييتف",
      defaultCurrency: "EGP",
      timezone: "Africa/Cairo",
      status: "ACTIVE",
      code: "CCA",
      primaryActivity: "MARKETING_AGENCY",
    },
  });
}

async function upsertUser(id: string, email: string, name: string, role: string) {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await prisma.user.upsert({
    where: { email },
    update: { name, nameAr: name, passwordHash },
    create: { id, email, name, nameAr: name, passwordHash },
  });
  await prisma.companyMembership.upsert({
    where: { userId_companyId: { userId: id, companyId: AGENCY } },
    update: { role: role as never, status: "ACTIVE" },
    create: { userId: id, companyId: AGENCY, role: role as never, status: "ACTIVE" },
  });
}

async function enableModules() {
  // Both the plan and the tenant toggle must allow a module for the entitlement
  // guard to let it through.
  const plan = await prisma.subscriptionPlan.findFirst({ where: { code: "PRO" }, select: { id: true } });
  if (plan) {
    for (const moduleKey of ["agency", "crm", "finance", "tasks", "projects"]) {
      await prisma.planEntitlement.upsert({
        where: { planId_moduleKey: { planId: plan.id, moduleKey } },
        update: { isIncluded: true },
        create: { planId: plan.id, moduleKey, isIncluded: true },
      });
    }
    const existing = await prisma.subscription.findUnique({ where: { companyId: AGENCY } });
    if (!existing) {
      await prisma.subscription.create({
        data: {
          companyId: AGENCY,
          planId: plan.id,
          status: "ACTIVE",
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 365 * 24 * 3600 * 1000),
        },
      });
    }
  }
  for (const moduleKey of ["agency", "crm", "finance", "tasks", "projects", "hr_core"]) {
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId: AGENCY, moduleKey } },
      update: { isEnabled: true },
      create: { companyId: AGENCY, moduleKey, isEnabled: true, enabledAt: new Date() },
    });
  }
}

async function main() {
  await upsertCompany();
  await upsertUser("usr-agency-manager", "agency.manager@droo.local", "منى الشاذلي", "ADMIN");
  await upsertUser("usr-agency-am", "agency.am@droo.local", "أحمد فؤاد", "EMPLOYEE");
  await enableModules();

  // ---- the client ----
  const client = await prisma.customer.upsert({
    where: { id: `${AGENCY}-cli-1` },
    update: { legalName: "دلتا فودز", accountName: "دلتا فودز" },
    create: {
      id: `${AGENCY}-cli-1`,
      companyId: AGENCY,
      type: CustomerType.COMPANY,
      legalName: "دلتا فودز",
      accountName: "دلتا فودز",
      email: "marketing@delta-foods.example",
      phone: "+201000000100",
      city: "القاهرة",
      country: "EG",
      status: "active",
      assignedToId: "usr-agency-am",
    },
  });

  // ---- the pitch: a quotation and a signed contract ----
  await prisma.crmQuotation.upsert({
    where: { id: `${AGENCY}-quo-1` },
    update: {},
    create: {
      id: `${AGENCY}-quo-1`,
      companyId: AGENCY,
      title: "عرض حملة إطلاق دلتا فودز — الربع الأول",
      status: "accepted",
      currency: "EGP",
      total: 480000,
      approvalStatus: "approved",
      form: {
        client: "دلتا فودز",
        clientId: client.id,
        validUntil: "2026-02-15",
        lines: [
          { item: "استراتيجية وحملة إطلاق", amount: 180000 },
          { item: "إدارة سوشيال ميديا (٣ أشهر)", amount: 180000 },
          { item: "إنتاج فيديو ٣٠ ثانية", amount: 120000 },
        ],
      },
    },
  });

  await prisma.crmContract.upsert({
    where: { id: `${AGENCY}-con-1` },
    update: {},
    create: {
      id: `${AGENCY}-con-1`,
      companyId: AGENCY,
      title: "عقد خدمات تسويق — دلتا فودز 2026",
      status: "signed",
      currency: "EGP",
      approvalStatus: "approved",
      form: {
        clientId: client.id,
        quotationId: `${AGENCY}-quo-1`,
        startDate: "2026-01-15",
        endDate: "2026-12-31",
        value: 480000,
        paymentTerms: "30% مقدماً، والباقي شهرياً",
      },
    },
  });

  const deal = await prisma.deal.upsert({
    where: { id: `${AGENCY}-deal-1` },
    update: {},
    create: {
      id: `${AGENCY}-deal-1`,
      companyId: AGENCY,
      title: "دلتا فودز — retainer سنوي",
      amount: 480000,
      currency: "EGP",
      stage: DealStage.CLOSED_WON,
      probability: 100,
      contactId: client.id,
    },
  });

  // ---- delivery: the project, the campaign, its results ----
  const project = await prisma.project.upsert({
    where: { id: `${AGENCY}-prj-1` },
    update: { contactId: client.id },
    create: {
      id: `${AGENCY}-prj-1`,
      companyId: AGENCY,
      name: "دلتا فودز — إطلاق 2026",
      description: "حملة إطلاق متكاملة: استراتيجية، سوشيال، وفيديو.",
      status: "ACTIVE",
      priority: "HIGH",
      progress: 45,
      // the client link is what lets logged time show up under the client in the
      // profitability report instead of in an "unassigned" row
      contactId: client.id,
    },
  });
  await prisma.projectMember.upsert({
    where: { id: `${AGENCY}-prj-1-m1` },
    update: {},
    create: { id: `${AGENCY}-prj-1-m1`, companyId: AGENCY, projectId: project.id, userId: "usr-agency-am", role: "account_manager" },
  });

  const campaign = await prisma.mktCampaign.upsert({
    where: { companyId_code: { companyId: AGENCY, code: "CMP-2026-01" } },
    // re-running the seed repairs an older row: the name and the dates are part
    // of the demo's story, and a stale copy prints "—" in every date column
    update: { name: "دلتا فودز — إطلاق الربع الأول", startDate: new Date("2026-01-15"), endDate: new Date("2026-03-31") },
    create: {
      companyId: AGENCY,
      code: "CMP-2026-01",
      name: "دلتا فودز — إطلاق الربع الأول",
      startDate: new Date("2026-01-15"),
      endDate: new Date("2026-03-31"),
      clientId: client.id,
      channels: ["instagram", "tiktok", "youtube"],
      status: "active",
      budgetAmount: D(300000),
      currency: "EGP",
      budgetRevisions: [
        { at: "2026-02-01T10:00:00.000Z", from: 250000, to: 300000, reason: "زيادة ميزانية الفيديو", by: "usr-agency-manager" },
      ],
      statusHistory: [
        { at: "2026-01-10T09:00:00.000Z", status: "draft", by: "usr-agency-am" },
        { at: "2026-01-12T11:00:00.000Z", status: "approved", by: "usr-agency-manager" },
        { at: "2026-01-15T08:00:00.000Z", status: "active", by: "usr-agency-manager" },
      ],
    },
  });

  const results = [
    { metric: "impressions", value: 1850000, source: "meta_ads", start: "2026-01-01", end: "2026-01-31" },
    { metric: "clicks", value: 42000, source: "meta_ads", start: "2026-01-01", end: "2026-01-31" },
    { metric: "leads", value: 1850, source: "meta_ads", start: "2026-01-01", end: "2026-01-31" },
    { metric: "spend", value: 96000, source: "meta_ads", start: "2026-01-01", end: "2026-01-31" },
    { metric: "impressions", value: 990000, source: "tiktok_ads", start: "2026-02-01", end: "2026-02-28" },
    { metric: "leads", value: 1120, source: "tiktok_ads", start: "2026-02-01", end: "2026-02-28" },
  ];
  for (const [i, r] of results.entries()) {
    await prisma.mktCampaignResult.upsert({
      where: { id: `${campaign.id}-res-${i + 1}` },
      update: {},
      create: {
        id: `${campaign.id}-res-${i + 1}`,
        companyId: AGENCY,
        campaignId: campaign.id,
        periodStart: day(r.start),
        periodEnd: day(r.end),
        metric: r.metric,
        value: D(r.value),
        currency: r.metric === "spend" ? "EGP" : "EGP",
        source: r.source,
      },
    });
  }

  const expenses = [
    { id: "exp-1", category: "media_spend", description: "ميديا فيسبوك وإنستجرام — يناير", amount: 96000, date: "2026-01-31" },
    { id: "exp-2", category: "production", description: "إنتاج فيديو ٣٠ ثانية", amount: 78000, date: "2026-01-22" },
    { id: "exp-3", category: "media_spend", description: "ميديا تيك توك — فبراير", amount: 54000, date: "2026-02-28" },
  ];
  for (const e of expenses) {
    await prisma.mktExpense.upsert({
      where: { id: `${campaign.id}-${e.id}` },
      update: {},
      create: {
        id: `${campaign.id}-${e.id}`,
        companyId: AGENCY,
        campaignId: campaign.id,
        category: e.category,
        description: e.description,
        amount: D(e.amount),
        currency: "EGP",
        expenseDate: day(e.date),
        status: "approved",
      },
    });
  }

  const deliverables = [
    { id: "dl-1", title: "خطة المحتوى — يناير", channel: "instagram", status: "delivered", due: "2026-01-05" },
    { id: "dl-2", title: "فيديو الإطلاق ٣٠ ثانية", channel: "youtube", status: "in_review", due: "2026-01-20" },
    { id: "dl-3", title: "١٢ بوست إنستجرام", channel: "instagram", status: "in_progress", due: "2026-02-10" },
  ];
  for (const d of deliverables) {
    await prisma.mktDeliverable.upsert({
      where: { id: `${campaign.id}-${d.id}` },
      update: {},
      create: {
        id: `${campaign.id}-${d.id}`,
        companyId: AGENCY,
        campaignId: campaign.id,
        title: d.title,
        channel: d.channel,
        status: d.status,
        dueDate: day(d.due),
      },
    });
  }

  // ---- content in approval ----
  const content = await prisma.mktContentItem.upsert({
    where: { companyId_code: { companyId: AGENCY, code: "CNT-0001" } },
    update: {},
    create: {
      companyId: AGENCY,
      code: "CNT-0001",
      title: "كاروسيل إطلاق منتج دلتا — النسخة النهائية",
      kind: "carousel",
      channel: "instagram",
      status: "in_review",
      campaignId: campaign.id,
      clientId: client.id,
    },
  });
  await prisma.mktContentVersion.upsert({
    where: { contentItemId_version: { contentItemId: content.id, version: 1 } },
    update: {},
    create: {
      companyId: AGENCY,
      contentItemId: content.id,
      version: 1,
      mediaUrls: ["https://placehold.co/1080x1080/png?text=Delta+1"],
      notes: "المسودة الأولى",
    },
  });
  await prisma.mktContentVersion.upsert({
    where: { contentItemId_version: { contentItemId: content.id, version: 2 } },
    update: {},
    create: {
      companyId: AGENCY,
      contentItemId: content.id,
      version: 2,
      mediaUrls: ["https://placehold.co/1080x1080/png?text=Delta+2"],
      notes: "بعد تعديل العنوان",
    },
  });
  const approval = await prisma.mktApproval.upsert({
    where: { id: `${content.id}-ap-1` },
    update: {},
    create: {
      id: `${content.id}-ap-1`,
      companyId: AGENCY,
      contentItemId: content.id,
      status: "pending",
      requestedById: "usr-agency-am",
    },
  });
  await prisma.mktApprovalComment.upsert({
    where: { id: `${approval.id}-c-1` },
    update: {},
    create: {
      id: `${approval.id}-c-1`,
      companyId: AGENCY,
      approvalId: approval.id,
      body: "محتاجين نسخة بالعربي الفصحى كمان.",
      authorId: "usr-agency-manager",
    },
  });

  // ---- one issued invoice, so the profitability report has revenue to show ----
  // Without it every figure in the report is cost only and the agency looks like
  // it is losing money, which is a display problem, not a business one.
  const invoice = await prisma.invoice.upsert({
    where: { id: `${AGENCY}-inv-1` },
    update: {},
    create: {
      id: `${AGENCY}-inv-1`,
      companyId: AGENCY,
      invoiceNumber: "INV-2026-0001",
      status: "SENT" as never,
      customerId: client.id,
      customerName: "دلتا فودز",
      issueDate: day("2026-12-01"),
      dueDate: day("2026-12-31"),
      subTotal: 180000,
      totalTax: 25200,
      totalDiscount: 0,
      grandTotal: 205200,
      amountPaid: 0,
      currency: "EGP",
      invoiceType: "standard",
    },
  });
  await prisma.invoiceItem.upsert({
    where: { id: `${AGENCY}-inv-1-l1` },
    update: {},
    create: {
      id: `${AGENCY}-inv-1-l1`,
      invoiceId: invoice.id,
      description: "استراتيجية وحملة إطلاق",
      quantity: 1,
      unitPrice: 180000,
      taxRate: 14,
      discount: 0,
      total: 205200,
    },
  });

  // ---- more campaigns, in different states, so the list shows a pipeline ----
  const extraCampaigns = [
    { code: "CMP-2026-02", name: "دلتا فودز — حملة رمضان", status: "completed", budget: 120000, channels: ["instagram", "facebook"], start: "2026-02-20", end: "2026-03-20" },
    { code: "CMP-2026-03", name: "دلتا فودز — ترويج المنتج الجديد", status: "paused", budget: 80000, channels: ["tiktok"], start: "2026-11-01", end: "2026-12-15" },
  ];
  for (const row of extraCampaigns) {
    await prisma.mktCampaign.upsert({
      where: { companyId_code: { companyId: AGENCY, code: row.code } },
      update: { name: row.name, startDate: new Date(row.start), endDate: new Date(row.end) },
      create: {
        companyId: AGENCY,
        code: row.code,
        name: row.name,
        clientId: client.id,
        channels: row.channels,
        status: row.status,
        budgetAmount: D(row.budget),
        currency: "EGP",
        // a campaign without dates prints "—" in every date column, which reads
        // as a broken screen rather than as missing data
        startDate: new Date(row.start),
        endDate: new Date(row.end),
        budgetRevisions: [],
        statusHistory: [{ at: "2026-11-01T09:00:00.000Z", status: row.status, by: "usr-agency-manager" }],
      },
    });
  }

  // ---- staff salaries: the report prices an hour from the salary, so without
  // an employee row the logged time costs nothing and the margin looks unreal.
  const staff = [
    { id: "emp-agency-am", userId: "usr-agency-am", first: "أحمد", last: "فؤاد", title: "Account Manager", salary: 24000 },
    { id: "emp-agency-mgr", userId: "usr-agency-manager", first: "منى", last: "الشاذلي", title: "Agency Director", salary: 45000 },
  ];
  for (const person of staff) {
    await prisma.employee.upsert({
      where: { id: person.id },
      update: {},
      create: {
        id: person.id,
        userId: person.userId,
        companyId: AGENCY,
        employeeNumber: person.id.toUpperCase(),
        jobTitle: person.title,
        firstName: person.first,
        lastName: person.last,
        employmentStatus: "ACTIVE",
        joiningDate: day("2026-01-01"),
        salary: D(person.salary),
        currency: "EGP",
      },
    });
  }

  // ---- logged time, so the profitability report has a cost to subtract ----
  const timeEntries = [
    { id: "te-1", user: "usr-agency-am", minutes: 480, billable: true, start: "2026-12-02T09:00:00.000Z" },
    { id: "te-2", user: "usr-agency-manager", minutes: 240, billable: true, start: "2026-12-03T10:00:00.000Z" },
    { id: "te-3", user: "usr-agency-am", minutes: 180, billable: false, start: "2026-12-04T11:00:00.000Z" },
  ];
  for (const entry of timeEntries) {
    await prisma.mktTimeEntry.upsert({
      where: { id: `${AGENCY}-${entry.id}` },
      update: {},
      create: {
        id: `${AGENCY}-${entry.id}`,
        companyId: AGENCY,
        userId: entry.user,
        projectId: project.id,
        startedAt: new Date(entry.start),
        minutes: entry.minutes,
        billable: entry.billable,
        hourlyRate: D(600),
        currency: "EGP",
      },
    });
  }

  // ---- the retainer that keeps the lights on ----
  const retainer = await prisma.mktRetainer.upsert({
    where: { companyId_code: { companyId: AGENCY, code: "RET-DELTA" } },
    update: {},
    create: {
      companyId: AGENCY,
      code: "RET-DELTA",
      name: "Delta Foods — إدارة سوشيال ميديا",
      clientId: client.id,
      monthlyAmount: D(60000),
      currency: "EGP",
      billingDay: 1,
      startsAt: day("2026-01-01"),
      status: "active",
      autoInvoice: true,
    },
  });
  for (const m of ["01", "02", "03"]) {
    await prisma.mktRetainerRun.upsert({
      where: { id: `${retainer.id}-2026-${m}` },
      update: {},
      create: {
        id: `${retainer.id}-2026-${m}`,
        companyId: AGENCY,
        retainerId: retainer.id,
        periodStart: day(`2026-${m}-01`),
        periodEnd: day(`2026-${m}-28`),
        amount: D(60000),
        currency: "EGP",
        status: m === "03" ? "pending" : "invoiced",
        generatedAt: day(`2026-${m}-01`),
      },
    });
  }

  console.log(
    `[seed:agency] ${AGENCY}: client ${client.id}, deal ${deal.id}, campaign ${campaign.code} (${results.length} results, ${expenses.length} expenses, ${deliverables.length} deliverables), content ${content.code} with 2 versions and 1 pending approval, invoice INV-2026-0001, retainer ${retainer.code} with 3 runs`,
  );
}

main()
  .catch((error) => {
    console.error("[seed:agency] failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
