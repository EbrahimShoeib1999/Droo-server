import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { orderByOf, parseSort } from "../../common/dto/list-query.dto.js";
import {
  badField,
  conflictField,
  conflictForm,
  searchOr,
  toDate,
  toDecimal,
  uniqueConflict,
} from "./api-helpers.js";
import {
  OCCUPIED_STATUSES,
  UNIT_STATUSES,
  allowedTransitions,
  canTransition,
  normalizeUnitStatus,
  storedStatus,
  unitStatusOf,
} from "./unit-status.js";
import type { UnitStatus } from "./unit-status.js";
import { UNIT_SORT_FIELDS } from "./units.dto.js";
import type { AvailabilityQueryDto, UnitListQueryDto } from "./units.dto.js";

/** The filter half of the list DTO; the summary query reuses it without paging. */
type UnitFilter = Omit<UnitListQueryDto, "skip" | "take">;

const LEASE_ACTIVE = "active";
const RESERVATION_ACTIVE = "active";
const SALE_LIVE: readonly string[] = ["draft", "active"];

const UNIT_INCLUDE = {
  building: { select: { id: true, code: true, nameEn: true, nameAr: true } },
  floor: { select: { id: true, name: true, nameAr: true, level: true } },
  project: { select: { id: true, code: true, nameEn: true } },
  property: { select: { id: true, code: true, nameEn: true } },
} satisfies Prisma.RemUnitInclude;

@Injectable()
export class UnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ list

  private listWhere(companyId: string, query: UnitFilter): Prisma.RemUnitWhereInput {
    const where: Prisma.RemUnitWhereInput = {
      companyId,
      archived: query.includeArchived === true,
    };
    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.projectId) where.projectId = query.projectId;
    if (query.phaseId) where.phaseId = query.phaseId;
    if (query.buildingId) where.buildingId = query.buildingId;
    if (query.floorId) where.floorId = query.floorId;
    if (query.unitType) where.unitType = query.unitType;
    if (query.operationalStatus) where.operationalStatus = query.operationalStatus;
    if (query.occupancyStatus) {
      // Legacy rows still carry "vacant"/"occupied"; match both spellings.
      const wanted = normalizeUnitStatus(query.occupancyStatus);
      const spellings = [wanted, query.occupancyStatus.trim().toLowerCase()];
      if (wanted === "available") spellings.push("vacant");
      if (wanted === "rented") spellings.push("occupied");
      where.occupancyStatus = { in: Array.from(new Set(spellings)) };
    }
    if (query.furnished !== undefined) where.furnished = query.furnished;
    if (query.bedrooms !== undefined) where.bedrooms = query.bedrooms;
    if (query.minRent !== undefined || query.maxRent !== undefined) {
      where.askingRent = {
        ...(query.minRent !== undefined ? { gte: toDecimal(query.minRent, "minRent") } : {}),
        ...(query.maxRent !== undefined ? { lte: toDecimal(query.maxRent, "maxRent") } : {}),
      };
    }
    if (query.minArea !== undefined || query.maxArea !== undefined) {
      where.area = {
        ...(query.minArea !== undefined ? { gte: query.minArea } : {}),
        ...(query.maxArea !== undefined ? { lte: query.maxArea } : {}),
      };
    }
    const search = searchOr(query.q, ["code", "name", "nameAr", "layoutNote"]);
    if (search) where.OR = search;
    return where;
  }

  async listUnits(companyId: string, query: UnitListQueryDto) {
    const sort = parseSort(query.sort, UNIT_SORT_FIELDS, "createdAt:desc");
    const where = this.listWhere(companyId, query);

    const [total, rows, byStatus] = await Promise.all([
      this.prisma.remUnit.count({ where }),
      this.prisma.remUnit.findMany({
        where,
        include: UNIT_INCLUDE,
        orderBy: orderByOf(sort),
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.remUnit.groupBy({
        by: ["occupancyStatus"],
        where: this.listWhere(companyId, { ...query, occupancyStatus: undefined }),
        _count: { _all: true },
      }),
    ]);

    return {
      items: rows.map((unit) => this.presentUnit(unit)),
      total,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      summary: this.summariseStatuses(byStatus),
    };
  }

  private summariseStatuses(
    groups: Array<{ occupancyStatus: string | null; _count: { _all: number } }>,
  ) {
    const byStatus: Record<string, number> = {};
    for (const status of UNIT_STATUSES) byStatus[status] = 0;
    let total = 0;
    for (const group of groups) {
      const status = unitStatusOf(group.occupancyStatus);
      byStatus[status] = (byStatus[status] ?? 0) + group._count._all;
      total += group._count._all;
    }
    const occupied = OCCUPIED_STATUSES.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
    return {
      totalUnits: total,
      byStatus,
      occupied,
      occupancyRate: total === 0 ? 0 : Math.round((occupied / total) * 1000) / 10,
    };
  }

  private presentUnit(unit: any) {
    return {
      id: unit.id,
      code: unit.code,
      name: unit.name,
      nameAr: unit.nameAr,
      unitType: unit.unitType,
      usageClassification: unit.usageClassification,
      area: unit.area,
      areaUnit: unit.areaUnit,
      bedrooms: unit.bedrooms,
      bathrooms: unit.bathrooms,
      roomsCount: unit.roomsCount,
      parkingSpaces: unit.parkingSpaces,
      furnished: unit.furnished,
      amenities: unit.amenities,
      images: unit.images,
      occupancyStatus: normalizeUnitStatus(unit.occupancyStatus),
      operationalStatus: unit.operationalStatus,
      maintenanceHold: unit.maintenanceHold,
      askingRent: unit.askingRent,
      suggestedSalePrice: unit.suggestedSalePrice,
      currency: unit.currency,
      availabilityDate: unit.availabilityDate,
      availabilityNote: unit.availabilityNote,
      propertyId: unit.propertyId,
      projectId: unit.projectId,
      phaseId: unit.phaseId,
      buildingId: unit.buildingId,
      floorId: unit.floorId,
      buildingName: unit.building?.nameEn ?? null,
      floorName: unit.floor?.name ?? null,
      projectName: unit.project?.nameEn ?? null,
      propertyName: unit.property?.nameEn ?? null,
      archived: unit.archived,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
    };
  }

  // ----------------------------------------------------------------- detail

  async getUnit(companyId: string, id: string) {
    const unit = await this.prisma.remUnit.findFirst({
      where: { id, companyId },
      include: UNIT_INCLUDE,
    });
    if (!unit) throw new NotFoundException("Unit not found");

    const now = new Date();
    const [lease, reservation, saleContract] = await Promise.all([
      this.prisma.remLease.findFirst({
        where: { companyId, unitId: id, status: LEASE_ACTIVE },
        orderBy: { startDate: "desc" },
        select: {
          id: true,
          code: true,
          tenantName: true,
          startDate: true,
          endDate: true,
          annualRent: true,
          currency: true,
        },
      }),
      this.prisma.remReservation.findFirst({
        where: { companyId, unitId: id, status: RESERVATION_ACTIVE, expiresAt: { gt: now } },
        select: { id: true, code: true, customerName: true, expiresAt: true, depositAmount: true },
      }),
      this.prisma.remSaleContract.findFirst({
        where: { companyId, unitId: id, status: { in: SALE_LIVE as string[] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, code: true, buyerName: true, status: true, totalAmount: true, currency: true },
      }),
    ]);

    return {
      ...this.presentUnit(unit),
      allowedTransitions: allowedTransitions(unit.occupancyStatus),
      activeLease: lease,
      activeReservation: reservation,
      liveSaleContract: saleContract,
    };
  }

  // ------------------------------------------------------------- hierarchy

  /**
   * A unit's parent columns are derived, never trusted from the body: the
   * building is the single source of the tree, so property/project/phase come
   * from it. A unit created straight under a property keeps propertyId and no
   * building; a unit under a project keeps projectId/phaseId.
   */
  private async resolveParents(
    companyId: string,
    dto: {
      buildingId?: string;
      floorId?: string;
      propertyId?: string;
      projectId?: string;
      phaseId?: string;
    },
  ) {
    let buildingId = dto.buildingId ?? null;
    let floorId = dto.floorId ?? null;
    let propertyId = dto.propertyId ?? null;
    let projectId = dto.projectId ?? null;
    let phaseId = dto.phaseId ?? null;

    if (floorId) {
      const floor = await this.prisma.remFloor.findFirst({
        where: { id: floorId, companyId },
        select: { id: true, buildingId: true },
      });
      if (!floor) badField("floorId", "floor does not exist in your company");
      if (buildingId && floor.buildingId !== buildingId) {
        badField("floorId", "floor does not belong to the given building");
      }
      buildingId = floor.buildingId;
    }

    if (buildingId) {
      const building = await this.prisma.remBuilding.findFirst({
        where: { id: buildingId, companyId },
        select: { id: true, propertyId: true, projectId: true, phaseId: true },
      });
      if (!building) badField("buildingId", "building does not exist in your company");
      propertyId = building.propertyId;
      projectId = building.projectId;
      phaseId = building.phaseId;
    } else if (projectId) {
      const project = await this.prisma.remProject.findFirst({
        where: { id: projectId, companyId },
        select: { id: true },
      });
      if (!project) badField("projectId", "project does not exist in your company");
    } else if (propertyId) {
      const property = await this.prisma.remProperty.findFirst({
        where: { id: propertyId, companyId },
        select: { id: true },
      });
      if (!property) badField("propertyId", "property does not exist in your company");
    } else {
      badField("buildingId", "a unit needs a building, a project, or a property");
    }

    if (phaseId) {
      const phase = await this.prisma.remPhase.findFirst({
        where: { id: phaseId, companyId },
        select: { id: true, projectId: true },
      });
      if (!phase) badField("phaseId", "phase does not exist in your company");
      if (projectId && phase.projectId !== projectId) {
        badField("phaseId", "phase does not belong to the given project");
      }
      projectId = phase.projectId;
    }

    return { buildingId, floorId, propertyId, projectId, phaseId };
  }

  private async nextUnitCode(
    tx: Prisma.TransactionClient,
    companyId: string,
    buildingId: string | null,
  ): Promise<string> {
    const existing = await tx.remUnit.count({
      where: { companyId, ...(buildingId ? { buildingId } : {}) },
    });
    for (let offset = 1; offset <= 200; offset += 1) {
      const candidate = `U-${String(existing + offset).padStart(4, "0")}`;
      const clash = await tx.remUnit.findFirst({
        where: { companyId, code: candidate, ...(buildingId ? { buildingId } : {}) },
        select: { id: true },
      });
      if (!clash) return candidate;
    }
    conflictForm("could not allocate a unit code; send an explicit code");
  }

  /**
   * The schema's unique key is [companyId, propertyId, code] and propertyId is
   * null for every unit on the development path, so Postgres enforces nothing
   * there. This check runs inside the write transaction until the partial index
   * requested from the schema owner lands.
   */
  private async codeTaken(
    tx: Prisma.TransactionClient,
    companyId: string,
    buildingId: string | null,
    code: string,
    skipId?: string,
  ): Promise<boolean> {
    const clash = await tx.remUnit.findFirst({
      where: {
        companyId,
        code,
        archived: false,
        ...(buildingId ? { buildingId } : {}),
        ...(skipId ? { NOT: { id: skipId } } : {}),
      },
      select: { id: true },
    });
    return Boolean(clash);
  }

  private unitData(dto: Record<string, any>) {
    return {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
      ...(dto.unitType !== undefined && { unitType: dto.unitType }),
      ...(dto.usageClassification !== undefined && { usageClassification: dto.usageClassification }),
      ...(dto.area !== undefined && { area: dto.area }),
      ...(dto.areaUnit !== undefined && { areaUnit: dto.areaUnit }),
      ...(dto.bedrooms !== undefined && { bedrooms: dto.bedrooms }),
      ...(dto.bathrooms !== undefined && { bathrooms: dto.bathrooms }),
      ...(dto.roomsCount !== undefined && { roomsCount: dto.roomsCount }),
      ...(dto.parkingSpaces !== undefined && { parkingSpaces: dto.parkingSpaces }),
      ...(dto.layoutNote !== undefined && { layoutNote: dto.layoutNote }),
      ...(dto.finishingCondition !== undefined && { finishingCondition: dto.finishingCondition }),
      ...(dto.furnished !== undefined && { furnished: dto.furnished }),
      ...(dto.amenities !== undefined && { amenities: dto.amenities }),
      ...(dto.images !== undefined && { images: dto.images }),
      ...(dto.operationalStatus !== undefined && { operationalStatus: dto.operationalStatus }),
      ...(dto.askingRent !== undefined && { askingRent: toDecimal(dto.askingRent, "askingRent") }),
      ...(dto.suggestedSalePrice !== undefined && {
        suggestedSalePrice: toDecimal(dto.suggestedSalePrice, "suggestedSalePrice"),
      }),
      ...(dto.currency !== undefined && { currency: dto.currency.toUpperCase() }),
      ...(dto.availabilityDate !== undefined && {
        availabilityDate: toDate(dto.availabilityDate, "availabilityDate"),
      }),
      ...(dto.availabilityNote !== undefined && { availabilityNote: dto.availabilityNote }),
    };
  }

  // ----------------------------------------------------------------- create

  async createUnit(companyId: string, actorId: string, dto: Record<string, any>) {
    const parents = await this.resolveParents(companyId, dto);

    const created = await this.prisma
      .$transaction(async (tx) => {
        const code = dto.code?.trim() || (await this.nextUnitCode(tx, companyId, parents.buildingId));
        if (await this.codeTaken(tx, companyId, parents.buildingId, code)) {
          conflictField("code", "a unit with this code already exists in this building");
        }
        return tx.remUnit.create({
          data: { companyId, ...parents, code, name: String(dto.name), ...this.unitData(dto) },
        });
      })
      .catch((error) => uniqueConflict(error, "code", "a unit with this code already exists in this building"));

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_CREATED",
      resourceType: "RemUnit",
      resourceId: created.id,
      after: { code: created.code, buildingId: created.buildingId, propertyId: created.propertyId },
    });
    return this.getUnit(companyId, created.id);
  }

  // ------------------------------------------------------------------- bulk

  /**
   * One transaction: either the whole batch lands or none of it. A bad row is
   * reported against its own index (`units[3].code`) so the form can point at
   * the row that failed.
   */
  async bulkCreateUnits(companyId: string, actorId: string, body: Record<string, any>) {
    const rows: Array<Record<string, any>> = body.units ?? [];
    if (rows.length === 0) badField("units", "send at least one unit");

    const shared = {
      buildingId: body.buildingId,
      propertyId: body.propertyId,
      projectId: body.projectId,
      phaseId: body.phaseId,
    };

    const seen = new Set<string>();
    rows.forEach((row, index) => {
      if (!row.name || !String(row.name).trim()) {
        badField(`units[${index}].name`, "name is required");
      }
      const code = row.code?.trim();
      if (code) {
        if (seen.has(code)) badField(`units[${index}].code`, "duplicate code inside this batch");
        seen.add(code);
      }
      const hasParent = Boolean(
        row.buildingId ?? shared.buildingId ?? row.projectId ?? shared.projectId ?? row.propertyId ?? shared.propertyId,
      );
      if (!hasParent) {
        badField(`units[${index}].buildingId`, "a unit needs a building, a project, or a property");
      }
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const out: any[] = [];
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const parents = await this.resolveParents(companyId, {
          buildingId: row.buildingId ?? shared.buildingId,
          floorId: row.floorId,
          propertyId: row.propertyId ?? shared.propertyId,
          projectId: row.projectId ?? shared.projectId,
          phaseId: row.phaseId ?? shared.phaseId,
        });
        const code = row.code?.trim() || (await this.nextUnitCode(tx, companyId, parents.buildingId));
        if (await this.codeTaken(tx, companyId, parents.buildingId, code)) {
          badField(`units[${index}].code`, "a unit with this code already exists in this building");
        }
        out.push(
          await tx.remUnit.create({
            data: { companyId, ...parents, code, name: String(row.name), ...this.unitData(row) },
          }),
        );
      }
      return out;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNITS_BULK_CREATED",
      resourceType: "RemUnit",
      resourceId: created[0]?.id ?? "batch",
      after: { count: created.length, buildingId: created[0]?.buildingId ?? null },
    });

    return { created: created.length, items: created.map((unit) => this.presentUnit(unit)) };
  }

  // ----------------------------------------------------------------- update

  async updateUnit(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const unit = await this.prisma.remUnit.findFirst({ where: { id, companyId } });
    if (!unit) throw new NotFoundException("Unit not found");

    if (dto.occupancyStatus !== undefined) {
      conflictField(
        "occupancyStatus",
        "unit status changes go through POST /real-estate/units/:id/status, not a field update",
      );
    }
    if (dto.maintenanceHold !== undefined) {
      conflictField(
        "maintenanceHold",
        "the maintenance hold goes through POST /real-estate/units/:id/hold and /release-hold",
      );
    }

    const touchesTree =
      dto.buildingId !== undefined ||
      dto.floorId !== undefined ||
      dto.propertyId !== undefined ||
      dto.projectId !== undefined ||
      dto.phaseId !== undefined;

    const parents = touchesTree
      ? await this.resolveParents(companyId, {
          buildingId: dto.buildingId ?? unit.buildingId ?? undefined,
          floorId: dto.floorId ?? unit.floorId ?? undefined,
          propertyId: dto.propertyId ?? unit.propertyId ?? undefined,
          projectId: dto.projectId ?? unit.projectId ?? undefined,
          phaseId: dto.phaseId ?? unit.phaseId ?? undefined,
        })
      : {};

    const buildingId = (parents as any).buildingId ?? unit.buildingId;
    const code = dto.code !== undefined ? dto.code.trim() : unit.code;

    await this.prisma
      .$transaction(async (tx) => {
        if (code !== unit.code && (await this.codeTaken(tx, companyId, buildingId, code, id))) {
          conflictField("code", "a unit with this code already exists in this building");
        }
        await tx.remUnit.update({
          where: { id },
          data: { ...parents, ...(dto.code !== undefined && { code }), ...this.unitData(dto) },
        });
      })
      .catch((error) => uniqueConflict(error, "code", "a unit with this code already exists in this building"));

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_UPDATED",
      resourceType: "RemUnit",
      resourceId: id,
    });
    return this.getUnit(companyId, id);
  }

  // ---------------------------------------------------------------- archive

  async archiveUnit(companyId: string, actorId: string, id: string) {
    const unit = await this.prisma.remUnit.findFirst({ where: { id, companyId } });
    if (!unit) throw new NotFoundException("Unit not found");

    const [lease, reservation, contract] = await Promise.all([
      this.prisma.remLease.count({ where: { companyId, unitId: id, status: LEASE_ACTIVE } }),
      this.prisma.remReservation.count({ where: { companyId, unitId: id, status: RESERVATION_ACTIVE } }),
      this.prisma.remSaleContract.count({
        where: { companyId, unitId: id, status: { in: SALE_LIVE as string[] } },
      }),
    ]);
    if (lease || reservation || contract) {
      conflictForm("the unit has an active lease, reservation, or sale contract");
    }

    await this.prisma.remUnit.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_ARCHIVED",
      resourceType: "RemUnit",
      resourceId: id,
      before: { code: unit.code },
    });
    return { id, archived: true };
  }

  // --------------------------------------------------------------- workflow

  /**
   * The only way a unit's state moves. The write is a compare-and-set on the
   * state we just read, so when two callers race Postgres serialises them on
   * the row and the loser's `updateMany` matches nothing - a 409, never a
   * silent overwrite.
   */
  async changeStatus(
    companyId: string,
    actorId: string,
    id: string,
    body: { status: string; reason?: string; expectedStatus?: string },
  ) {
    const target = normalizeUnitStatus(body.status);
    if (!(UNIT_STATUSES as readonly string[]).includes(target)) {
      badField("status", `status must be one of ${UNIT_STATUSES.join(", ")}`);
    }
    const to = target as UnitStatus;

    const unit = await this.prisma.remUnit.findFirst({ where: { id, companyId } });
    if (!unit) throw new NotFoundException("Unit not found");

    const from = unitStatusOf(unit.occupancyStatus);
    if (body.expectedStatus && unitStatusOf(body.expectedStatus) !== from) {
      conflictForm(`unit is ${from}, not ${unitStatusOf(body.expectedStatus)}; reload before changing it`);
    }
    if (from === to) conflictForm(`unit is already ${to}`);
    if (!canTransition(from, to)) {
      conflictForm(
        `cannot move a unit from ${from} to ${to}; allowed from ${from}: ${
          allowedTransitions(from).join(", ") || "none"
        }`,
      );
    }

    // sold/rented are consequences of a contract, never a free status change.
    if (to === "sold" && !(await this.liveSaleContract(companyId, id))) {
      conflictForm(
        "a unit becomes sold through its sale contract, not a status change; create and activate the contract instead",
      );
    }
    if (to === "rented" && !(await this.activeLease(companyId, id))) {
      conflictForm(
        "a unit becomes rented through its lease, not a status change; create and activate the lease instead",
      );
    }
    if (to === "available") {
      const [lease, contract, reservation] = await Promise.all([
        this.activeLease(companyId, id),
        this.liveSaleContract(companyId, id),
        this.activeReservation(companyId, id),
      ]);
      if (lease) conflictForm(`unit has an active lease (${lease.code}); terminate the lease first`);
      if (contract) conflictForm(`unit has a live sale contract (${contract.code}); cancel the contract first`);
      if (reservation) {
        conflictForm(`unit has an active reservation (${reservation.code}); cancel the reservation first`);
      }
    }

    const result = await this.prisma.remUnit.updateMany({
      where: { id, companyId, occupancyStatus: storedStatus(unit) },
      data: {
        occupancyStatus: to,
        maintenanceHold: to === "maintenance" ? true : from === "maintenance" ? false : unit.maintenanceHold,
        ...(body.reason ? { availabilityNote: body.reason } : {}),
      },
    });
    if (result.count === 0) {
      conflictForm("the unit changed while this request was in flight; reload and try again");
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_STATUS_CHANGED",
      resourceType: "RemUnit",
      resourceId: id,
      before: { occupancyStatus: from },
      after: { occupancyStatus: to, reason: body.reason ?? null },
    });

    return this.getUnit(companyId, id);
  }

  private activeLease(companyId: string, unitId: string) {
    return this.prisma.remLease.findFirst({
      where: { companyId, unitId, status: LEASE_ACTIVE },
      select: { id: true, code: true, endDate: true },
    });
  }

  private liveSaleContract(companyId: string, unitId: string) {
    return this.prisma.remSaleContract.findFirst({
      where: { companyId, unitId, status: { in: SALE_LIVE as string[] } },
      select: { id: true, code: true, status: true },
    });
  }

  private activeReservation(companyId: string, unitId: string) {
    return this.prisma.remReservation.findFirst({
      where: { companyId, unitId, status: RESERVATION_ACTIVE, expiresAt: { gt: new Date() } },
      select: { id: true, code: true, expiresAt: true },
    });
  }

  async holdUnit(companyId: string, actorId: string, id: string, body: { note?: string }) {
    const unit = await this.prisma.remUnit.findFirst({ where: { id, companyId } });
    if (!unit) throw new NotFoundException("Unit not found");

    const from = unitStatusOf(unit.occupancyStatus);
    if (unit.maintenanceHold || from === "maintenance") {
      conflictForm("unit is already on a maintenance hold");
    }
    if (!canTransition(from, "maintenance")) {
      conflictForm(
        `cannot put a ${from} unit on hold; allowed from ${from}: ${
          allowedTransitions(from).join(", ") || "none"
        }`,
      );
    }

    const result = await this.prisma.remUnit.updateMany({
      where: { id, companyId, occupancyStatus: storedStatus(unit) },
      data: {
        occupancyStatus: "maintenance",
        maintenanceHold: true,
        ...(body.note ? { availabilityNote: body.note } : {}),
      },
    });
    if (result.count === 0) {
      conflictForm("the unit changed while this request was in flight; reload and try again");
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_HELD",
      resourceType: "RemUnit",
      resourceId: id,
      before: { occupancyStatus: from },
      after: { occupancyStatus: "maintenance", note: body.note ?? null },
    });
    return this.getUnit(companyId, id);
  }

  /**
   * Releasing the hold restores the state the unit's contracts say it is in:
   * a live lease makes it rented, a live sale contract makes it sold, a live
   * reservation makes it reserved, otherwise it is available.
   */
  async releaseHold(companyId: string, actorId: string, id: string, body: { note?: string }) {
    const unit = await this.prisma.remUnit.findFirst({ where: { id, companyId } });
    if (!unit) throw new NotFoundException("Unit not found");
    if (!unit.maintenanceHold && unitStatusOf(unit.occupancyStatus) !== "maintenance") {
      conflictForm("unit is not on a maintenance hold");
    }

    const now = new Date();
    const [lease, reservation, contract] = await Promise.all([
      this.prisma.remLease.findFirst({
        where: { companyId, unitId: id, status: LEASE_ACTIVE },
        select: { id: true },
      }),
      this.prisma.remReservation.findFirst({
        where: { companyId, unitId: id, status: RESERVATION_ACTIVE, expiresAt: { gt: now } },
        select: { id: true },
      }),
      this.prisma.remSaleContract.findFirst({
        where: { companyId, unitId: id, status: { in: SALE_LIVE as string[] } },
        select: { id: true },
      }),
    ]);

    const next: UnitStatus = lease ? "rented" : contract ? "sold" : reservation ? "reserved" : "available";

    const result = await this.prisma.remUnit.updateMany({
      where: { id, companyId, occupancyStatus: storedStatus(unit) },
      data: {
        occupancyStatus: next,
        maintenanceHold: false,
        ...(body.note ? { availabilityNote: body.note } : {}),
      },
    });
    if (result.count === 0) {
      conflictForm("the unit changed while this request was in flight; reload and try again");
    }

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_UNIT_HOLD_RELEASED",
      resourceType: "RemUnit",
      resourceId: id,
      after: { occupancyStatus: next, note: body.note ?? null },
    });
    return this.getUnit(companyId, id);
  }

  // ----------------------------------------------------------- availability

  /**
   * The availability grid, aggregated on the server: one query per level, then
   * a single pass to group buildings > floors > units. The screen never pages
   * this, so the whole scope comes back in one response with its counters.
   */
  async availability(companyId: string, query: AvailabilityQueryDto) {
    if (!query.projectId && !query.propertyId && !query.buildingId) {
      badField("projectId", "scope the grid with projectId, propertyId, or buildingId");
    }
    const from = query.from ? toDate(query.from, "from")! : new Date(new Date().setHours(0, 0, 0, 0));
    const to = query.to ? toDate(query.to, "to")! : new Date(from.getTime() + 90 * 86400000);
    if (to.getTime() < from.getTime()) badField("to", "to must be on or after from");

    const [buildings, project] = await Promise.all([
      this.prisma.remBuilding.findMany({
        where: {
          companyId,
          archived: false,
          ...(query.projectId ? { projectId: query.projectId } : {}),
          ...(query.propertyId ? { propertyId: query.propertyId } : {}),
          ...(query.buildingId ? { id: query.buildingId } : {}),
        },
        orderBy: { nameEn: "asc" },
        select: {
          id: true,
          code: true,
          nameEn: true,
          nameAr: true,
          projectId: true,
          phaseId: true,
          propertyId: true,
          floorRows: {
            where: { archived: false },
            orderBy: { level: "asc" },
            select: { id: true, name: true, nameAr: true, level: true },
          },
        },
      }),
      query.projectId
        ? this.prisma.remProject.findFirst({
            where: { id: query.projectId, companyId },
            select: { id: true, code: true, nameEn: true, nameAr: true, status: true, progressPercent: true },
          })
        : Promise.resolve(null),
    ]);
    if (query.projectId && !project) badField("projectId", "project does not exist in your company");

    const buildingIds = buildings.map((b) => b.id);
    const units = buildingIds.length
      ? await this.prisma.remUnit.findMany({
          where: { companyId, archived: false, buildingId: { in: buildingIds } },
          orderBy: [{ code: "asc" }],
          select: {
            id: true,
            code: true,
            name: true,
            unitType: true,
            area: true,
            bedrooms: true,
            occupancyStatus: true,
            operationalStatus: true,
            maintenanceHold: true,
            askingRent: true,
            suggestedSalePrice: true,
            currency: true,
            availabilityDate: true,
            buildingId: true,
            floorId: true,
          },
        })
      : [];
    const unitIds = units.map((u) => u.id);

    const [leases, reservations, contracts] = unitIds.length
      ? await Promise.all([
          this.prisma.remLease.findMany({
            where: {
              companyId,
              unitId: { in: unitIds },
              status: LEASE_ACTIVE,
              startDate: { lte: to },
              endDate: { gte: from },
            },
            select: { unitId: true, endDate: true },
            orderBy: { endDate: "desc" },
          }),
          this.prisma.remReservation.findMany({
            where: { companyId, unitId: { in: unitIds }, status: RESERVATION_ACTIVE, expiresAt: { gte: from } },
            select: { unitId: true, expiresAt: true },
          }),
          this.prisma.remSaleContract.findMany({
            where: { companyId, unitId: { in: unitIds }, status: { in: SALE_LIVE as string[] } },
            select: { unitId: true, status: true },
          }),
        ])
      : [[], [], []];

    const leaseEnd = new Map<string, Date>();
    for (const lease of leases) {
      const current = leaseEnd.get(lease.unitId);
      if (!current || lease.endDate > current) leaseEnd.set(lease.unitId, lease.endDate);
    }
    const reservedUntil = new Map<string, Date>();
    for (const reservation of reservations) reservedUntil.set(reservation.unitId, reservation.expiresAt);
    const soldBy = new Map<string, string>();
    for (const contract of contracts) soldBy.set(contract.unitId, contract.status);

    const unitsByBuilding = new Map<string, typeof units>();
    for (const unit of units) {
      const key = unit.buildingId ?? "";
      const list = unitsByBuilding.get(key) ?? [];
      list.push(unit);
      unitsByBuilding.set(key, list);
    }

    let availableInRange = 0;
    const totals: Record<string, number> = {};
    for (const status of UNIT_STATUSES) totals[status] = 0;

    const present = (unit: (typeof units)[number]) => {
      const status = unitStatusOf(unit.occupancyStatus);
      const leaseEndDate = leaseEnd.get(unit.id) ?? null;
      const reservationExpiresAt = reservedUntil.get(unit.id) ?? null;
      const saleStatus = soldBy.get(unit.id) ?? null;
      const free =
        status === "available" && !leaseEndDate && !reservationExpiresAt && !saleStatus;
      if (free) availableInRange += 1;
      return {
        id: unit.id,
        code: unit.code,
        name: unit.name,
        unitType: unit.unitType,
        area: unit.area,
        bedrooms: unit.bedrooms,
        occupancyStatus: status,
        operationalStatus: unit.operationalStatus,
        maintenanceHold: unit.maintenanceHold,
        askingRent: unit.askingRent,
        suggestedSalePrice: unit.suggestedSalePrice,
        currency: unit.currency,
        availabilityDate: unit.availabilityDate,
        leaseEndDate,
        reservationExpiresAt,
        saleContractStatus: saleStatus,
        availableInRange: free,
      };
    };

    const buildingRows = buildings.map((building) => {
      const buildingUnits = unitsByBuilding.get(building.id) ?? [];
      const byFloor = new Map<string, ReturnType<typeof present>[]>();
      const unassigned: ReturnType<typeof present>[] = [];
      for (const unit of buildingUnits) {
        const row = present(unit);
        totals[row.occupancyStatus] = (totals[row.occupancyStatus] ?? 0) + 1;
        if (!unit.floorId) {
          unassigned.push(row);
          continue;
        }
        const list = byFloor.get(unit.floorId) ?? [];
        list.push(row);
        byFloor.set(unit.floorId, list);
      }
      const floors = building.floorRows.map((floor) => ({
        id: floor.id,
        name: floor.name,
        nameAr: floor.nameAr,
        level: floor.level,
        units: byFloor.get(floor.id) ?? [],
      }));
      const occupiedCount = buildingUnits.filter((unit) =>
        (OCCUPIED_STATUSES as readonly string[]).includes(unitStatusOf(unit.occupancyStatus)),
      ).length;
      return {
        id: building.id,
        code: building.code,
        nameEn: building.nameEn,
        nameAr: building.nameAr,
        projectId: building.projectId,
        phaseId: building.phaseId,
        propertyId: building.propertyId,
        floors,
        unassignedUnits: unassigned,
        summary: {
          totalUnits: buildingUnits.length,
          occupied: occupiedCount,
          occupancyRate:
            buildingUnits.length === 0 ? 0 : Math.round((occupiedCount / buildingUnits.length) * 1000) / 10,
        },
      };
    });

    const totalUnits = units.length;
    const occupied = OCCUPIED_STATUSES.reduce((sum, status) => sum + (totals[status] ?? 0), 0);
    return {
      scope: {
        projectId: query.projectId ?? null,
        propertyId: query.propertyId ?? null,
        buildingId: query.buildingId ?? null,
        from,
        to,
      },
      project,
      buildings: buildingRows,
      summary: {
        totalUnits,
        byStatus: totals,
        occupied,
        occupancyRate: totalUnits === 0 ? 0 : Math.round((occupied / totalUnits) * 1000) / 10,
        availableInRange,
      },
    };
  }
}
