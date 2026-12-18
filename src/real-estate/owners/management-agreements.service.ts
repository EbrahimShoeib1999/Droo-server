import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { assertTenantRefs } from "../../common/tenant-refs.js";
import { ListQuery, pageOf, parseDate } from "./list-query.js";
import { assertMoneyScale, Decimal, decOrZero, moneyString } from "./money.js";
import { OwnersService } from "./owners.service.js";

export const AGREEMENT_SCOPES = ["property", "unit"] as const;
export const AGREEMENT_STATUSES = ["active", "suspended", "terminated"] as const;
export const AGREEMENT_SORT_FIELDS = ["startsAt", "createdAt", "feePercent", "status"] as const;

export interface CreateAgreementDto {
  ownerId: string;
  propertyId?: string | null;
  scope?: string;
  unitId?: string | null;
  feePercent?: string | number;
  feeFixed?: string | number;
  currency?: string;
  startsAt: string;
  endsAt?: string | null;
  status?: string;
  terms?: string;
}

function bad(field: string, message: string): never {
  throw new BadRequestException({ message, errors: { [field]: [message] } });
}

/**
 * A management agreement is how the owner pays the company to run the property: a percentage of
 * the revenue it covers, a fixed fee, or both. The statement engine reads these rows, so the
 * shape is enforced here — one scope (a unit, or a property, or the whole portfolio when both
 * ids are absent), one active agreement per target at a time, and fees that are real Decimals.
 */
@Injectable()
export class ManagementAgreementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly owners: OwnersService,
  ) {}

  async list(
    companyId: string,
    query: ListQuery,
    filters: { ownerId?: string; propertyId?: string; unitId?: string; status?: string } = {},
  ) {
    const where: Record<string, unknown> = { companyId };
    if (filters.ownerId) where.ownerId = filters.ownerId;
    if (filters.propertyId) where.propertyId = filters.propertyId;
    if (filters.unitId) where.unitId = filters.unitId;
    if (filters.status) where.status = this.assertStatus(filters.status);

    const [agreements, total] = await Promise.all([
      this.prisma.remManagementAgreement.findMany({
        where,
        orderBy: { [query.sort.field]: query.sort.direction } as never,
        skip: query.skip,
        take: query.take,
        include: { owner: { select: { id: true, code: true, nameEn: true, nameAr: true } } },
      }),
      this.prisma.remManagementAgreement.count({ where }),
    ]);

    return pageOf(
      agreements.map((agreement) => ({
        ...agreement,
        feePercent: moneyString(agreement.feePercent.toString()),
        feeFixed: moneyString(agreement.feeFixed.toString()),
      })),
      total,
      query,
    );
  }

  async findOne(companyId: string, id: string) {
    const agreement = await this.prisma.remManagementAgreement.findFirst({
      where: { id, companyId },
      include: { owner: { select: { id: true, code: true, nameEn: true, nameAr: true } } },
    });
    if (!agreement) throw new NotFoundException("Management agreement not found");
    return {
      ...agreement,
      feePercent: moneyString(agreement.feePercent.toString()),
      feeFixed: moneyString(agreement.feeFixed.toString()),
    };
  }

  async create(companyId: string, actorId: string, dto: CreateAgreementDto) {
    const shaped = await this.validate(companyId, dto, null);
    await this.assertNoOverlap(companyId, shaped, null);

    const created = await this.prisma.remManagementAgreement.create({
      data: { companyId, ...shaped },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MANAGEMENT_AGREEMENT_CREATED",
      resourceType: "RemManagementAgreement",
      resourceId: created.id,
      after: {
        ownerId: created.ownerId,
        scope: created.scope,
        feePercent: moneyString(created.feePercent.toString()),
        feeFixed: moneyString(created.feeFixed.toString()),
      },
    });
    return this.findOne(companyId, created.id);
  }

  async update(companyId: string, actorId: string, id: string, dto: Partial<CreateAgreementDto>) {
    const existing = await this.getOwned(companyId, id);
    const shaped = await this.validate(
      companyId,
      {
        ownerId: dto.ownerId ?? existing.ownerId,
        propertyId: dto.propertyId !== undefined ? dto.propertyId : existing.propertyId,
        unitId: dto.unitId !== undefined ? dto.unitId : existing.unitId,
        scope: dto.scope ?? existing.scope,
        feePercent: dto.feePercent ?? existing.feePercent.toString(),
        feeFixed: dto.feeFixed ?? existing.feeFixed.toString(),
        currency: dto.currency ?? existing.currency,
        startsAt: dto.startsAt ?? existing.startsAt.toISOString(),
        endsAt: dto.endsAt !== undefined ? dto.endsAt : existing.endsAt?.toISOString() ?? null,
        status: dto.status ?? existing.status,
        terms: dto.terms ?? existing.terms ?? undefined,
      },
      existing,
    );
    await this.assertNoOverlap(companyId, shaped, existing);

    const updated = await this.prisma.remManagementAgreement.update({
      where: { id },
      data: shaped,
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MANAGEMENT_AGREEMENT_UPDATED",
      resourceType: "RemManagementAgreement",
      resourceId: id,
    });
    return this.findOne(companyId, updated.id);
  }

  /** Terminating keeps the row: a statement from a past period still has to explain its fee. */
  async terminate(companyId: string, actorId: string, id: string, endsAt?: string) {
    const existing = await this.getOwned(companyId, id);
    if (existing.status === "terminated") {
      throw new ConflictException({
        message: "Management agreement is already terminated",
        errors: { _form: ["Management agreement is already terminated"] },
      });
    }
    const end = parseDate(endsAt, "endsAt") ?? new Date();
    if (end < existing.startsAt) bad("endsAt", "endsAt cannot be before startsAt");

    const updated = await this.prisma.remManagementAgreement.update({
      where: { id },
      data: { status: "terminated", endsAt: end },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MANAGEMENT_AGREEMENT_TERMINATED",
      resourceType: "RemManagementAgreement",
      resourceId: id,
      before: { status: existing.status },
      after: { status: "terminated", endsAt: end.toISOString() },
    });
    return this.findOne(companyId, updated.id);
  }

  private async getOwned(companyId: string, id: string) {
    const agreement = await this.prisma.remManagementAgreement.findFirst({ where: { id, companyId } });
    if (!agreement) throw new NotFoundException("Management agreement not found");
    return agreement;
  }

  private assertStatus(value: string): string {
    const status = value.trim().toLowerCase();
    if (!(AGREEMENT_STATUSES as readonly string[]).includes(status)) {
      bad("status", `allowed: ${AGREEMENT_STATUSES.join(", ")}`);
    }
    return status;
  }

  /** Shape validation shared by create and update: refs, scope, dates and fee decimals. */
  private async validate(
    companyId: string,
    dto: CreateAgreementDto,
    existing: { id: string } | null,
  ) {
    await this.owners.getOwned(companyId, dto.ownerId);
    await assertTenantRefs(companyId, [
      { value: dto.propertyId, model: this.prisma.remProperty, label: "propertyId" },
      { value: dto.unitId, model: this.prisma.remUnit, label: "unitId" },
    ]);

    const scope = (dto.scope ?? (dto.unitId ? "unit" : "property")).trim().toLowerCase();
    if (!(AGREEMENT_SCOPES as readonly string[]).includes(scope)) {
      bad("scope", `allowed: ${AGREEMENT_SCOPES.join(", ")}`);
    }
    if (scope === "unit" && !dto.unitId) bad("unitId", "a unit-scoped agreement requires unitId");
    if (scope === "property" && dto.unitId) bad("unitId", "a property-scoped agreement cannot carry unitId");

    const startsAt = parseDate(dto.startsAt, "startsAt");
    if (!startsAt) bad("startsAt", "startsAt is required");
    const endsAt = parseDate(dto.endsAt ?? undefined, "endsAt") ?? null;
    if (endsAt && endsAt < startsAt) bad("endsAt", "endsAt cannot be before startsAt");

    const feePercent = decOrZero(dto.feePercent, "feePercent");
    assertMoneyScale(feePercent, "feePercent");
    if (feePercent.lessThan(0) || feePercent.greaterThan(new Decimal(100))) {
      bad("feePercent", "feePercent must be between 0 and 100");
    }
    const feeFixed = decOrZero(dto.feeFixed, "feeFixed");
    assertMoneyScale(feeFixed, "feeFixed");
    if (feeFixed.lessThan(0)) bad("feeFixed", "feeFixed cannot be negative");
    if (feePercent.isZero() && feeFixed.isZero()) {
      bad("feePercent", "an agreement needs a feePercent, a feeFixed, or both");
    }

    const status = this.assertStatus(dto.status ?? "active");

    return {
      ownerId: dto.ownerId,
      propertyId: dto.propertyId ?? null,
      unitId: dto.unitId ?? null,
      scope,
      feePercent,
      feeFixed,
      currency: (dto.currency ?? "SAR").trim().toUpperCase(),
      startsAt,
      endsAt,
      status,
      terms: dto.terms ?? null,
    };
  }

  /** Two active agreements over the same target in the same window would bill the owner twice. */
  private async assertNoOverlap(
    companyId: string,
    shaped: { ownerId: string; scope: string; propertyId: string | null; unitId: string | null; startsAt: Date; endsAt: Date | null; status: string },
    existing: { id: string } | null,
  ) {
    if (shaped.status !== "active") return;
    const overlap = await this.prisma.remManagementAgreement.findFirst({
      where: {
        companyId,
        ownerId: shaped.ownerId,
        status: "active",
        scope: shaped.scope,
        propertyId: shaped.propertyId,
        unitId: shaped.unitId,
        ...(existing ? { id: { not: existing.id } } : {}),
        startsAt: shaped.endsAt ? { lte: shaped.endsAt } : undefined,
        OR: [{ endsAt: null }, { endsAt: { gte: shaped.startsAt } }],
      },
      select: { id: true },
    });
    if (overlap) {
      throw new ConflictException({
        message: "An active management agreement already covers this target in this period",
        errors: {
          _form: ["An active management agreement already covers this target in this period"],
        },
      });
    }
  }
}
