import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { conflictError, fieldError, notFound } from "./errors.js";
import { formatCode, isUniqueViolation, withCodeRetry } from "./codes.js";
import { formatMoney, moneyOf, parseMoney } from "./money.js";
import { orderByOf, pageOf, pageResult, searchOf } from "./query.js";
import { RESERVATION_STATUSES } from "./states.js";
import type { CancelReservationBody, CreateReservationBody, ReservationListQuery } from "./dto/sales.dto.js";

const RESERVATION_SORT_FIELDS = ["createdAt", "expiresAt", "status"] as const;

/**
 * Reservations hold a unit for a deposit until `expiresAt`.
 *
 * An expired hold must release the unit by itself - nobody is going to come
 * back and cancel it. There is no queue or scheduler in this stack, so expiry
 * is enforced in two places that cannot disagree:
 *   - lazily, at the start of every reservation read and write (the path a
 *     person actually takes), and
 *   - by `ReservationExpiryJob`, once a minute, so a unit does not stay held
 *     just because nobody opened the screen.
 * Both call `expireDue`, which is idempotent: it only touches rows that are
 * still `active` and past their expiry.
 */
@Injectable()
export class SalesReservationsService {
  private readonly logger = new Logger("SalesReservations");

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private mapReservation(reservation: any) {
    if (!reservation) return reservation;
    return {
      ...reservation,
      depositAmount: moneyOf(reservation.depositAmount),
      expired:
        reservation.status === "expired" ||
        (reservation.status === "active" && reservation.expiresAt.getTime() <= Date.now()),
    };
  }

  /**
   * Expire every hold that ran out and free its unit. Returns how many holds
   * were expired, which is what the tests and the job log report.
   */
  async expireDue(companyId?: string, now: Date = new Date()): Promise<number> {
    const due = await this.prisma.remReservation.findMany({
      where: {
        ...(companyId ? { companyId } : {}),
        status: "active",
        expiresAt: { lte: now },
      },
      select: { id: true, unitId: true, companyId: true },
    });
    if (due.length === 0) return 0;

    let expired = 0;
    for (const reservation of due) {
      const done = await this.prisma.$transaction(async (tx) => {
        // Guard on status again: a conversion or a cancel may have landed
        // between the read above and this write.
        const updated = await tx.remReservation.updateMany({
          where: { id: reservation.id, status: "active" },
          data: { status: "expired" },
        });
        if (updated.count === 0) return false;

        const stillHeld = await tx.remReservation.count({
          where: { unitId: reservation.unitId, status: "active" },
        });
        if (stillHeld === 0) {
          // Only a unit that this reservation is holding goes back to vacant:
          // never a sold unit and never one under an active lease.
          await tx.remUnit.updateMany({
            where: { id: reservation.unitId, occupancyStatus: "reserved" },
            data: { occupancyStatus: "vacant" },
          });
        }
        return true;
      });
      if (done) {
        expired++;
        await this.audit.log({
          companyId: reservation.companyId,
          actorUserId: "system",
          action: "REM_RESERVATION_EXPIRED",
          resourceType: "RemReservation",
          resourceId: reservation.id,
          after: { unitId: reservation.unitId, reason: "expiresAt passed" },
        });
      }
    }
    if (expired > 0) this.logger.log(`expired ${expired} reservation(s) and released their units`);
    return expired;
  }

  async list(companyId: string, query: ReservationListQuery) {
    await this.expireDue(companyId);
    const page = pageOf(query);
    const q = searchOf(query.q);
    if (query.status && !RESERVATION_STATUSES.includes(query.status as any)) {
      throw fieldError("status", `status must be one of ${RESERVATION_STATUSES.join(", ")}`);
    }
    const where: Prisma.RemReservationWhereInput = {
      companyId,
      ...(query.unitId ? { unitId: query.unitId } : {}),
      ...(query.leadId ? { leadId: query.leadId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" as const } },
              { customerName: { contains: q, mode: "insensitive" as const } },
              { customerPhone: { contains: q } },
              { unit: { code: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.remReservation.findMany({
        where,
        orderBy: orderByOf(query.sort, RESERVATION_SORT_FIELDS),
        skip: page.skip,
        take: page.limit,
        include: {
          unit: { select: { id: true, code: true, name: true, unitType: true, occupancyStatus: true } },
          lead: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.remReservation.count({ where }),
    ]);
    return pageResult(items.map((row) => this.mapReservation(row)), total, page);
  }

  async get(companyId: string, id: string) {
    await this.expireDue(companyId);
    const reservation = await this.prisma.remReservation.findFirst({
      where: { id, companyId },
      include: {
        unit: { select: { id: true, code: true, name: true, occupancyStatus: true, suggestedSalePrice: true } },
        lead: { select: { id: true, code: true, name: true, phone: true } },
        contract: { select: { id: true, code: true, status: true } },
      },
    });
    if (!reservation) throw notFound("Reservation");
    return this.mapReservation(reservation);
  }

  /**
   * Reserve a unit against a deposit. The database holds the real lock: a
   * partial unique index allows one `active` reservation per unit, so two
   * simultaneous requests cannot both win even though both passed the
   * availability check.
   */
  async create(companyId: string, actorId: string, body: CreateReservationBody) {
    await this.expireDue(companyId);

    const unit = await this.prisma.remUnit.findFirst({
      where: { id: body.unitId, companyId },
      select: { id: true, code: true, archived: true, maintenanceHold: true, occupancyStatus: true, currency: true },
    });
    if (!unit) throw fieldError("unitId", "unit not found in your company");
    if (unit.archived) throw conflictError(`Unit ${unit.code} is archived`);

    const expiresAt = new Date(body.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) throw fieldError("expiresAt", "a valid date is required");
    if (expiresAt.getTime() <= Date.now()) {
      throw fieldError("expiresAt", "a reservation has to expire in the future");
    }

    const depositMinor = parseMoney(body.depositAmount, "depositAmount", { required: false });
    if (depositMinor < 0) throw fieldError("depositAmount", "the deposit cannot be negative");

    if (body.leadId) {
      const lead = await this.prisma.remLead.findFirst({ where: { id: body.leadId, companyId }, select: { id: true } });
      if (!lead) throw fieldError("leadId", "lead not found in your company");
    }

    await this.assertUnitFree(companyId, unit);

    const created = await withCodeRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const sequence = (await tx.remReservation.count({ where: { companyId } })) + 1;
        const reservation = await tx.remReservation.create({
          data: {
            companyId,
            code: formatCode("RSV", sequence),
            unitId: unit.id,
            leadId: body.leadId,
            customerName: body.customerName,
            customerPhone: body.customerPhone,
            depositAmount: formatMoney(depositMinor),
            currency: body.currency ?? unit.currency ?? "SAR",
            status: "active",
            expiresAt,
            createdById: actorId,
          },
        });
        await tx.remUnit.update({
          where: { id: unit.id },
          data: { occupancyStatus: "reserved" },
        });
        return reservation;
      }),
    ).catch((error: unknown) => {
      if (isUniqueViolation(error, "RemReservation_one_active_per_unit", "unitId")) {
        throw conflictError(`Unit ${unit.code} already has an active reservation`);
      }
      throw error;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_RESERVATION_CREATED",
      resourceType: "RemReservation",
      resourceId: created.id,
      after: { code: created.code, unitId: unit.id, expiresAt: expiresAt.toISOString(), deposit: formatMoney(depositMinor) },
    });
    return this.mapReservation(created);
  }

  async cancel(companyId: string, actorId: string, id: string, body: CancelReservationBody) {
    await this.expireDue(companyId);
    const reservation = await this.prisma.remReservation.findFirst({ where: { id, companyId } });
    if (!reservation) throw notFound("Reservation");
    if (reservation.status !== "active") {
      throw conflictError(`Reservation is ${reservation.status}, only an active hold can be cancelled`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.remReservation.update({
        where: { id: reservation.id },
        data: { status: "cancelled", cancelledReason: body.reason },
      });
      const otherHolds = await tx.remReservation.count({
        where: { unitId: reservation.unitId, status: "active" },
      });
      if (otherHolds === 0) {
        await tx.remUnit.updateMany({
          where: { id: reservation.unitId, occupancyStatus: "reserved" },
          data: { occupancyStatus: "vacant" },
        });
      }
      return result;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_RESERVATION_CANCELLED",
      resourceType: "RemReservation",
      resourceId: reservation.id,
      after: { reason: body.reason },
    });
    return this.mapReservation(updated);
  }

  /**
   * The unit has to be free before a new hold: no active lease, no live sale
   * contract, not sold, not occupied, not under a maintenance hold.
   */
  async assertUnitFree(
    companyId: string,
    unit: { id: string; code: string; maintenanceHold: boolean; occupancyStatus: string },
  ) {
    if (unit.maintenanceHold) {
      throw conflictError(`Unit ${unit.code} is under a maintenance hold`);
    }
    if (unit.occupancyStatus === "sold") {
      throw conflictError(`Unit ${unit.code} is sold`);
    }
    if (unit.occupancyStatus === "occupied") {
      throw conflictError(`Unit ${unit.code} is occupied by a lease`);
    }
    const [lease, contract] = await Promise.all([
      this.prisma.remLease.findFirst({
        where: { companyId, unitId: unit.id, status: { in: ["active", "renewed"] } },
        select: { code: true },
      }),
      this.prisma.remSaleContract.findFirst({
        where: { companyId, unitId: unit.id, status: { in: ["draft", "active"] } },
        select: { code: true },
      }),
    ]);
    if (lease) throw conflictError(`Unit ${unit.code} has an active lease (${lease.code})`);
    if (contract) throw conflictError(`Unit ${unit.code} is tied to sale contract ${contract.code}`);
  }
}
