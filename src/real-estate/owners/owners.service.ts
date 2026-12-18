import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { createWithSeriesCode } from "./code-series.js";
import { containsAny, ListQuery, pageOf } from "./list-query.js";
import { Dec, Decimal, moneyString } from "./money.js";

export const OWNER_TYPES = ["individual", "company"] as const;
export const OWNER_SORT_FIELDS = ["name", "createdAt", "code", "sharePercent"] as const;

export interface CreateOwnerDto {
  code?: string;
  ownerType?: string;
  nameEn: string;
  nameAr?: string;
  email?: string;
  phone?: string;
  nationalIdOrCr?: string;
  vatNumber?: string;
  address?: string;
  bankAccount?: string;
  iban?: string;
  userId?: string;
  notes?: string;
}

export type UpdateOwnerDto = Partial<CreateOwnerDto>;

function assertOwnerType(value: string | undefined): string {
  const type = (value ?? "individual").trim().toLowerCase();
  if (!(OWNER_TYPES as readonly string[]).includes(type)) {
    throw new BadRequestException({
      message: `Invalid ownerType "${value}"`,
      errors: { ownerType: [`allowed: ${OWNER_TYPES.join(", ")}`] },
    });
  }
  return type;
}

/**
 * Owners are the people and companies the portfolio belongs to. A row here is the only thing an
 * ownership share, a management agreement or a statement can point at, so deleting one is
 * refused while any of those still reference it (archive instead).
 */
@Injectable()
export class OwnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, query: ListQuery, filters: { ownerType?: string } = {}) {
    const where: Record<string, unknown> = { companyId, archived: false };
    if (filters.ownerType) where.ownerType = assertOwnerType(filters.ownerType);
    const search = containsAny(query.q, ["nameEn", "nameAr", "code", "nationalIdOrCr", "phone", "email"]);
    if (search) where.OR = search;

    const orderBy =
      query.sort.field === "name"
        ? { nameEn: query.sort.direction }
        : query.sort.field === "sharePercent"
          ? { nameEn: "asc" as const }
          : query.sort.field === "code"
            ? { code: query.sort.direction }
            : { createdAt: query.sort.direction };

    const [owners, total] = await Promise.all([
      this.prisma.remOwner.findMany({ where, orderBy, skip: query.skip, take: query.take }),
      this.prisma.remOwner.count({ where }),
    ]);

    const holdings = await this.holdingsByOwner(
      companyId,
      owners.map((owner) => owner.id),
    );
    const items = owners.map((owner) => {
      const holding = holdings.get(owner.id);
      return {
        ...owner,
        propertiesCount: holding?.properties.size ?? 0,
        unitsCount: holding?.units ?? 0,
        totalSharePercent: moneyString(holding?.shareTotal ?? "0"),
      };
    });

    // sharePercent sorts on the aggregate the row displays, so the order matches the column.
    if (query.sort.field === "sharePercent") {
      const direction = query.sort.direction === "asc" ? 1 : -1;
      items.sort((a, b) => direction * (Number(a.totalSharePercent) - Number(b.totalSharePercent)));
    }

    return pageOf(items, total, query);
  }

  async findOne(companyId: string, id: string) {
    const owner = await this.prisma.remOwner.findFirst({
      where: { id, companyId },
      include: {
        agreements: { orderBy: { startsAt: "desc" } },
        unitShares: {
          include: {
            unit: {
              select: {
                id: true,
                code: true,
                name: true,
                propertyId: true,
                building: { select: { propertyId: true } },
              },
            },
          },
        },
        statements: {
          orderBy: { periodStart: "desc" },
          take: 12,
          select: {
            id: true,
            code: true,
            periodStart: true,
            periodEnd: true,
            netPayout: true,
            currency: true,
            status: true,
            paidAt: true,
          },
        },
      },
    });
    if (!owner) throw new NotFoundException("Owner not found");
    return owner;
  }

  async create(companyId: string, actorId: string, dto: CreateOwnerDto) {
    const nameEn = dto.nameEn?.trim();
    if (!nameEn) {
      throw new BadRequestException({
        message: "nameEn is required",
        errors: { nameEn: ["nameEn is required"] },
      });
    }
    const created = await createWithSeriesCode(
      this.prisma.remOwner,
      companyId,
      "OWN",
      dto.code,
      (code) =>
        this.prisma.remOwner.create({
          data: {
            companyId,
            code,
            ownerType: assertOwnerType(dto.ownerType),
            nameEn,
            nameAr: dto.nameAr,
            email: dto.email,
            phone: dto.phone,
            nationalIdOrCr: dto.nationalIdOrCr,
            vatNumber: dto.vatNumber,
            address: dto.address,
            bankAccount: dto.bankAccount,
            iban: dto.iban,
            userId: dto.userId,
            notes: dto.notes,
          },
        }),
      "Owner",
    );

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNER_CREATED",
      resourceType: "RemOwner",
      resourceId: created.id,
      after: { code: created.code, nameEn: created.nameEn, ownerType: created.ownerType },
    });
    return created;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateOwnerDto) {
    await this.getOwned(companyId, id);
    if (dto.nameEn !== undefined && !dto.nameEn.trim()) {
      throw new BadRequestException({
        message: "nameEn cannot be empty",
        errors: { nameEn: ["nameEn cannot be empty"] },
      });
    }
    if (dto.code !== undefined) {
      throw new BadRequestException({
        message: "code cannot be changed",
        errors: { code: ["code cannot be changed"] },
      });
    }

    const updated = await this.prisma.remOwner.update({
      where: { id },
      data: {
        ...(dto.nameEn !== undefined && { nameEn: dto.nameEn.trim() }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.ownerType !== undefined && { ownerType: assertOwnerType(dto.ownerType) }),
        ...(dto.email !== undefined && { email: dto.email }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.nationalIdOrCr !== undefined && { nationalIdOrCr: dto.nationalIdOrCr }),
        ...(dto.vatNumber !== undefined && { vatNumber: dto.vatNumber }),
        ...(dto.address !== undefined && { address: dto.address }),
        ...(dto.bankAccount !== undefined && { bankAccount: dto.bankAccount }),
        ...(dto.iban !== undefined && { iban: dto.iban }),
        ...(dto.userId !== undefined && { userId: dto.userId }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNER_UPDATED",
      resourceType: "RemOwner",
      resourceId: id,
    });
    return updated;
  }

  /** DELETE archives. An owner with agreements or statements is refused: those rows would point
   * at an archived owner and a payout history with a hole in it is not recoverable. */
  async archive(companyId: string, actorId: string, id: string) {
    const owner = await this.getOwned(companyId, id);
    const [agreements, statements] = await Promise.all([
      this.prisma.remManagementAgreement.count({ where: { companyId, ownerId: id } }),
      this.prisma.remOwnerStatement.count({ where: { companyId, ownerId: id } }),
    ]);
    if (agreements > 0 || statements > 0) {
      throw new ConflictException({
        message: `Owner ${owner.code} has ${agreements} management agreement(s) and ${statements} statement(s)`,
        errors: {
          _form: [
            "An owner with management agreements or owner statements cannot be archived; terminate the agreements first",
          ],
        },
      });
    }

    const archived = await this.prisma.remOwner.update({
      where: { id },
      data: { archived: true },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNER_ARCHIVED",
      resourceType: "RemOwner",
      resourceId: id,
      before: { archived: false },
      after: { archived: true },
    });
    return archived;
  }

  /** The owner row, or 404 — every write goes through here so no write can cross tenants. */
  async getOwned(companyId: string, id: string) {
    const owner = await this.prisma.remOwner.findFirst({ where: { id, companyId } });
    if (!owner) throw new NotFoundException("Owner not found");
    return owner;
  }

  /** units/properties/percent held per owner, from the unit shares that drive allocation. */
  private async holdingsByOwner(companyId: string, ownerIds: string[]) {
    const result = new Map<string, { units: number; shareTotal: Dec; properties: Set<string> }>();
    if (ownerIds.length === 0) return result;

    const shares = await this.prisma.remUnitOwnership.findMany({
      where: { companyId, ownerId: { in: ownerIds } },
      select: {
        ownerId: true,
        sharePercent: true,
        unit: { select: { propertyId: true, building: { select: { propertyId: true } } } },
      },
    });

    for (const share of shares) {
      const entry =
        result.get(share.ownerId) ??
        { units: 0, shareTotal: new Decimal(0), properties: new Set<string>() };
      entry.units += 1;
      entry.shareTotal = entry.shareTotal.plus(share.sharePercent.toString());
      const propertyId = share.unit?.propertyId ?? share.unit?.building?.propertyId ?? null;
      if (propertyId) entry.properties.add(propertyId);
      result.set(share.ownerId, entry);
    }
    return result;
  }
}
