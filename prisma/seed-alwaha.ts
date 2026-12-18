/**
 * Demo data for the tenant created through the platform wizard ("شركة الواحة
 * العقارية", company id below): one property, two buildings, eight units, an
 * active lease with paid and overdue installments, and a receipt.
 *
 * Idempotent: re-running updates the same rows by their fixed codes.
 *
 *   npx tsx prisma/seed-alwaha.ts
 */
import { PrismaClient, Prisma } from "@prisma/client";

const prisma = new PrismaClient();
const COMPANY = "c4fbda2d-0069-41bb-a163-3acb83c32ec9";
const D = (v: number | string) => new Prisma.Decimal(v);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function main() {
  const property = await prisma.remProperty.upsert({
    where: { companyId_code: { companyId: COMPANY, code: "WH-1" } },
    update: {},
    create: {
      companyId: COMPANY,
      code: "WH-1",
      nameEn: "Al Waha Residence",
      nameAr: "إقامة الواحة",
      notes: "مجمع سكني — مبنيان و٨ وحدات",
      status: "active",
      city: "القاهرة",
      district: "المعادي",
      buildingAddress: "شارع ٩، المعادي",
      propertyType: "residential",
      currency: "EGP",
    },
  });

  const buildings = [
    { code: "WH-1-B1", nameAr: "مبنى النخيل" },
    { code: "WH-1-B2", nameAr: "مبنى الياسمين" },
  ];

  const units: Array<{ id: string; code: string }> = [];
  for (const b of buildings) {
    const building = await prisma.remBuilding.upsert({
      where: { companyId_code: { companyId: COMPANY, code: b.code } },
      update: { nameEn: b.nameAr, nameAr: b.nameAr },
      create: { companyId: COMPANY, code: b.code, nameEn: b.nameAr, nameAr: b.nameAr, propertyId: property.id },
    });
    for (let floor = 1; floor <= 2; floor++) {
      for (let n = 1; n <= 2; n++) {
        const code = `${b.code}-${floor}0${n}`;
        const existing = await prisma.remUnit.findFirst({ where: { companyId: COMPANY, buildingId: building.id, code } });
        const unit =
          existing ??
          (await prisma.remUnit.create({
            data: {
              companyId: COMPANY,
              propertyId: property.id,
              buildingId: building.id,
              code,
              name: `${b.nameAr} ${floor}0${n}`,
              nameAr: `${b.nameAr} ${floor}0${n}`,
              unitType: "apartment",
              area: 130 + n * 10,
              bedrooms: 2 + n,
              bathrooms: 2,
              askingRent: D(14000 + n * 1500),
              currency: "EGP",
              occupancyStatus: "vacant",
              operationalStatus: "active",
            },
          }));
        units.push({ id: unit.id, code });
      }
    }
  }

  const leased = units[0];
  const lease = await prisma.remLease.upsert({
    where: { companyId_code: { companyId: COMPANY, code: "WH-LS-1001" } },
    update: {},
    create: {
      companyId: COMPANY,
      code: "WH-LS-1001",
      unitId: leased.id,
      propertyId: property.id,
      tenantName: "منى عبد العزيز",
      tenantPhone: "+201000000050",
      tenantEmail: "mona@example.com",
      status: "active",
      startDate: day("2026-10-01"),
      endDate: day("2027-09-30"),
      annualRent: D(168000),
      currency: "EGP",
      paymentFrequency: "monthly",
      depositAmount: D(14000),
      activatedAt: day("2026-10-01"),
    },
  });

  await prisma.remUnit.update({ where: { id: leased.id }, data: { occupancyStatus: "rented" } });

  const rows = [
    { seq: 1, due: "2026-10-01", amount: 14000, paid: 14000, status: "paid" },
    { seq: 2, due: "2026-11-01", amount: 14000, paid: 14000, status: "paid" },
    { seq: 3, due: "2026-12-01", amount: 14000, paid: 0, status: "overdue" },
    { seq: 4, due: "2027-01-01", amount: 14000, paid: 0, status: "pending" },
  ];
  for (const row of rows) {
    await prisma.remInstallment.upsert({
      where: { id: `${lease.id}-i${row.seq}` },
      update: { status: row.status, paidAmount: D(row.paid) },
      create: {
        id: `${lease.id}-i${row.seq}`,
        companyId: COMPANY,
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
    where: { companyId_code: { companyId: COMPANY, code: "WH-RCP-1001" } },
    update: {},
    create: {
      companyId: COMPANY,
      code: "WH-RCP-1001",
      leaseId: lease.id,
      amount: D(14000),
      method: "bank_transfer",
      paidAt: day("2026-11-02"),
      reference: "TRF-88421",
    },
  });

  console.log(`[seed:alwaha] ${units.length} units, lease ${lease.code}, 4 installments, 1 receipt`);
}

main()
  .catch((error) => {
    console.error("[seed:alwaha] failed:", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
