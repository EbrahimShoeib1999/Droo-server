import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, DepreciationMethod } from "@prisma/client";
import { DocumentSequencesService } from "./fiscal-periods.service.js";

export class CreateFixedAssetDto {
  companyId!: string;
  assetNumber!: string;
  name!: string;
  description?: string;
  category?: string;
  purchaseDate!: Date;
  purchaseCost!: number;
  salvageValue?: number;
  usefulLifeMonths!: number;
  depreciationMethod?: DepreciationMethod;
  status?: string;
  location?: string;
  assignedToId?: string;
  // what the purchase was settled with: CASH, BANK, PAYABLE (owed to a vendor)
  // or OPENING (the asset was already owned before the books started)
  fundingSource?: string;
}

export class UpdateFixedAssetDto {
  name?: string;
  description?: string;
  category?: string;
  purchaseCost?: number;
  salvageValue?: number;
  usefulLifeMonths?: number;
  depreciationMethod?: DepreciationMethod;
  status?: string;
  location?: string;
  assignedToId?: string;
}

export class CreateDepreciationEntryDto {
  companyId!: string;
  assetId!: string;
  periodStart!: Date;
  periodEnd!: Date;
  depreciation!: number;
  accumulated!: number;
  bookValue!: number;
}

@Injectable()
export class FixedAssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    status?: string;
    category?: string;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.status) where.status = filters.status;
    if (filters.category) where.category = filters.category;

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.fixedAsset.findMany({
        where,
        include: { assignedTo: true, depreciationEntries: { orderBy: { periodStart: "desc" }, take: 1 } },
        orderBy: { assetNumber: "asc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.fixedAsset.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async findOne(id: string, companyId: string) {
    const asset = await this.prisma.fixedAsset.findFirst({
      where: { id, companyId },
      include: { assignedTo: true, depreciationEntries: { orderBy: { periodStart: "desc" } } },
    });
    if (!asset || asset.deletedAt) {
      throw new NotFoundException("Fixed asset not found");
    }
    return asset;
  }

  async create(data: CreateFixedAssetDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create an asset in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const existing = await this.prisma.fixedAsset.findUnique({
      where: { companyId_assetNumber: { companyId: data.companyId, assetNumber: data.assetNumber } },
    });
    if (existing) {
      throw new BadRequestException("Asset number already exists");
    }

    if (data.assignedToId) {
      const assigned = await this.prisma.user.findUnique({
        where: { id: data.assignedToId },
      });
      if (!assigned) {
        throw new NotFoundException("Assigned user not found");
      }
    }

    const depreciableAmount = data.purchaseCost - (data.salvageValue ?? 0);
    const monthlyDepreciation = data.depreciationMethod === "STRAIGHT_LINE"
      ? Math.round(depreciableAmount / data.usefulLifeMonths)
      : 0;

    // the asset and the entry that pays for it land together: an asset on the
    // register with no purchase entry leaves the balance sheet showing a contra
    // account for an asset that is not there
    const asset = await this.prisma.$transaction(async (tx) => {
      const created = await tx.fixedAsset.create({
        data: {
          companyId: data.companyId,
          assetNumber: data.assetNumber,
          name: data.name,
          description: data.description ?? null,
          category: data.category ?? null,
          purchaseDate: data.purchaseDate,
          purchaseCost: data.purchaseCost,
          salvageValue: data.salvageValue ?? 0,
          usefulLifeMonths: data.usefulLifeMonths,
          depreciationMethod: data.depreciationMethod ?? "STRAIGHT_LINE",
          accumulatedDepreciation: 0,
          currentValue: data.purchaseCost,
          status: data.status ?? "ACTIVE",
          location: data.location ?? null,
          assignedToId: data.assignedToId ?? null,
        },
      });

      const entry = await this.postPurchaseEntry(
        tx,
        data.companyId,
        created,
        data.fundingSource ?? "CASH",
        actorId,
      );

      return tx.fixedAsset.update({
        where: { id: created.id },
        data: { purchaseJournalEntryId: entry.id },
      });
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "FIXED_ASSET_CREATED",
      resourceType: "FixedAsset",
      resourceId: asset.id,
      after: {
        assetNumber: asset.assetNumber,
        name: asset.name,
        purchaseCost: asset.purchaseCost,
        fundingSource: data.fundingSource ?? "CASH",
        journalEntryId: asset.purchaseJournalEntryId,
      },
    });

    return asset;
  }

  /**
   * The entry that puts the asset on the books: the asset account is debited
   * with what it cost, and whatever paid for it is credited - cash, the bank,
   * a vendor owed, or opening equity when the company already owned it.
   */
  private async postPurchaseEntry(
    tx: any,
    companyId: string,
    asset: { id: string; assetNumber: string; name: string; purchaseCost: number; purchaseDate: Date },
    fundingSource: string,
    actorId?: string,
  ) {
    const find = async (codes: string[], type?: string) => {
      for (const code of codes) {
        const hit = await tx.account.findFirst({ where: { companyId, code, deletedAt: null } });
        if (hit) return hit;
      }
      if (!type) return null;
      // a chart without the template's codes: the asset side is the one
      // non-current asset account that is not a contra account
      const candidates = await tx.account.findMany({
        where: { companyId, type, deletedAt: null, isActive: true },
        orderBy: { code: "asc" },
      });
      const usable = candidates.filter(
        (a: any) => !["1290", "1520"].includes(a.code) && !/مجمع|accumulated/i.test(a.name ?? ""),
      );
      return usable[0] ?? null;
    };

    const assetAccount = await find(["1510"], "ASSET");
    if (!assetAccount) {
      throw new BadRequestException(
        "The chart has no fixed-asset account: add 1510 (الممتلكات والمصانع والمعدات)",
      );
    }
    const source = (fundingSource ?? "CASH").toUpperCase();
    const creditCodes: Record<string, string[]> = {
      CASH: ["1110", "1101"],
      BANK: ["1120", "1102"],
      PAYABLE: ["2110", "2101"],
      OPENING: ["3200", "3300", "3100"],
    };
    if (!creditCodes[source]) {
      throw new BadRequestException(
        `Unknown funding source ${fundingSource}: use CASH, BANK, PAYABLE or OPENING`,
      );
    }
    // opening equity: a chart that predates the template may carry a single
    // equity account under another code, and that is the right place for an
    // opening balance
    const creditAccount = await find(
      creditCodes[source],
      source === "OPENING" ? "EQUITY" : undefined,
    );
    if (!creditAccount) {
      throw new BadRequestException(
        `The chart has no account for a ${source} purchase (looked for ${creditCodes[source].join(", ")})`,
      );
    }

    const journal =
      (await tx.journal.findFirst({ where: { companyId, code: "GEN", isActive: true } })) ??
      (await tx.journal.findFirst({
        where: { companyId, isActive: true },
        orderBy: { code: "asc" },
      }));
    if (!journal) throw new BadRequestException("No active journal is configured for this company");

    const company = await tx.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    const memo =
      source === "OPENING"
        ? `قيد افتتاحي للأصل ${asset.name}`
        : `شراء الأصل ${asset.name}`;

    const entry = await tx.journalEntry.create({
      data: {
        companyId,
        journalId: journal.id,
        journalNumber: await DocumentSequencesService.nextNumber(
          tx,
          companyId,
          "fixed_asset_purchase",
        ),
        date: asset.purchaseDate,
        reference: asset.assetNumber,
        memo,
        status: "POSTED",
        createdById: actorId ?? asset.id,
        postedById: actorId ?? null,
        postedAt: new Date(),
        totalDebit: asset.purchaseCost,
        totalCredit: asset.purchaseCost,
        currency: company?.defaultCurrency ?? "SAR",
        sourceType: "FixedAssetPurchase",
        sourceId: asset.id,
        items: {
          create: [
            {
              companyId,
              accountId: assetAccount.id,
              description: `تكلفة الأصل ${asset.name}`,
              debit: asset.purchaseCost,
              credit: 0,
              lineNumber: 1,
            },
            {
              companyId,
              accountId: creditAccount.id,
              description: `${memo} - ${creditAccount.name}`,
              debit: 0,
              credit: asset.purchaseCost,
              lineNumber: 2,
            },
          ],
        },
      },
    });

    // currentBalance is debit-positive, so a debit line adds and a credit line
    // subtracts whatever the account type is
    await tx.account.update({
      where: { id: assetAccount.id },
      data: { currentBalance: { increment: asset.purchaseCost } },
    });
    await tx.account.update({
      where: { id: creditAccount.id },
      data: { currentBalance: { decrement: asset.purchaseCost } },
    });

    return entry;
  }

  /**
   * Posts the purchase entry for an asset that is already on the register - the
   * assets recorded before this existed, which owe the books an opening entry.
   */
  async postPurchase(
    companyId: string,
    id: string,
    fundingSource: string,
    actorId?: string,
  ) {
    const asset = await this.prisma.fixedAsset.findFirst({ where: { id, companyId } });
    if (!asset || asset.deletedAt) throw new NotFoundException("Fixed asset not found");
    if (asset.purchaseJournalEntryId) {
      throw new BadRequestException("The purchase entry for this asset is already posted");
    }

    const entry = await this.prisma.$transaction(async (tx) => {
      const posted = await this.postPurchaseEntry(
        tx,
        companyId,
        asset,
        fundingSource ?? "OPENING",
        actorId,
      );
      await tx.fixedAsset.update({
        where: { id },
        data: { purchaseJournalEntryId: posted.id },
      });
      return posted;
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "FIXED_ASSET_PURCHASE_POSTED",
      resourceType: "FixedAsset",
      resourceId: id,
      after: { journalEntryId: entry.id, fundingSource: fundingSource ?? "OPENING" },
    });

    return entry;
  }

  async update(id: string, data: UpdateFixedAssetDto, companyId: string, actorId?: string) {
    const asset = await this.prisma.fixedAsset.findFirst({
      where: { id, companyId },
    });
    if (!asset || asset.deletedAt) {
      throw new NotFoundException("Fixed asset not found");
    }

    if (data.assignedToId) {
      const assigned = await this.prisma.user.findUnique({
        where: { id: data.assignedToId },
      });
      if (!assigned) {
        throw new NotFoundException("Assigned user not found");
      }
    }

    const before = { ...asset };
    const updated = await this.prisma.fixedAsset.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.purchaseCost !== undefined && { purchaseCost: data.purchaseCost }),
        ...(data.salvageValue !== undefined && { salvageValue: data.salvageValue }),
        ...(data.usefulLifeMonths !== undefined && { usefulLifeMonths: data.usefulLifeMonths }),
        ...(data.depreciationMethod !== undefined && { depreciationMethod: data.depreciationMethod }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.location !== undefined && { location: data.location }),
        ...(data.assignedToId !== undefined && { assignedToId: data.assignedToId }),
      },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "FIXED_ASSET_UPDATED",
      resourceType: "FixedAsset",
      resourceId: id,
      before: { name: before.name, status: before.status, currentValue: before.currentValue },
      after: { name: updated.name, status: updated.status, currentValue: updated.currentValue },
    });

    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const asset = await this.prisma.fixedAsset.findFirst({
      where: { id, companyId },
    });
    if (!asset || asset.deletedAt) {
      throw new NotFoundException("Fixed asset not found");
    }

    if (asset.accumulatedDepreciation > 0) {
      throw new BadRequestException("Cannot delete asset with depreciation history");
    }

    await this.prisma.fixedAsset.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "FIXED_ASSET_DELETED",
      resourceType: "FixedAsset",
      resourceId: id,
      before: { assetNumber: asset.assetNumber, name: asset.name },
    });

    return { removed: true };
  }

  /**
   * One run is one transaction: the purchase entry an old asset is missing, the
   * depreciation rows, their journal entries and every balance move land
   * together, or the whole run is rolled back and the caller can simply retry.
   */
  async runDepreciation(companyId: string, periodStart: Date, periodEnd: Date, actorId?: string) {
    const result = await this.prisma.$transaction(
      (tx) => this.runDepreciationTx(tx, companyId, periodStart, periodEnd, actorId),
      { timeout: 60000, maxWait: 10000 },
    );
    // the audit rows describe a run that has committed, so they are written after
    // it: a rolled back run leaves no audit trail claiming otherwise
    for (const row of result.auditTrail) {
      await this.audit.record(companyId, actorId ?? "system", {
        action: "FIXED_ASSET_DEPRECIATION_RUN",
        resourceType: "FixedAsset",
        resourceId: row.assetId,
        after: row.after,
      });
    }
    const { auditTrail, ...response } = result;
    return response;
  }

  private async runDepreciationTx(
    client: any,
    companyId: string,
    periodStart: Date,
    periodEnd: Date,
    actorId?: string,
  ) {
    const assets = await client.fixedAsset.findMany({
      where: {
        companyId,
        status: "ACTIVE",
        deletedAt: null,
        purchaseDate: { lte: periodEnd },
      },
    });

    // the two accounts depreciation moves: expense up, accumulated depreciation up
    const [expenseAccount, accumulatedAccount] = await Promise.all([
      client.account.findFirst({ where: { companyId, code: "5201", deletedAt: null } }),
      client.account.findFirst({ where: { companyId, code: "1290", deletedAt: null } }),
    ]);
    if (!expenseAccount || !accumulatedAccount) {
      throw new BadRequestException(
        "The chart has no depreciation accounts: add 5201 (مصروف الإهلاك) and 1290 (مجمع إهلاك الأصول الثابتة)",
      );
    }
    const companyRow = await client.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    const currency = companyRow?.defaultCurrency ?? "SAR";
    // the general journal when the company has one, otherwise any active
    // journal: depreciation must not depend on a chart naming convention
    const journal =
      (await client.journal.findFirst({ where: { companyId, code: "GEN", isActive: true } })) ??
      (await client.journal.findFirst({
        where: { companyId, isActive: true },
        orderBy: { code: "asc" },
      }));
    if (!journal) throw new BadRequestException("No active journal is configured for this company");

    // A run covers every month the requested range touches: running a whole
    // year posts twelve monthly entries, instead of one month's amount wearing
    // a year's label.
    const months: { start: Date; end: Date }[] = [];
    for (
      let cursor = new Date(Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth(), 1));
      cursor.getTime() <= periodEnd.getTime();
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
    ) {
      months.push({
        start: cursor,
        end: new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0, 23, 59, 59, 999)),
      });
    }
    const accumulatedSoFar = new Map<string, number>(
      assets.map((asset: any) => [asset.id, asset.accumulatedDepreciation]),
    );

    const results = [];
    const auditTrail: Array<{ assetId: string; after: Record<string, unknown> }> = [];
    for (const month of months) {
    for (const asset of assets) {
      if (asset.purchaseDate > month.end) continue;

      let depreciation = 0;
      const depreciableAmount = asset.purchaseCost - asset.salvageValue;
      const accumulatedBefore = accumulatedSoFar.get(asset.id) ?? 0;

      if (asset.depreciationMethod === "STRAIGHT_LINE") {
        depreciation = Math.round(depreciableAmount / asset.usefulLifeMonths);
      }

      if (depreciation <= 0) continue;

      let newAccumulated = accumulatedBefore + depreciation;
      if (newAccumulated > depreciableAmount) {
        depreciation = depreciableAmount - accumulatedBefore;
        if (depreciation <= 0) continue;
        newAccumulated = depreciableAmount;
      }

      // an asset on the register with no purchase entry would put accumulated
      // depreciation on the balance sheet with nothing to reduce: give it its
      // opening entry first, then depreciate it
      if (!asset.purchaseJournalEntryId) {
        const opening = await this.postPurchaseEntry(
          this.prisma,
          companyId,
          asset,
          "OPENING",
          actorId,
        );
        await client.fixedAsset.update({
          where: { id: asset.id },
          data: { purchaseJournalEntryId: opening.id },
        });
      }

      // the run is idempotent per period: an asset already depreciated for this
      // month is skipped instead of hitting the unique constraint
      const already = await client.fixedAssetDepreciation.findFirst({
        where: { assetId: asset.id, periodStart: month.start },
      });
      if (already) continue;

      const entry = await (async () => {
        const entry = await client.fixedAssetDepreciation.create({
          data: {
            companyId,
            assetId: asset.id,
            periodStart: month.start,
            periodEnd: month.end,
            depreciation,
            accumulated: newAccumulated,
            bookValue: asset.purchaseCost - newAccumulated,
          },
        });

        await client.fixedAsset.update({
          where: { id: asset.id },
          data: {
            accumulatedDepreciation: newAccumulated,
            currentValue: asset.purchaseCost - newAccumulated,
            status: newAccumulated >= asset.purchaseCost - asset.salvageValue ? "DISPOSED" : asset.status,
          },
        });

        // one transaction: the depreciation row, the journal entry and both
        // account balances move together or not at all
        const journalEntry = await client.journalEntry.create({
          data: {
            companyId,
            journalId: journal.id,
            journalNumber: await DocumentSequencesService.nextNumber(
              client,
              companyId,
              "depreciation",
            ),
            date: month.end,
            reference: asset.assetNumber,
            memo: `ترحيل تلقائي لإهلاك الأصل ${asset.name}`,
            status: "POSTED",
            createdById: actorId ?? asset.id,
            postedById: actorId ?? null,
            postedAt: new Date(),
            totalDebit: depreciation,
            totalCredit: depreciation,
            currency: currency,
            sourceType: "FixedAssetDepreciation",
            sourceId: entry.id,
            items: {
              create: [
                {
                  companyId,
                  accountId: expenseAccount.id,
                  description: `إهلاك ${asset.name} للفترة ${month.start.toISOString().slice(0, 10)}`,
                  debit: depreciation,
                  credit: 0,
                  lineNumber: 1,
                },
                {
                  companyId,
                  accountId: accumulatedAccount.id,
                  description: `مجمع إهلاك ${asset.name} للفترة ${month.start.toISOString().slice(0, 10)}`,
                  debit: 0,
                  credit: depreciation,
                  lineNumber: 2,
                },
              ],
            },
          },
        });
        await client.fixedAssetDepreciation.update({
          where: { id: entry.id },
          data: { journalEntryId: journalEntry.id },
        });
        await client.account.update({
          where: { id: expenseAccount.id },
          data: { currentBalance: { increment: depreciation } },
        });
        // accumulated depreciation is a contra asset: a credit makes its
        // balance more negative, exactly as the ledger line does
        await client.account.update({
          where: { id: accumulatedAccount.id },
          data: { currentBalance: { decrement: depreciation } },
        });

        return { ...entry, journalEntryId: journalEntry.id };
      })();

      results.push(entry);
      accumulatedSoFar.set(asset.id, newAccumulated);

      auditTrail.push({
        assetId: asset.id,
        after: { depreciation, accumulated: newAccumulated, bookValue: asset.purchaseCost - newAccumulated },
      });
    }
    }

    if (results.length === 0 && assets.length > 0) {
      throw new BadRequestException(
        `Depreciation for the period starting ${periodStart.toISOString().slice(0, 10)} is already posted`,
      );
    }

    return { count: results.length, entries: results, auditTrail };
  }
}