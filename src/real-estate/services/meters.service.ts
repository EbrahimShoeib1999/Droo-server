import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { assertTenantRefs } from "../../common/tenant-refs.js";
import { containsAny, ListQuery, pageOf } from "../owners/list-query.js";
import { assertMoneyScale, dec, decOrZero, moneyString } from "../owners/money.js";

export const METER_TYPES = ["electricity", "water", "gas", "chilled_water"] as const;
export const METER_SORT_FIELDS = ["createdAt", "serialNumber", "meterType", "unitPrice"] as const;

export interface CreateMeterDto {
  unitId: string;
  meterType?: string;
  serialNumber: string;
  unitPrice?: string | number;
  currency?: string;
  lastReading?: string | number;
}

export interface UpdateMeterDto {
  meterType?: string;
  serialNumber?: string;
  unitPrice?: string | number;
  active?: boolean;
}

function bad(field: string, message: string): never {
  throw new BadRequestException({ message, errors: { [field]: [message] } });
}

/**
 * A meter belongs to a unit and carries the tariff (`unitPrice`) and the last reading that the
 * next reading is measured from. A serial number is unique per company: two rows for the same
 * physical meter would split one unit's consumption across two chains and bill it twice.
 *
 * `DELETE` deactivates (the schema has no `archived` column and a removed meter's readings still
 * have to be readable), and a meter with readings cannot be deleted outright.
 */
@Injectable()
export class MetersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    companyId: string,
    query: ListQuery,
    filters: { unitId?: string; meterType?: string; active?: string } = {},
  ) {
    const where: Record<string, unknown> = { companyId };
    if (filters.unitId) where.unitId = filters.unitId;
    if (filters.meterType) where.meterType = this.assertMeterType(filters.meterType);
    if (filters.active !== undefined) where.active = filters.active === "true";
    const search = containsAny(query.q, ["serialNumber"]);
    if (search) where.OR = search;

    const [meters, total] = await Promise.all([
      this.prisma.remMeter.findMany({
        where,
        orderBy: { [query.sort.field]: query.sort.direction } as never,
        skip: query.skip,
        take: query.take,
        include: { unit: { select: { id: true, code: true, name: true, propertyId: true } } },
      }),
      this.prisma.remMeter.count({ where }),
    ]);

    return pageOf(
      meters.map((meter) => this.present(meter)),
      total,
      query,
    );
  }

  async findOne(companyId: string, id: string) {
    const meter = await this.prisma.remMeter.findFirst({
      where: { id, companyId },
      include: {
        unit: { select: { id: true, code: true, name: true, propertyId: true } },
        readings: { orderBy: { readingDate: "desc" }, take: 12 },
      },
    });
    if (!meter) throw new NotFoundException("Meter not found");
    return {
      ...this.present(meter),
      readings: meter.readings.map((reading) => ({
        ...reading,
        reading: reading.reading.toFixed(3),
        previousReading: reading.previousReading?.toFixed(3) ?? null,
        consumption: reading.consumption.toFixed(3),
        unitPrice: reading.unitPrice.toFixed(4),
        amount: moneyString(reading.amount.toString()),
      })),
    };
  }

  async create(companyId: string, actorId: string, dto: CreateMeterDto) {
    await assertTenantRefs(companyId, [
      { value: dto.unitId, model: this.prisma.remUnit, label: "unitId" },
    ]);
    if (!dto.unitId) bad("unitId", "unitId is required");
    const serialNumber = dto.serialNumber?.trim();
    if (!serialNumber) bad("serialNumber", "serialNumber is required");
    const unitPrice = decOrZero(dto.unitPrice, "unitPrice");
    assertMoneyScale(unitPrice, "unitPrice");
    if (unitPrice.lessThan(0)) bad("unitPrice", "unitPrice cannot be negative");
    const lastReading = dto.lastReading === undefined ? null : dec(dto.lastReading, "lastReading");

    let created;
    try {
      created = await this.prisma.remMeter.create({
        data: {
          companyId,
          unitId: dto.unitId,
          meterType: this.assertMeterType(dto.meterType ?? "electricity"),
          serialNumber,
          unitPrice,
          currency: (dto.currency ?? "SAR").trim().toUpperCase(),
          lastReading,
          lastReadingAt: lastReading ? new Date() : null,
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new ConflictException({
          message: `Meter serial "${serialNumber}" is already registered in this company`,
          errors: { serialNumber: [`serialNumber "${serialNumber}" is already registered`] },
        });
      }
      throw error;
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_METER_CREATED",
      resourceType: "RemMeter",
      resourceId: created.id,
      after: { serialNumber: created.serialNumber, meterType: created.meterType, unitId: created.unitId },
    });
    return this.findOne(companyId, created.id);
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateMeterDto) {
    const meter = await this.getOwned(companyId, id);
    if (dto.serialNumber !== undefined) {
      const serialNumber = dto.serialNumber.trim();
      if (!serialNumber) bad("serialNumber", "serialNumber cannot be empty");
      const duplicate = await this.prisma.remMeter.findFirst({
        where: { companyId, serialNumber, id: { not: id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException({
          message: `Meter serial "${serialNumber}" is already registered in this company`,
          errors: { serialNumber: [`serialNumber "${serialNumber}" is already registered`] },
        });
      }
    }
    const unitPrice = dto.unitPrice === undefined ? undefined : dec(dto.unitPrice, "unitPrice");
    if (unitPrice) {
      assertMoneyScale(unitPrice, "unitPrice");
      if (unitPrice.lessThan(0)) bad("unitPrice", "unitPrice cannot be negative");
    }

    const updated = await this.prisma.remMeter.update({
      where: { id },
      data: {
        ...(dto.meterType !== undefined && { meterType: this.assertMeterType(dto.meterType) }),
        ...(dto.serialNumber !== undefined && { serialNumber: dto.serialNumber.trim() }),
        ...(unitPrice !== undefined && { unitPrice }),
        ...(dto.active !== undefined && { active: dto.active }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_METER_UPDATED",
      resourceType: "RemMeter",
      resourceId: id,
      before: { unitPrice: meter.unitPrice.toString(), active: meter.active },
    });
    return this.findOne(companyId, updated.id);
  }

  /** DELETE deactivates: readings stay readable and no historical bill loses its meter. */
  async deactivate(companyId: string, actorId: string, id: string) {
    const meter = await this.getOwned(companyId, id);
    if (!meter.active) {
      throw new ConflictException({
        message: `Meter ${meter.serialNumber} is already inactive`,
        errors: { _form: [`Meter ${meter.serialNumber} is already inactive`] },
      });
    }
    const updated = await this.prisma.remMeter.update({ where: { id }, data: { active: false } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_METER_DEACTIVATED",
      resourceType: "RemMeter",
      resourceId: id,
      before: { active: true },
      after: { active: false },
    });
    return this.present(updated);
  }

  async getOwned(companyId: string, id: string) {
    const meter = await this.prisma.remMeter.findFirst({ where: { id, companyId } });
    if (!meter) throw new NotFoundException("Meter not found");
    return meter;
  }

  private assertMeterType(value: string): string {
    const type = value.trim().toLowerCase();
    if (!(METER_TYPES as readonly string[]).includes(type)) {
      bad("meterType", `allowed: ${METER_TYPES.join(", ")}`);
    }
    return type;
  }

  private present(meter: any) {
    return {
      ...meter,
      unitPrice: meter.unitPrice.toFixed(4),
      lastReading: meter.lastReading?.toFixed(3) ?? null,
    };
  }
}
