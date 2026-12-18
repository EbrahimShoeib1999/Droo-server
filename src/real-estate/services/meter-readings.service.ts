import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { createWithSeriesCode } from "../owners/code-series.js";
import { ListQuery, pageOf, parseDate } from "../owners/list-query.js";
import { assertMoneyScale, Decimal, dec, moneyString } from "../owners/money.js";
import { computeReading } from "./consumption.js";

export const READING_SORT_FIELDS = ["readingDate", "amount", "consumption", "createdAt"] as const;

export interface CreateReadingDto {
  meterId: string;
  readingDate: string;
  reading: string | number;
  unitPrice?: string | number;
  recordedById?: string;
}

export interface CorrectReadingDto {
  readingDate?: string;
  reading?: string | number;
  unitPrice?: string | number;
}

function bad(field: string, message: string): never {
  throw new BadRequestException({ message, errors: { [field]: [message] } });
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A reading belongs to a day, not to an instant: `2026-03-01` and `2026-03-01T00:00:00Z` are the
 * same reading, and the `@@unique([meterId, readingDate])` constraint only means "one per day"
 * if the stored value is normalised. A date-only input becomes UTC midnight; a full timestamp is
 * kept as sent.
 */
function readingDay(value: string | undefined, field: string): Date | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  if (DATE_ONLY.test(raw)) return new Date(`${raw}T00:00:00.000Z`);
  return parseDate(raw, field);
}

/**
 * A meter reading closes one period on one meter: previous reading in, consumption and amount
 * out, and the meter's `lastReading` advanced so the next reading starts from here.
 *
 * Three rules keep the chain honest:
 *   - one reading per meter per date (`@@unique([meterId, readingDate])`);
 *   - a reading cannot be below the previous one (a replaced meter gets a new meter row);
 *   - only the newest reading of a meter can be corrected — correcting an older one would leave
 *     every reading after it measured from a number that is no longer true.
 *
 * Billing a reading creates the unit's service charge and links it back, so the same consumption
 * cannot be charged twice.
 */
@Injectable()
export class MeterReadingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    companyId: string,
    query: ListQuery,
    filters: {
      meterId?: string;
      unitId?: string;
      meterType?: string;
      from?: string;
      to?: string;
      billed?: string;
    } = {},
  ) {
    const where: Record<string, unknown> = { companyId };
    if (filters.meterId) where.meterId = filters.meterId;
    if (filters.unitId) where.meter = { is: { unitId: filters.unitId } };
    if (filters.meterType) where.meter = { is: { ...(filters.unitId ? { unitId: filters.unitId } : {}), meterType: filters.meterType } };
    if (filters.billed !== undefined) where.billed = filters.billed === "true";
    const from = parseDate(filters.from, "from");
    const to = parseDate(filters.to, "to");
    if (from || to) where.readingDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

    const [readings, total] = await Promise.all([
      this.prisma.remMeterReading.findMany({
        where,
        orderBy: { [query.sort.field]: query.sort.direction } as never,
        skip: query.skip,
        take: query.take,
        include: {
          meter: {
            select: {
              id: true,
              meterType: true,
              serialNumber: true,
              unitId: true,
              unit: { select: { code: true, propertyId: true } },
            },
          },
        },
      }),
      this.prisma.remMeterReading.count({ where }),
    ]);

    return pageOf(
      readings.map((reading) => this.present(reading)),
      total,
      query,
    );
  }

  async findOne(companyId: string, id: string) {
    const reading = await this.prisma.remMeterReading.findFirst({
      where: { id, companyId },
      include: { meter: { select: { id: true, meterType: true, serialNumber: true, unitId: true } } },
    });
    if (!reading) throw new NotFoundException("Meter reading not found");
    return this.present(reading);
  }

  async create(companyId: string, actorId: string, dto: CreateReadingDto) {
    const meter = await this.prisma.remMeter.findFirst({
      where: { id: dto.meterId, companyId },
    });
    if (!meter) throw new NotFoundException("Meter not found");
    if (!meter.active) {
      throw new ConflictException({
        message: `Meter ${meter.serialNumber} is inactive`,
        errors: { meterId: [`Meter ${meter.serialNumber} is inactive`] },
      });
    }

    const readingDate = readingDay(dto.readingDate, "readingDate");
    if (!readingDate) bad("readingDate", "readingDate is required");
    const reading = dec(dto.reading, "reading");
    const unitPrice = dto.unitPrice === undefined
      ? new Decimal(meter.unitPrice.toString())
      : dec(dto.unitPrice, "unitPrice");
    assertMoneyScale(unitPrice, "unitPrice");

    await this.assertNoReadingOnDay(companyId, meter.id, readingDate, null);
    const previous = await this.previousReadingFor(companyId, meter.id, readingDate, meter.lastReading?.toString() ?? null);
    const computed = computeReading({
      reading,
      previousReading: previous === null ? null : new Decimal(previous),
      unitPrice,
    });

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.remMeterReading.create({
          data: {
            companyId,
            meterId: meter.id,
            readingDate,
            reading,
            previousReading: computed.previousReading,
            consumption: computed.consumption,
            unitPrice,
            amount: computed.amount,
            currency: meter.currency,
            recordedById: dto.recordedById ?? actorId,
          },
        });
        // The meter only advances when this reading is the newest one.
        const newest = await tx.remMeterReading.findFirst({
          where: { companyId, meterId: meter.id },
          orderBy: { readingDate: "desc" },
          select: { id: true, reading: true, readingDate: true },
        });
        if (newest?.id === row.id) {
          await tx.remMeter.update({
            where: { id: meter.id },
            data: { lastReading: row.reading, lastReadingAt: row.readingDate },
          });
        }
        return row;
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new ConflictException({
          message: "A reading for this meter and date already exists",
          errors: { readingDate: ["a reading for this meter and date already exists"] },
        });
      }
      throw error;
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_METER_READING_CREATED",
      resourceType: "RemMeterReading",
      resourceId: created.id,
      after: {
        meterId: meter.id,
        reading: created.reading.toFixed(3),
        consumption: created.consumption.toFixed(3),
        amount: moneyString(created.amount.toString()),
      },
    });
    return this.findOne(companyId, created.id);
  }

  /** Corrects the newest reading of a meter and recomputes its consumption and amount. */
  async correct(companyId: string, actorId: string, id: string, dto: CorrectReadingDto) {
    const existing = await this.prisma.remMeterReading.findFirst({ where: { id, companyId } });
    if (!existing) throw new NotFoundException("Meter reading not found");
    if (existing.billed) {
      throw new ConflictException({
        message: "A billed reading cannot be corrected; waive the charge and record a new reading",
        errors: { _form: ["a billed reading cannot be corrected"] },
      });
    }

    const newer = await this.prisma.remMeterReading.findFirst({
      where: { companyId, meterId: existing.meterId, readingDate: { gt: existing.readingDate } },
      select: { id: true, readingDate: true },
    });
    if (newer) {
      throw new ConflictException({
        message: `A later reading exists (${newer.readingDate.toISOString()}); correct the newest reading first`,
        errors: {
          readingDate: [`a later reading exists (${newer.readingDate.toISOString()}); correct the newest reading first`],
        },
      });
    }

    const readingDate = dto.readingDate
      ? readingDay(dto.readingDate, "readingDate")
      : existing.readingDate;
    if (!readingDate) bad("readingDate", "readingDate must be an ISO date");
    await this.assertNoReadingOnDay(companyId, existing.meterId, readingDate, existing.id);
    const reading = dto.reading === undefined ? new Decimal(existing.reading.toString()) : dec(dto.reading, "reading");
    const unitPrice =
      dto.unitPrice === undefined
        ? new Decimal(existing.unitPrice.toString())
        : dec(dto.unitPrice, "unitPrice");
    assertMoneyScale(unitPrice, "unitPrice");

    const previous = existing.previousReading?.toString() ?? null;
    const computed = computeReading({
      reading,
      previousReading: previous === null ? null : new Decimal(previous),
      unitPrice,
    });

    const updated = await this.prisma.remMeterReading.update({
      where: { id },
      data: {
        readingDate,
        reading,
        unitPrice,
        consumption: computed.consumption,
        amount: computed.amount,
      },
    });
    await this.prisma.remMeter.update({
      where: { id: existing.meterId },
      data: { lastReading: updated.reading, lastReadingAt: updated.readingDate },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_METER_READING_CORRECTED",
      resourceType: "RemMeterReading",
      resourceId: id,
      before: {
        reading: existing.reading.toFixed(3),
        consumption: existing.consumption.toFixed(3),
        amount: moneyString(existing.amount.toString()),
      },
      after: {
        reading: updated.reading.toFixed(3),
        consumption: updated.consumption.toFixed(3),
        amount: moneyString(updated.amount.toString()),
      },
    });
    return this.findOne(companyId, id);
  }

  /** Turns the reading into the unit's service charge and links the two rows. */
  async bill(companyId: string, actorId: string, id: string) {
    const reading = await this.prisma.remMeterReading.findFirst({
      where: { id, companyId },
      include: { meter: { select: { id: true, meterType: true, serialNumber: true, unitId: true, currency: true } } },
    });
    if (!reading) throw new NotFoundException("Meter reading not found");
    if (reading.billed) {
      throw new ConflictException({
        message: "This reading is already billed",
        errors: { _form: ["this reading is already billed"] },
      });
    }
    if (!reading.amount.greaterThan(0)) {
      bad("reading", "a zero-consumption reading has nothing to bill");
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const charge = await createWithSeriesCode(
        tx.remServiceCharge,
        companyId,
        "SVC",
        undefined,
        (code) =>
          tx.remServiceCharge.create({
            data: {
              companyId,
              code,
              unitId: reading.meter.unitId,
              nameEn: `Meter consumption — ${reading.meter.meterType}`,
              nameAr: null,
              amount: reading.amount,
              currency: reading.currency,
              frequency: "one_off",
              dueDate: reading.readingDate,
              periodStart: reading.readingDate,
              periodEnd: reading.readingDate,
              status: "invoiced",
              notes: `Meter ${reading.meter.serialNumber} · reading ${reading.reading.toFixed(3)}`,
            },
          }),
        "Service charge",
      );
      await tx.remMeterReading.update({
        where: { id },
        data: { billed: true, chargeId: charge.id },
      });
      return charge;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_METER_READING_BILLED",
      resourceType: "RemMeterReading",
      resourceId: id,
      after: { chargeId: created.id, amount: moneyString(created.amount.toString()) },
    });
    return this.findOne(companyId, id);
  }

  /** One reading per meter per day, checked before the unique constraint has to fire. */
  private async assertNoReadingOnDay(
    companyId: string,
    meterId: string,
    readingDate: Date,
    excludeId: string | null,
  ): Promise<void> {
    const dayStart = new Date(readingDate);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

    const clash = await this.prisma.remMeterReading.findFirst({
      where: {
        companyId,
        meterId,
        readingDate: { gte: dayStart, lt: dayEnd },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true, readingDate: true },
    });
    if (!clash) return;
    throw new ConflictException({
      message: `A reading for this meter on ${dayStart.toISOString().slice(0, 10)} already exists`,
      errors: {
        readingDate: [`a reading for this meter on ${dayStart.toISOString().slice(0, 10)} already exists`],
      },
    });
  }

  /**
   * The reading this one is measured from: the latest reading before this date, otherwise the
   * meter's stored `lastReading` (a meter that was read before the system had rows for it).
   */
  private async previousReadingFor(
    companyId: string,
    meterId: string,
    readingDate: Date,
    meterLastReading: string | null,
  ): Promise<string | null> {
    const previous = await this.prisma.remMeterReading.findFirst({
      where: { companyId, meterId, readingDate: { lt: readingDate } },
      orderBy: { readingDate: "desc" },
      select: { reading: true },
    });
    if (previous) return previous.reading.toString();
    return meterLastReading;
  }

  private present(reading: any) {
    return {
      ...reading,
      reading: reading.reading.toFixed(3),
      previousReading: reading.previousReading?.toFixed(3) ?? null,
      consumption: reading.consumption.toFixed(3),
      unitPrice: reading.unitPrice.toFixed(4),
      amount: moneyString(reading.amount.toString()),
    };
  }
}
