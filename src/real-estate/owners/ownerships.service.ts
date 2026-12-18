import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { assertMoneyScale, Dec, Decimal, dec, moneyString, sumDecimals } from "./money.js";

export interface UnitShareDto {
  ownerId: string;
  sharePercent: string | number;
}

export interface PropertyShareDto {
  ownerName: string;
  ownerType?: string;
  sharePercent: string | number;
  nationalIdOrCr?: string;
  phone?: string;
  email?: string;
  bankAccount?: string;
  notes?: string;
}

const HUNDRED = new Decimal(100);

function shareTotalError(label: string, total: Dec): never {
  throw new BadRequestException({
    message: `Ownership shares must total 100 (got ${moneyString(total)})`,
    errors: { [label]: [`shares must total 100 (got ${moneyString(total)})`] },
  });
}

function fieldError(field: string, message: string): never {
  throw new BadRequestException({ message, errors: { [field]: [message] } });
}

/**
 * Ownership shares answer one question: who is entitled to the money this unit or property
 * earns. Both levels are validated the same way — every share is a positive Decimal with at
 * most two decimals, no owner appears twice, and the set must total exactly 100.00. A set that
 * totals 99.99 or 100.01 is a 400, not a rounding accident to fix later: every statement built
 * on it would be wrong by the difference.
 *
 * Unit shares (`RemUnitOwnership`) are the authoritative allocation the statements use: they
 * point at a real `RemOwner`. Property shares (`RemOwnership`) are the property-level registry
 * the property screen shows; they store the owner's name, and `RemOwnership` has no ownerId
 * column, so they cannot feed an owner statement.
 */
@Injectable()
export class OwnershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- unit-level shares ----

  async listUnitShares(companyId: string, unitId: string) {
    await this.getUnit(companyId, unitId);
    const shares = await this.prisma.remUnitOwnership.findMany({
      where: { companyId, unitId },
      include: { owner: { select: { id: true, code: true, nameEn: true, nameAr: true, ownerType: true } } },
      orderBy: { sharePercent: "desc" },
    });
    return {
      items: shares,
      totalSharePercent: moneyString(sumDecimals(shares.map((share) => new Decimal(share.sharePercent.toString())))),
    };
  }

  async replaceUnitShares(companyId: string, actorId: string, unitId: string, shares: UnitShareDto[]) {
    const unit = await this.getUnit(companyId, unitId);
    const normalised = this.validateUnitShares(shares);
    const ownerIds = normalised.map((share) => share.ownerId);
    const owners = await this.prisma.remOwner.findMany({
      where: { id: { in: ownerIds }, companyId, archived: false },
      select: { id: true },
    });
    const known = new Set(owners.map((owner) => owner.id));
    const missing = ownerIds.filter((ownerId) => !known.has(ownerId));
    if (missing.length > 0) {
      fieldError("ownerships", `owner ${missing[0]} does not exist in this company`);
    }

    const total = sumDecimals(normalised.map((share) => share.sharePercent));
    if (!total.equals(HUNDRED)) shareTotalError("ownerships", total);

    await this.prisma.$transaction(async (tx) => {
      await tx.remUnitOwnership.deleteMany({ where: { companyId, unitId } });
      for (const share of normalised) {
        await tx.remUnitOwnership.create({
          data: {
            companyId,
            unitId,
            ownerId: share.ownerId,
            sharePercent: share.sharePercent,
          },
        });
      }
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_OWNERSHIP_REPLACED",
      resourceType: "RemUnit",
      resourceId: unitId,
      after: {
        unit: unit.code,
        shares: normalised.map((share) => ({
          ownerId: share.ownerId,
          sharePercent: moneyString(share.sharePercent),
        })),
      },
    });

    return this.listUnitShares(companyId, unitId);
  }

  private validateUnitShares(shares: UnitShareDto[]) {
    if (!Array.isArray(shares) || shares.length === 0) {
      fieldError("ownerships", "at least one ownership share is required");
    }
    const seen = new Set<string>();
    return shares.map((share, index) => {
      const ownerId = String(share?.ownerId ?? "").trim();
      if (!ownerId) fieldError(`ownerships[${index}].ownerId`, "ownerId is required");
      if (seen.has(ownerId)) {
        fieldError(`ownerships[${index}].ownerId`, `owner ${ownerId} appears twice`);
      }
      seen.add(ownerId);
      const percent = dec(share?.sharePercent, `ownerships[${index}].sharePercent`);
      assertMoneyScale(percent, `ownerships[${index}].sharePercent`);
      if (!percent.greaterThan(0) || percent.greaterThan(HUNDRED)) {
        fieldError(`ownerships[${index}].sharePercent`, "sharePercent must be greater than 0 and at most 100");
      }
      return { ownerId, sharePercent: percent };
    });
  }

  private async getUnit(companyId: string, unitId: string) {
    const unit = await this.prisma.remUnit.findFirst({
      where: { id: unitId, companyId },
      select: { id: true, code: true, archived: true },
    });
    if (!unit || unit.archived) throw new NotFoundException("Unit not found");
    return unit;
  }

  // ---- property-level shares ----

  async listPropertyShares(companyId: string, propertyId: string) {
    await this.getProperty(companyId, propertyId);
    const shares = await this.prisma.remOwnership.findMany({
      where: { companyId, propertyId },
      orderBy: { sharePercent: "desc" },
    });
    return {
      items: shares.map((share) => ({ ...share, sharePercent: moneyString(share.sharePercent.toString()) })),
      totalSharePercent: moneyString(
        sumDecimals(shares.map((share) => new Decimal(String(share.sharePercent)))),
      ),
    };
  }

  async replacePropertyShares(
    companyId: string,
    actorId: string,
    propertyId: string,
    shares: PropertyShareDto[],
  ) {
    const property = await this.getProperty(companyId, propertyId);
    if (!Array.isArray(shares) || shares.length === 0) {
      fieldError("ownerships", "at least one ownership share is required");
    }

    const seen = new Set<string>();
    const normalised = shares.map((share, index) => {
      const ownerName = String(share?.ownerName ?? "").trim();
      if (!ownerName) fieldError(`ownerships[${index}].ownerName`, "ownerName is required");
      const key = ownerName.toLowerCase();
      if (seen.has(key)) {
        fieldError(`ownerships[${index}].ownerName`, `owner "${ownerName}" appears twice`);
      }
      seen.add(key);
      const percent = dec(share?.sharePercent, `ownerships[${index}].sharePercent`);
      assertMoneyScale(percent, `ownerships[${index}].sharePercent`);
      if (!percent.greaterThan(0) || percent.greaterThan(HUNDRED)) {
        fieldError(`ownerships[${index}].sharePercent`, "sharePercent must be greater than 0 and at most 100");
      }
      const ownerType = (share.ownerType ?? "individual").trim().toLowerCase();
      if (ownerType !== "individual" && ownerType !== "company") {
        fieldError(`ownerships[${index}].ownerType`, "allowed: individual, company");
      }
      return {
        ownerName,
        ownerType,
        sharePercent: percent,
        nationalIdOrCr: share.nationalIdOrCr,
        phone: share.phone,
        email: share.email,
        bankAccount: share.bankAccount,
        notes: share.notes,
      };
    });

    const total = sumDecimals(normalised.map((share) => share.sharePercent));
    if (!total.equals(HUNDRED)) shareTotalError("ownerships", total);

    await this.prisma.$transaction(async (tx) => {
      await tx.remOwnership.deleteMany({ where: { companyId, propertyId } });
      for (const share of normalised) {
        await tx.remOwnership.create({
          data: {
            companyId,
            propertyId,
            ownerName: share.ownerName,
            ownerType: share.ownerType,
            sharePercent: Number(share.sharePercent.toFixed(2)),
            nationalIdOrCr: share.nationalIdOrCr,
            phone: share.phone,
            email: share.email,
            bankAccount: share.bankAccount,
            notes: share.notes,
          },
        });
      }
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROPERTY_OWNERSHIP_REPLACED",
      resourceType: "RemProperty",
      resourceId: propertyId,
      after: {
        property: property.code,
        shares: normalised.map((share) => ({
          ownerName: share.ownerName,
          sharePercent: moneyString(share.sharePercent),
        })),
      },
    });

    return this.listPropertyShares(companyId, propertyId);
  }

  private async getProperty(companyId: string, propertyId: string) {
    const property = await this.prisma.remProperty.findFirst({
      where: { id: propertyId, companyId },
      select: { id: true, code: true, archived: true },
    });
    if (!property || property.archived) throw new NotFoundException("Property not found");
    return property;
  }

  /** Used by the agreements service: a unit must exist before an agreement can scope to it. */
  async assertUnitExists(companyId: string, unitId: string): Promise<void> {
    try {
      await this.getUnit(companyId, unitId);
    } catch {
      throw new ConflictException({
        message: `unit ${unitId} does not exist in this company`,
        errors: { unitId: [`unit ${unitId} does not exist in this company`] },
      });
    }
  }
}
