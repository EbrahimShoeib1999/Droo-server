/**
 * Real-estate demo tenants: one developer and one property manager.
 *
 * Idempotent: re-running updates the same rows by their fixed ids. It writes only
 * to the database DATABASE_URL points at, and never touches production.
 *
 *   npm run seed:real-estate
 */
import { PrismaClient, Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const PASSWORD = "Demo!Pass#2026";

const DEV = "cmp-demo-dev";
const PM = "cmp-demo-pm";
const D = (v: number | string) => new Prisma.Decimal(v);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function upsertCompany(input: {
  id: string;
  name: string;
  nameAr: string;
  currency: string;
  timezone: string;
}) {
  await prisma.company.upsert({
    where: { id: input.id },
    update: { name: input.name, nameAr: input.nameAr, defaultCurrency: input.currency, timezone: input.timezone, taxProfile: "GENERIC" },
    create: {
      id: input.id,
      name: input.name,
      nameAr: input.nameAr,
      defaultCurrency: input.currency,
      timezone: input.timezone,
      status: "ACTIVE",
      code: input.id.toUpperCase(),
      primaryActivity: "REAL_ESTATE_MANAGEMENT",
    },
  });
}

async function upsertUser(companyId: string, id: string, email: string, name: string, role: string) {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await prisma.user.upsert({
    where: { email },
    update: { name, nameAr: name, passwordHash },
    create: { id, email, name, nameAr: name, passwordHash },
  });
  await prisma.companyMembership.upsert({
    where: { userId_companyId: { userId: id, companyId } },
    update: { role: role as never, status: "ACTIVE" },
    create: { userId: id, companyId, role: role as never, status: "ACTIVE" },
  });
}

async function enableRealEstate(companyId: string) {
  // The plan carries the add-on, and the tenant toggle is on: both must hold for
  // the entitlement guard to let the module through.
  const plan = await prisma.subscriptionPlan.findFirst({ where: { code: "PRO" }, select: { id: true } });
  if (plan) {
    for (const moduleKey of ["real_estate", "agency"]) {
      await prisma.planEntitlement.upsert({
        where: { planId_moduleKey: { planId: plan.id, moduleKey } },
        update: { isIncluded: true },
        create: { planId: plan.id, moduleKey, isIncluded: true },
      });
    }
    const existing = await prisma.subscription.findUnique({ where: { companyId } });
    if (!existing) {
      await prisma.subscription.create({
        data: {
          companyId,
          planId: plan.id,
          status: "ACTIVE",
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 365 * 24 * 3600 * 1000),
        },
      });
    }
  }
  for (const moduleKey of ["real_estate", "crm", "finance", "tasks", "projects", "hr_core"]) {
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      update: { isEnabled: true },
      create: { companyId, moduleKey, isEnabled: true, enabledAt: new Date() },
    });
  }
}

async function seedDeveloper() {
  await upsertCompany({ id: DEV, name: "Nile Heights Developments", nameAr: "تطويرات مرتفعات النيل", currency: "EGP", timezone: "Africa/Cairo" });
  await upsertUser(DEV, "usr-dev-manager", "dev.manager@droo.local", "كريم عبد الرحمن", "ADMIN");
  await upsertUser(DEV, "usr-dev-agent", "dev.agent@droo.local", "سارة منصور", "EMPLOYEE");
  await enableRealEstate(DEV);

  const project = await prisma.remProject.upsert({
    where: { companyId_code: { companyId: DEV, code: "NH-1" } },
    update: {},
    create: {
      companyId: DEV,
      code: "NH-1",
      nameEn: "Nile Heights",
      nameAr: "مرتفعات النيل",
      description: "سكني متكامل — ٢ مراحل",
      status: "active",
      city: "القاهرة",
      district: "القاهرة الجديدة",
      startDate: day("2026-01-15"),
      expectedEndDate: day("2027-06-30"),
      budgetAmount: D(48000000),
      actualCost: D(12500000),
      currency: "EGP",
      progressPercent: 26,
      projectManagerId: "usr-dev-manager",
    },
  });

  await prisma.remProjectMilestone.upsert({
    where: { id: `${project.id}-m1` },
    update: {},
    create: { id: `${project.id}-m1`, companyId: DEV, projectId: project.id, name: "Foundation", nameAr: "الأساسات", dueDate: day("2026-03-31"), completedAt: day("2026-04-06"), weight: 2, status: "done" },
  });
  await prisma.remProjectMilestone.upsert({
    where: { id: `${project.id}-m2` },
    update: {},
    create: { id: `${project.id}-m2`, companyId: DEV, projectId: project.id, name: "Structure", nameAr: "الهيكل الخرساني", dueDate: day("2026-12-31"), weight: 3, status: "in_progress" },
  });
  await prisma.remProjectContractor.upsert({
    where: { id: `${project.id}-c1` },
    update: {},
    create: { id: `${project.id}-c1`, companyId: DEV, projectId: project.id, name: "El-Mohandes Contracting", scope: "structure", contactName: "م. طارق", phone: "+201000000001", contractValue: D(18000000), currency: "EGP" },
  });

  const phase = await prisma.remPhase.upsert({
    where: { projectId_code: { projectId: project.id, code: "NH-1-P1" } },
    update: {},
    create: { companyId: DEV, projectId: project.id, code: "NH-1-P1", nameEn: "Phase 1", nameAr: "المرحلة الأولى", sequence: 1, status: "active", startDate: day("2026-01-15"), endDate: day("2026-12-31"), budgetAmount: D(28000000), progressPercent: 41 },
  });

  const buildings = [
    { code: "NH-1-B1", nameEn: "مبنى أ", nameAr: "مبنى أ" },
    { code: "NH-1-B2", nameEn: "مبنى ب", nameAr: "مبنى ب" },
  ];
  const units: Array<{ id: string; code: string; buildingId: string }> = [];

  for (const [bi, b] of buildings.entries()) {
    const building = await prisma.remBuilding.upsert({
      where: { companyId_code: { companyId: DEV, code: b.code } },
      update: { nameEn: b.nameEn, nameAr: b.nameAr },
      create: { companyId: DEV, code: b.code, nameEn: b.nameEn, nameAr: b.nameAr, projectId: project.id, phaseId: phase.id },
    });
    for (let floor = 1; floor <= 2; floor++) {
      const floorRow = await prisma.remFloor.upsert({
        where: { buildingId_level: { buildingId: building.id, level: floor } },
        update: {},
        create: { companyId: DEV, buildingId: building.id, name: `Floor ${floor}`, nameAr: `الدور ${floor}`, level: floor },
      });
      for (let n = 1; n <= 5; n++) {
        const code = `${b.code}-${floor}0${n}`;
        // project units have no propertyId, so the property-scoped unique key
        // cannot upsert them: look the row up by building + code instead.
        const existingUnit = await prisma.remUnit.findFirst({ where: { companyId: DEV, buildingId: building.id, code } });
        const unit = existingUnit ?? (await prisma.remUnit.create({
          data: {
            companyId: DEV,
            buildingId: building.id,
            floorId: floorRow.id,
            projectId: project.id,
            phaseId: phase.id,
            code,
            name: `${b.nameEn} ${floor}0${n}`,
            nameAr: `${b.nameAr} ${floor}0${n}`,
            unitType: "apartment",
            area: 120 + n * 5,
            bedrooms: n <= 2 ? 2 : 3,
            bathrooms: 2,
            askingRent: D(12000 + n * 500),
            suggestedSalePrice: D(3200000 + n * 150000),
            currency: "EGP",
            occupancyStatus: "vacant",
            operationalStatus: "active",
          },
        }));
        units.push({ id: unit.id, code, buildingId: building.id });
      }
    }
  }

  // Sales pipeline on the first unit: lead -> offer -> reservation -> contract -> plan -> installments
  const target = units[0];
  const lead = await prisma.remLead.upsert({
    where: { companyId_code: { companyId: DEV, code: "LD-1001" } },
    update: {},
    create: { companyId: DEV, code: "LD-1001", name: "أحمد فتحي", phone: "+201000000010", source: "facebook", stage: "reserved", assignedToId: "usr-dev-agent", budgetMin: D(3000000), budgetMax: D(3800000), currency: "EGP", projectId: project.id, unitId: target.id },
  });
  await prisma.remViewing.upsert({
    where: { id: `${lead.id}-v1` },
    update: {},
    create: { id: `${lead.id}-v1`, companyId: DEV, leadId: lead.id, unitId: target.id, agentId: "usr-dev-agent", scheduledAt: day("2026-11-20"), completedAt: day("2026-11-20"), outcome: "interested" },
  });
  await prisma.remOffer.upsert({
    where: { id: `${lead.id}-o1` },
    update: {},
    create: { id: `${lead.id}-o1`, companyId: DEV, leadId: lead.id, unitId: target.id, amount: D(3350000), currency: "EGP", status: "accepted", validUntil: day("2026-11-30"), decidedAt: day("2026-11-24"), createdById: "usr-dev-agent" },
  });
  const reservation = await prisma.remReservation.upsert({
    where: { companyId_code: { companyId: DEV, code: "RSV-1001" } },
    update: {},
    create: { companyId: DEV, code: "RSV-1001", unitId: target.id, leadId: lead.id, customerName: "أحمد فتحي", customerPhone: "+201000000010", depositAmount: D(50000), currency: "EGP", status: "converted", expiresAt: day("2026-12-05"), createdById: "usr-dev-agent" },
  });
  const contract = await prisma.remSaleContract.upsert({
    where: { companyId_code: { companyId: DEV, code: "SC-1001" } },
    update: {},
    create: {
      companyId: DEV,
      code: "SC-1001",
      unitId: target.id,
      reservationId: reservation.id,
      buyerName: "أحمد فتحي",
      buyerPhone: "+201000000010",
      totalAmount: D(3350000),
      downPayment: D(670000),
      currency: "EGP",
      status: "active",
      signedAt: day("2026-11-26"),
      activatedAt: day("2026-11-26"),
      commissionAmount: D(67000),
      commissionAgentId: "usr-dev-agent",
      createdById: "usr-dev-manager",
    },
  });
  await prisma.remReservation.update({ where: { id: reservation.id }, data: { convertedContractId: contract.id } });
  await prisma.remUnit.update({ where: { id: target.id }, data: { occupancyStatus: "sold" } });

  await prisma.remInstallmentPlan.upsert({
    where: { contractId: contract.id },
    update: {},
    create: { companyId: DEV, contractId: contract.id, frequency: "monthly", installmentsCount: 24, downPayment: D(670000), startDate: day("2026-12-26"), totalAmount: D(3350000), currency: "EGP" },
  });
  const remaining = 3350000 - 670000;
  const per = Math.floor(remaining / 24);
  for (let i = 1; i <= 24; i++) {
    const due = new Date(Date.UTC(2026, 11 + i, 26));
    const amount = i === 24 ? remaining - per * 23 : per;
    const seq = i;
    await prisma.remSaleInstallment.upsert({
      where: { contractId_sequenceNo: { contractId: contract.id, sequenceNo: seq } },
      update: {},
      create: {
        companyId: DEV,
        contractId: contract.id,
        sequenceNo: seq,
        dueDate: due,
        amount: D(amount),
        paidAmount: D(seq === 1 ? amount : 0),
        status: seq === 1 ? "paid" : "pending",
      },
    });
  }
  await prisma.remPayment.upsert({
    where: { companyId_code: { companyId: DEV, code: "RCP-DEV-1" } },
    update: {},
    create: { companyId: DEV, code: "RCP-DEV-1", saleContractId: contract.id, amount: D(per), method: "bank_transfer", paidAt: day("2026-12-26"), recordedById: "usr-dev-manager" },
  });
  await prisma.remCommission.upsert({
    where: { id: `${contract.id}-comm` },
    update: {},
    create: { id: `${contract.id}-comm`, companyId: DEV, contractId: contract.id, agentId: "usr-dev-agent", amount: D(67000), currency: "EGP", status: "pending" },
  });

  // ---- a live lease with money on it ----
  // The demo has to show rent being billed and collected, not an empty screen:
  // four monthly installments, two paid, one overdue, one ahead.
  const leaseUnit = await prisma.remUnit.findFirst({
    where: { companyId: DEV },
    orderBy: { code: "asc" },
    select: { id: true, code: true, propertyId: true, buildingId: true },
  });
  if (leaseUnit) {
    const lease = await prisma.remLease.upsert({
      where: { companyId_code: { companyId: DEV, code: "LS-1001" } },
      update: {},
      create: {
        companyId: DEV,
        code: "LS-1001",
        unitId: leaseUnit.id,
        propertyId: leaseUnit.propertyId,
        tenantName: "ياسمين عادل",
        tenantPhone: "+201000000030",
        tenantEmail: "yasmine@example.com",
        status: "active",
        startDate: day("2026-09-01"),
        endDate: day("2027-08-31"),
        annualRent: D(144000),
        currency: "EGP",
        paymentFrequency: "monthly",
        depositAmount: D(12000),
        activatedAt: day("2026-09-01"),
      },
    });

    const installments = [
      { seq: 1, due: "2026-09-01", amount: 12000, paid: 12000, status: "paid" },
      { seq: 2, due: "2026-10-01", amount: 12000, paid: 12000, status: "paid" },
      { seq: 3, due: "2026-11-01", amount: 12000, paid: 0, status: "overdue" },
      { seq: 4, due: "2026-12-01", amount: 12000, paid: 0, status: "pending" },
    ];
    for (const row of installments) {
      await prisma.remInstallment.upsert({
        where: { id: `${lease.id}-i${row.seq}` },
        update: {},
        create: {
          id: `${lease.id}-i${row.seq}`,
          companyId: DEV,
          leaseId: lease.id,
          sequenceNo: row.seq,
          dueDate: day(row.due),
          amount: D(row.amount),
          paidAmount: D(row.paid),
          status: row.status,
        },
      });
    }

    await prisma.remPayment.upsert({
      where: { companyId_code: { companyId: DEV, code: "RCP-1001" } },
      update: {},
      create: {
        companyId: DEV,
        code: "RCP-1001",
        leaseId: lease.id,
        amount: D(24000),
        method: "bank_transfer",
        reference: "TRF-99821",
        paidAt: day("2026-10-02"),
        status: "posted",
        idempotencyKey: "seed-rcp-1001",
        recordedById: "usr-dev-manager",
        allocations: [
          { installmentId: `${lease.id}-i1`, amount: 12000 },
          { installmentId: `${lease.id}-i2`, amount: 12000 },
        ],
      },
    });

    await prisma.remUnit.update({ where: { id: leaseUnit.id }, data: { occupancyStatus: "occupied" } });
  }

  // ---- WhatsApp channel: one account and a live-looking conversation ----
  // The inbox is the one screen a demo audience judges instantly, and an empty
  // list says "not built" even when everything behind it works.
  const waAccount = await prisma.waAccount.upsert({
    where: { provider_phoneNumberId: { provider: "fake", phoneNumberId: "109999999999001" } },
    update: { status: "active" },
    create: {
      companyId: DEV,
      provider: "fake",
      phoneNumberId: "109999999999001",
      displayPhone: "+20 100 000 0001",
      wabaId: "WABA-DEMO-001",
      status: "active",
    },
  });

  const waContact = await prisma.waContact.upsert({
    where: { id: `${waAccount.id}-contact-1` },
    update: {},
    create: {
      id: `${waAccount.id}-contact-1`,
      companyId: DEV,
      accountId: waAccount.id,
      waId: "201011112222",
      profileName: "ياسمين عادل",
      lastInboundAt: day("2026-12-17"),
    },
  });

  const waConversation = await prisma.waConversation.upsert({
    where: { id: `${waAccount.id}-conv-1` },
    update: {},
    create: {
      id: `${waAccount.id}-conv-1`,
      companyId: DEV,
      accountId: waAccount.id,
      contactId: waContact.id,
      status: "open",
      lastMessageAt: day("2026-12-17"),
      lastMessagePreview: "تمام، هستنى تأكيد الميعاد",
      unreadCount: 1,
      assignedUserId: "usr-dev-manager",
    },
  });

  const waMessages = [
    {
      id: `${waConversation.id}-m1`,
      direction: "inbound",
      body: "مساء الخير، عايزة أعرف لو الوحدة ١٠١ لسه متاحة للإيجار؟",
      at: "2026-12-17T09:12:00.000Z",
    },
    {
      id: `${waConversation.id}-m2`,
      direction: "outbound",
      body: "أهلاً ياسمين، الوحدة متاحة. أقدر أجهزلك معاينة يوم الخميس الساعة ١١؟",
      at: "2026-12-17T09:20:00.000Z",
    },
    {
      id: `${waConversation.id}-m3`,
      direction: "inbound",
      body: "تمام، هستنى تأكيد الميعاد",
      at: "2026-12-17T09:31:00.000Z",
    },
  ];
  for (const message of waMessages) {
    await prisma.waMessage.upsert({
      where: { id: message.id },
      update: {},
      create: {
        id: message.id,
        companyId: DEV,
        accountId: waAccount.id,
        conversationId: waConversation.id,
        direction: message.direction,
        waMessageId: `demo-${message.id}`,
        type: "text",
        body: message.body,
        status: message.direction === "outbound" ? "sent" : "received",
        sentByUserId: message.direction === "outbound" ? "usr-dev-manager" : null,
        occurredAt: new Date(message.at),
      },
    });
  }

  console.log(`[seed:real-estate] developer ${DEV}: project ${project.code}, ${units.length} units, contract ${contract.code}, 24 installments`);
}

async function seedPropertyManager() {
  await upsertCompany({ id: PM, name: "Cairo Prime Property Management", nameAr: "القاهرة برايم لإدارة الأملاك", currency: "EGP", timezone: "Africa/Cairo" });
  await upsertUser(PM, "usr-pm-manager", "pm.manager@droo.local", "هالة سمير", "ADMIN");
  await upsertUser(PM, "usr-pm-agent", "pm.agent@droo.local", "عمر زكي", "EMPLOYEE");
  await enableRealEstate(PM);

  const property = await prisma.remProperty.upsert({
    where: { companyId_code: { companyId: PM, code: "ZAMALEK-1" } },
    update: {},
    create: { companyId: PM, code: "ZAMALEK-1", nameEn: "Zamalek Residence", nameAr: "سكن الزمالك", propertyType: "residential", status: "active", city: "القاهرة", district: "الزمالك", currency: "EGP", managerId: "usr-pm-manager" },
  });
  const owner = await prisma.remOwner.upsert({
    where: { companyId_code: { companyId: PM, code: "OW-1" } },
    update: {},
    create: { companyId: PM, code: "OW-1", ownerType: "individual", nameEn: "Mohamed El-Sayed", nameAr: "محمد السيد", phone: "+201000000020", email: "owner1@example.com" },
  });
  await prisma.remManagementAgreement.upsert({
    where: { id: `${owner.id}-agr` },
    update: {},
    create: { id: `${owner.id}-agr`, companyId: PM, ownerId: owner.id, propertyId: property.id, scope: "property", feePercent: D(8), currency: "EGP", startsAt: day("2026-01-01"), status: "active" },
  });

  const building = await prisma.remBuilding.upsert({
    where: { companyId_code: { companyId: PM, code: "ZAM-1-B1" } },
    update: {},
    create: { companyId: PM, code: "ZAM-1-B1", nameEn: "Main Building", nameAr: "المبنى الرئيسي", propertyId: property.id },
  });

  const created: string[] = [];
  for (let i = 1; i <= 6; i++) {
    const code = `ZAM-1-U${i}`;
    const existingPmUnit = await prisma.remUnit.findFirst({ where: { companyId: PM, buildingId: building.id, code } });
    const unit = existingPmUnit ?? (await prisma.remUnit.create({
      data: {
        companyId: PM,
        propertyId: property.id,
        buildingId: building.id,
        code,
        name: `Zamalek ${i}`,
        nameAr: `الزمالك ${i}`,
        unitType: "apartment",
        area: 150,
        bedrooms: 3,
        bathrooms: 2,
        askingRent: D(25000),
        currency: "EGP",
        occupancyStatus: i <= 3 ? "rented" : "vacant",
      },
    }));
    created.push(unit.id);
    await prisma.remUnitOwnership.upsert({
      where: { unitId_ownerId: { unitId: unit.id, ownerId: owner.id } },
      update: {},
      create: { companyId: PM, unitId: unit.id, ownerId: owner.id, sharePercent: D(100) },
    });
  }

  // Two live leases with rent schedules and one overdue installment.
  const leases = [
    { id: "lease-pm-1", unit: created[0], tenant: "Yasmine Adel", phone: "+201000000030", rent: 25000, start: "2026-03-01", end: "2027-02-28" },
    { id: "lease-pm-2", unit: created[1], tenant: "Hassan Nabil", phone: "+201000000031", rent: 24000, start: "2026-06-01", end: "2027-05-31" },
  ];
  for (const [li, l] of leases.entries()) {
    const lease = await prisma.remLease.upsert({
      where: { companyId_code: { companyId: PM, code: `LSE-PM-${li + 1}` } },
      update: {},
      create: {
        companyId: PM,
        propertyId: property.id,
        unitId: l.unit,
        code: `LSE-PM-${li + 1}`,
        tenantName: l.tenant,
        tenantPhone: l.phone,
        status: "active",
        startDate: day(l.start),
        endDate: day(l.end),
        annualRent: D(l.rent * 12),
        currency: "EGP",
        paymentFrequency: "monthly",
        depositAmount: D(l.rent),
        activatedAt: day(l.start),
      },
    });
    for (let m = 0; m < 12; m++) {
      const due = new Date(Date.UTC(2026, 2 + m + li * 3, 1));
      const paid = li === 0 && m < 8;
      await prisma.remInstallment.upsert({
        where: { leaseId_sequenceNo: { leaseId: lease.id, sequenceNo: m + 1 } },
        update: {},
        create: {
          companyId: PM,
          leaseId: lease.id,
          sequenceNo: m + 1,
          dueDate: due,
          amount: D(l.rent),
          paidAmount: D(paid ? l.rent : 0),
          status: paid ? "paid" : due.getTime() < Date.now() ? "overdue" : "pending",
        },
      });
    }
    await prisma.remPayment.upsert({
      where: { companyId_code: { companyId: PM, code: `RCP-PM-${li + 1}` } },
      update: {},
      create: { companyId: PM, code: `RCP-PM-${li + 1}`, leaseId: lease.id, amount: D(l.rent), method: "cash", paidAt: day("2026-04-01"), recordedById: "usr-pm-manager" },
    });
  }

  await prisma.remMaintenanceRequest.upsert({
    where: { companyId_code: { companyId: PM, code: "MR-1001" } },
    update: {},
    create: { companyId: PM, code: "MR-1001", unitId: created[0], propertyId: property.id, title: "تسريب في الحمام", description: "تسريب من مواسير الصرف", category: "plumbing", priority: "high", status: "assigned", reportedByName: "Yasmine Adel", reportedByPhone: "+201000000030", assignedToId: "usr-pm-agent", costAmount: D(1800), currency: "EGP", paidBy: "owner" },
  });
  await prisma.remServiceCharge.upsert({
    where: { companyId_code: { companyId: PM, code: "SC-PM-Q4" } },
    update: {},
    create: { companyId: PM, code: "SC-PM-Q4", propertyId: property.id, nameEn: "Q4 service charge", nameAr: "خدمات الربع الرابع", amount: D(3500), currency: "EGP", frequency: "quarterly", dueDate: day("2026-10-01"), periodStart: day("2026-10-01"), periodEnd: day("2026-12-31"), status: "pending" },
  });

  console.log(`[seed:real-estate] property manager ${PM}: ${created.length} units, ${leases.length} leases with 12 installments each`);
}

async function main() {
  await seedDeveloper();
  await seedPropertyManager();
}

main()
  .catch((error) => {
    console.error("[seed:real-estate] failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
