import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { readSheet } from "./sheet-reader.js";
import { DocumentSequencesService } from "../finance/fiscal-periods.service.js";

type Entity = "products" | "customers" | "opening_balances";

interface ParsedRow {
  row: number;
  values: Record<string, string>;
  errors: string[];
}

const COLUMNS: Record<Entity, { key: string; aliases: string[]; required?: boolean }[]> = {
  products: [
    { key: "name", aliases: ["name", "الاسم", "اسم المنتج", "اسم الصنف", "product"], required: true },
    { key: "sku", aliases: ["sku", "الكود", "كود الصنف", "code"] },
    { key: "salePrice", aliases: ["salePrice", "سعر البيع", "السعر", "price"] },
    { key: "purchasePrice", aliases: ["purchasePrice", "سعر الشراء", "التكلفة", "cost"] },
    { key: "unitOfMeasure", aliases: ["unitOfMeasure", "الوحدة", "unit"] },
  ],
  customers: [
    { key: "name", aliases: ["name", "الاسم", "اسم العميل", "customer"], required: true },
    { key: "email", aliases: ["email", "البريد", "البريد الإلكتروني"] },
    { key: "phone", aliases: ["phone", "الهاتف", "الموبايل", "الجوال"] },
    { key: "taxNumber", aliases: ["taxNumber", "الرقم الضريبي"] },
    { key: "city", aliases: ["city", "المدينة"] },
  ],
  opening_balances: [
    { key: "accountCode", aliases: ["accountCode", "كود الحساب", "الحساب", "code"], required: true },
    { key: "debit", aliases: ["debit", "مدين"] },
    { key: "credit", aliases: ["credit", "دائن"] },
    { key: "description", aliases: ["description", "البيان", "الوصف"] },
  ],
};

/**
 * A sheet becomes records in two steps: preview reads and checks every row
 * without writing anything, and confirm creates the rows it previewed in one
 * transaction, with a report of the rows that failed and why.
 */
@Injectable()
export class ImportsService {
  constructor(private readonly prisma: PrismaService) {}

  private normalise(header: string) {
    return header.trim().toLowerCase().replace(/\s+/g, " ");
  }

  private mapHeader(entity: Entity, header: string[]): Record<number, string> {
    const columns = COLUMNS[entity];
    const map: Record<number, string> = {};
    header.forEach((title, index) => {
      const key = this.normalise(title);
      const match = columns.find((column) => column.aliases.some((alias) => this.normalise(alias) === key));
      if (match) map[index] = match.key;
    });
    return map;
  }

  private amount(value: string, field: string, errors: string[]) {
    if (value === undefined || value === "") return 0;
    const cleaned = value.replace(/[,\s]/g, "");
    const number = Number(cleaned);
    if (Number.isNaN(number)) {
      errors.push(`${field}: "${value}" is not a number`);
      return 0;
    }
    // a sheet holds whole currency units; the books hold minor units
    return Math.round(number * 100);
  }

  async preview(
    companyId: string,
    userId: string,
    input: { entity: Entity; fileName?: string; content?: string; base64?: string },
  ) {
    if (!COLUMNS[input.entity]) {
      throw new BadRequestException("entity must be products, customers or opening_balances");
    }
    const sheet = readSheet(input);
    if (sheet.length < 2) throw new BadRequestException("The sheet needs a header row and at least one row of data");
    const [header, ...dataRows] = sheet;
    const map = this.mapHeader(input.entity, header);
    const missing = COLUMNS[input.entity]
      .filter((column) => column.required && !Object.values(map).includes(column.key))
      .map((column) => column.key);
    if (missing.length > 0) {
      throw new BadRequestException(`The sheet has no column for: ${missing.join(", ")} (header row: ${header.join(" | ")})`);
    }

    const accountCodes =
      input.entity === "opening_balances"
        ? new Set(
            (
              await this.prisma.account.findMany({
                where: { companyId, deletedAt: null },
                select: { code: true },
              })
            ).map((a) => a.code),
          )
        : new Set<string>();

    const rows: ParsedRow[] = dataRows.map((cells, index) => {
      const values: Record<string, string> = {};
      for (const [position, key] of Object.entries(map)) values[key] = cells[Number(position)] ?? "";
      const errors: string[] = [];
      if (input.entity === "products" || input.entity === "customers") {
        if (!values.name) errors.push("name: required");
        if (input.entity === "products") {
          this.amount(values.salePrice ?? "", "salePrice", errors);
          this.amount(values.purchasePrice ?? "", "purchasePrice", errors);
        }
        if (input.entity === "customers" && values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) {
          errors.push(`email: "${values.email}" is not an email`);
        }
      } else {
        if (!values.accountCode) errors.push("accountCode: required");
        else if (!accountCodes.has(values.accountCode)) errors.push(`accountCode: "${values.accountCode}" is not in this company's chart`);
        const debit = this.amount(values.debit ?? "", "debit", errors);
        const credit = this.amount(values.credit ?? "", "credit", errors);
        if (debit === 0 && credit === 0) errors.push("debit/credit: a row needs an amount");
        if (debit > 0 && credit > 0) errors.push("debit/credit: a row cannot be both");
      }
      return { row: index + 2, values, errors };
    });

    const validRows = rows.filter((row) => row.errors.length === 0).length;
    const job = await this.prisma.importJob.create({
      data: {
        companyId,
        userId,
        entity: input.entity,
        fileName: input.fileName ?? "",
        status: "preview",
        totalRows: rows.length,
        validRows,
        invalidRows: rows.length - validRows,
        rows: rows as any,
      },
    });

    return {
      importId: job.id,
      entity: input.entity,
      columns: Object.values(map),
      total: rows.length,
      valid: validRows,
      invalid: rows.length - validRows,
      rows,
    };
  }

  async confirm(companyId: string, userId: string, importId: string) {
    const job = await this.prisma.importJob.findFirst({ where: { id: importId, companyId } });
    if (!job) throw new NotFoundException("Import not found");
    if (job.status === "committed") throw new BadRequestException("This import was already committed");
    const rows = (job.rows as unknown as ParsedRow[]) ?? [];
    const valid = rows.filter((row) => row.errors.length === 0);
    const failed = rows.filter((row) => row.errors.length > 0).map((row) => ({ row: row.row, values: row.values, errors: row.errors }));
    if (valid.length === 0) {
      throw new BadRequestException({ message: "No row in this sheet is valid", failedRows: failed });
    }

    const entity = job.entity as Entity;
    const created: any[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      if (entity === "products") {
        for (const row of valid) {
          const product = await tx.product.create({
            data: {
              companyId,
              name: row.values.name,
              sku: row.values.sku || null,
              salePrice: this.amount(row.values.salePrice ?? "", "salePrice", []),
              purchasePrice: this.amount(row.values.purchasePrice ?? "", "purchasePrice", []),
              unitOfMeasure: row.values.unitOfMeasure || null,
            },
          });
          created.push({ row: row.row, id: product.id, name: product.name });
        }
      } else if (entity === "customers") {
        for (const row of valid) {
          const customer = await tx.customer.create({
            data: {
              companyId,
              type: "COMPANY",
              accountName: row.values.name,
              email: row.values.email || null,
              phone: row.values.phone || null,
              taxNumber: row.values.taxNumber || null,
              city: row.values.city || null,
            },
          });
          created.push({ row: row.row, id: customer.id, name: row.values.name });
        }
      } else {
        // opening balances are one entry: the sheet has to balance, and the
        // entry lands with the rest of the import or not at all
        const lines = valid.map((row) => ({
          row: row.row,
          accountCode: row.values.accountCode,
          debit: this.amount(row.values.debit ?? "", "debit", []),
          credit: this.amount(row.values.credit ?? "", "credit", []),
          description: row.values.description || "رصيد افتتاحي",
        }));
        const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
        const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
        if (totalDebit !== totalCredit) {
          throw new BadRequestException(
            `The opening balances do not balance: debit ${totalDebit} !== credit ${totalCredit}`,
          );
        }
        const accounts = await tx.account.findMany({
          where: { companyId, code: { in: lines.map((line) => line.accountCode) }, deletedAt: null },
          select: { id: true, code: true },
        });
        const byCode = new Map(accounts.map((account) => [account.code, account.id]));
        const journal = await tx.journal.findFirst({ where: { companyId, code: "GEN", isActive: true } });
        if (!journal) throw new BadRequestException("No GEN journal is configured for this company");
        const entry = await tx.journalEntry.create({
          data: {
            companyId,
            journalId: journal.id,
            journalNumber: await DocumentSequencesService.nextNumber(tx as any, companyId, "opening_balance"),
            date: new Date(),
            reference: `OPENING-${job.id.slice(0, 8)}`,
            memo: `أرصدة افتتاحية مستوردة (${lines.length} سطر)`,
            status: "POSTED",
            createdById: userId,
            postedById: userId,
            postedAt: new Date(),
            totalDebit,
            totalCredit,
            currency: (await tx.company.findUnique({ where: { id: companyId }, select: { defaultCurrency: true } }))?.defaultCurrency ?? "SAR",
            sourceType: "ImportJob",
            sourceId: job.id,
            items: {
              create: lines.map((line, index) => ({
                companyId,
                accountId: byCode.get(line.accountCode)!,
                description: line.description,
                debit: line.debit,
                credit: line.credit,
                lineNumber: index + 1,
              })),
            },
          },
        });
        for (const line of lines) {
          const accountId = byCode.get(line.accountCode)!;
          const delta = line.debit - line.credit;
          if (delta !== 0) {
            await tx.account.update({
              where: { id: accountId },
              data: { currentBalance: { increment: delta } },
            });
          }
          created.push({ row: line.row, accountCode: line.accountCode, debit: line.debit, credit: line.credit });
        }
        return { entryId: entry.id, totalDebit, totalCredit, lines: lines.length };
      }
      return { lines: created.length };
    });

    const updated = await this.prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: "committed",
        committedAt: new Date(),
        result: { created, failed, summary: result } as any,
      },
    });

    return {
      importId: updated.id,
      entity,
      created: created.length,
      failed: failed.length,
      createdRows: created,
      failedRows: failed,
      result,
    };
  }

  async list(companyId: string) {
    return this.prisma.importJob.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        entity: true,
        fileName: true,
        status: true,
        totalRows: true,
        validRows: true,
        invalidRows: true,
        createdAt: true,
        committedAt: true,
      },
    });
  }
}
