import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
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
} from "../units/api-helpers.js";
import { OCCUPIED_STATUSES, normalizeUnitStatus, unitStatusOf } from "../units/unit-status.js";
import { PROJECT_SORT_FIELDS } from "./projects.dto.js";
import type {
  BuildingListQueryDto,
  ProjectListQueryDto,
} from "./projects.dto.js";

const APPROVED_EXPENSE = "approved";

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --------------------------------------------------------------- projects

  private projectWhere(companyId: string, query: ProjectListQueryDto): Prisma.RemProjectWhereInput {
    const where: Prisma.RemProjectWhereInput = {
      companyId,
      archived: query.includeArchived === true,
    };
    if (query.status) where.status = query.status;
    if (query.city) where.city = query.city;
    const search = searchOr(query.q, ["nameEn", "nameAr", "code", "description", "address"]);
    if (search) where.OR = search;
    return where;
  }

  /** Counters for a page of projects, three grouped queries — never N+1. */
  private async projectCounters(companyId: string, ids: string[]) {
    if (ids.length === 0) {
      return {
        buildings: new Map<string, number>(),
        units: new Map<string, Map<string, number>>(),
        expenses: new Map<string, Prisma.Decimal>(),
        milestones: new Map<string, { total: number; done: number }>(),
      };
    }

    const [buildings, units, expenses, milestones] = await Promise.all([
      this.prisma.remBuilding.groupBy({
        by: ["projectId"],
        where: { companyId, projectId: { in: ids }, archived: false },
        _count: { _all: true },
      }),
      this.prisma.remUnit.groupBy({
        by: ["projectId", "occupancyStatus"],
        where: { companyId, projectId: { in: ids }, archived: false },
        _count: { _all: true },
      }),
      this.prisma.remExpense.groupBy({
        by: ["projectId"],
        where: { companyId, projectId: { in: ids }, status: APPROVED_EXPENSE },
        _sum: { amount: true },
      }),
      this.prisma.remProjectMilestone.groupBy({
        by: ["projectId", "status"],
        where: { companyId, projectId: { in: ids }, archived: false },
        _count: { _all: true },
      }),
    ]);

    const buildingMap = new Map<string, number>();
    for (const row of buildings) if (row.projectId) buildingMap.set(row.projectId, row._count._all);

    const unitMap = new Map<string, Map<string, number>>();
    for (const row of units) {
      if (!row.projectId) continue;
      const byStatus = unitMap.get(row.projectId) ?? new Map<string, number>();
      const status = unitStatusOf(row.occupancyStatus);
      byStatus.set(status, (byStatus.get(status) ?? 0) + row._count._all);
      unitMap.set(row.projectId, byStatus);
    }

    const expenseMap = new Map<string, Prisma.Decimal>();
    for (const row of expenses) {
      if (row.projectId) expenseMap.set(row.projectId, row._sum.amount ?? new Prisma.Decimal(0));
    }

    const milestoneMap = new Map<string, { total: number; done: number }>();
    for (const row of milestones) {
      if (!row.projectId) continue;
      const entry = milestoneMap.get(row.projectId) ?? { total: 0, done: 0 };
      entry.total += row._count._all;
      if (row.status === "done") entry.done += row._count._all;
      milestoneMap.set(row.projectId, entry);
    }

    return { buildings: buildingMap, units: unitMap, expenses: expenseMap, milestones: milestoneMap };
  }

  private unitTotals(byStatus: Map<string, number> | undefined) {
    const statuses: Record<string, number> = {};
    let total = 0;
    let occupied = 0;
    for (const [status, count] of byStatus ?? []) {
      statuses[status] = count;
      total += count;
      if ((OCCUPIED_STATUSES as readonly string[]).includes(status)) occupied += count;
    }
    return {
      unitsCount: total,
      occupied,
      occupancyRate: total === 0 ? 0 : Math.round((occupied / total) * 1000) / 10,
      unitsByStatus: statuses,
    };
  }

  async listProjects(companyId: string, query: ProjectListQueryDto) {
    const sort = parseSort(query.sort, PROJECT_SORT_FIELDS, "createdAt:desc");
    const where = this.projectWhere(companyId, query);

    const [total, rows] = await Promise.all([
      this.prisma.remProject.count({ where }),
      this.prisma.remProject.findMany({
        where,
        orderBy: orderByOf(sort),
        skip: query.skip,
        take: query.take,
      }),
    ]);

    const counters = await this.projectCounters(companyId, rows.map((row) => row.id));

    return {
      items: rows.map((project) => {
        const totals = this.unitTotals(counters.units.get(project.id));
        const milestones = counters.milestones.get(project.id) ?? { total: 0, done: 0 };
        return {
          ...project,
          buildingsCount: counters.buildings.get(project.id) ?? 0,
          unitsCount: totals.unitsCount,
          occupancyRate: totals.occupancyRate,
          unitsByStatus: totals.unitsByStatus,
          milestonesTotal: milestones.total,
          milestonesDone: milestones.done,
          actualCostFromExpenses: counters.expenses.get(project.id) ?? new Prisma.Decimal(0),
        };
      }),
      total,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
    };
  }

  private async loadProject(companyId: string, id: string) {
    const project = await this.prisma.remProject.findFirst({ where: { id, companyId } });
    if (!project) throw new NotFoundException("Project not found");
    return project;
  }

  async getProject(companyId: string, id: string) {
    const project = await this.loadProject(companyId, id);

    const [phases, buildings, floors, unitsByStatus, expenses, milestones, contractors] = await Promise.all([
      this.prisma.remPhase.findMany({
        where: { companyId, projectId: id, archived: false },
        orderBy: [{ sequence: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.remBuilding.count({ where: { companyId, projectId: id, archived: false } }),
      this.prisma.remFloor.count({ where: { companyId, building: { projectId: id }, archived: false } }),
      this.prisma.remUnit.groupBy({
        by: ["occupancyStatus"],
        where: { companyId, projectId: id, archived: false },
        _count: { _all: true },
      }),
      this.prisma.remExpense.aggregate({
        where: { companyId, projectId: id, status: APPROVED_EXPENSE },
        _sum: { amount: true },
      }),
      this.prisma.remProjectMilestone.findMany({
        where: { companyId, projectId: id, archived: false },
        orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.remProjectContractor.findMany({
        where: { companyId, projectId: id, archived: false },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const statusMap = new Map<string, number>();
    for (const row of unitsByStatus) {
      const status = unitStatusOf(row.occupancyStatus);
      statusMap.set(status, (statusMap.get(status) ?? 0) + row._count._all);
    }
    const totals = this.unitTotals(statusMap);

    const phaseUnitCounts = await this.prisma.remUnit.groupBy({
      by: ["phaseId"],
      where: { companyId, projectId: id, archived: false },
      _count: { _all: true },
    });
    const unitsPerPhase = new Map<string, number>();
    for (const row of phaseUnitCounts) if (row.phaseId) unitsPerPhase.set(row.phaseId, row._count._all);

    const buildingsPerPhase = await this.prisma.remBuilding.groupBy({
      by: ["phaseId"],
      where: { companyId, projectId: id, archived: false },
      _count: { _all: true },
    });
    const buildingsPerPhaseMap = new Map<string, number>();
    for (const row of buildingsPerPhase) if (row.phaseId) buildingsPerPhaseMap.set(row.phaseId, row._count._all);

    const expensesActual = expenses._sum.amount ?? new Prisma.Decimal(0);
    const contractorCommitments = contractors
      .filter((contractor) => contractor.status === "active")
      .reduce((sum, contractor) => sum.add(contractor.contractValue ?? new Prisma.Decimal(0)), new Prisma.Decimal(0));

    return {
      ...project,
      phases: phases.map((phase) => ({
        ...phase,
        buildingsCount: buildingsPerPhaseMap.get(phase.id) ?? 0,
        unitsCount: unitsPerPhase.get(phase.id) ?? 0,
      })),
      milestones,
      contractors,
      counts: {
        phases: phases.length,
        buildings,
        floors,
        units: totals.unitsCount,
        occupied: totals.occupied,
        occupancyRate: totals.occupancyRate,
        unitsByStatus: totals.unitsByStatus,
      },
      progress: this.progressOf(project, phases, milestones),
      budget: this.budgetOf(project, expensesActual, contractorCommitments),
    };
  }

  /** Declared progress, the budget-weighted phase average, and the milestone completion. */
  private progressOf(project: any, phases: any[], milestones: any[]) {
    const weightOf = (phase: any) => {
      const budget = phase.budgetAmount ? Number(phase.budgetAmount) : 0;
      return budget > 0 ? budget : 1;
    };
    const phaseWeight = phases.reduce((sum, phase) => sum + weightOf(phase), 0);
    const fromPhases =
      phaseWeight === 0
        ? null
        : Math.round(
            (phases.reduce((sum, phase) => sum + weightOf(phase) * (phase.progressPercent ?? 0), 0) /
              phaseWeight) *
              10,
          ) / 10;

    const live = milestones.filter((milestone) => milestone.status !== "cancelled");
    const milestoneWeight = live.reduce((sum, milestone) => sum + (milestone.weight ?? 1), 0);
    const fromMilestones =
      milestoneWeight === 0
        ? null
        : Math.round(
            (live
              .filter((milestone) => milestone.status === "done")
              .reduce((sum, milestone) => sum + (milestone.weight ?? 1), 0) /
              milestoneWeight) *
              1000,
          ) / 10;

    return {
      declared: project.progressPercent ?? 0,
      fromPhases,
      fromMilestones,
    };
  }

  /**
   * Budget against actual cost. The actual side comes from approved expenses
   * booked on the project; when finance has not booked any yet, the figure
   * maintained on the project row is used and labelled as such.
   */
  private budgetOf(project: any, expensesActual: Prisma.Decimal, contractorCommitments: Prisma.Decimal) {
    const zero = new Prisma.Decimal(0);
    const booked = expensesActual.greaterThan(zero);
    const actualCost = booked ? expensesActual : (project.actualCost ?? zero);
    const budgetAmount = project.budgetAmount ?? null;
    const remaining = budgetAmount ? new Prisma.Decimal(budgetAmount).minus(actualCost) : null;
    const usedPercent =
      budgetAmount && Number(budgetAmount) > 0
        ? Math.round((Number(actualCost) / Number(budgetAmount)) * 1000) / 10
        : null;

    return {
      budgetAmount,
      actualCost,
      actualCostSource: booked ? "expenses" : "recorded",
      contractorCommitments,
      remaining,
      usedPercent,
      currency: project.currency,
    };
  }

  private async nextProjectCode(companyId: string): Promise<string> {
    const count = await this.prisma.remProject.count({ where: { companyId } });
    for (let offset = 1; offset <= 500; offset += 1) {
      const candidate = `PRJ-${String(count + offset).padStart(4, "0")}`;
      const clash = await this.prisma.remProject.findFirst({
        where: { companyId, code: candidate },
        select: { id: true },
      });
      if (!clash) return candidate;
    }
    conflictForm("could not allocate a project code; send an explicit code");
  }

  private projectData(dto: Record<string, any>) {
    return {
      ...(dto.nameEn !== undefined && { nameEn: dto.nameEn }),
      ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.status !== undefined && { status: dto.status }),
      ...(dto.country !== undefined && { country: dto.country }),
      ...(dto.city !== undefined && { city: dto.city }),
      ...(dto.district !== undefined && { district: dto.district }),
      ...(dto.address !== undefined && { address: dto.address }),
      ...(dto.lat !== undefined && { lat: dto.lat }),
      ...(dto.lng !== undefined && { lng: dto.lng }),
      ...(dto.startDate !== undefined && { startDate: toDate(dto.startDate, "startDate") }),
      ...(dto.expectedEndDate !== undefined && {
        expectedEndDate: toDate(dto.expectedEndDate, "expectedEndDate"),
      }),
      ...(dto.actualEndDate !== undefined && { actualEndDate: toDate(dto.actualEndDate, "actualEndDate") }),
      ...(dto.budgetAmount !== undefined && { budgetAmount: toDecimal(dto.budgetAmount, "budgetAmount") }),
      ...(dto.actualCost !== undefined && { actualCost: toDecimal(dto.actualCost, "actualCost") }),
      ...(dto.currency !== undefined && { currency: dto.currency.toUpperCase() }),
      ...(dto.progressPercent !== undefined && { progressPercent: dto.progressPercent }),
      ...(dto.projectManagerId !== undefined && { projectManagerId: dto.projectManagerId }),
      ...(dto.notes !== undefined && { notes: dto.notes }),
    };
  }

  async createProject(companyId: string, actorId: string, dto: Record<string, any>) {
    const code = dto.code?.trim() || (await this.nextProjectCode(companyId));
    const clash = await this.prisma.remProject.findFirst({
      where: { companyId, code },
      select: { id: true },
    });
    if (clash) conflictField("code", "a project with this code already exists");

    const created = await this.prisma.remProject
      .create({ data: { companyId, code, nameEn: String(dto.nameEn), ...this.projectData(dto) } })
      .catch((error) => uniqueConflict(error, "code", "a project with this code already exists"));

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROJECT_CREATED",
      resourceType: "RemProject",
      resourceId: created.id,
      after: { code: created.code, nameEn: created.nameEn },
    });
    return this.getProject(companyId, created.id);
  }

  async updateProject(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    await this.loadProject(companyId, id);
    await this.prisma.remProject.update({ where: { id }, data: this.projectData(dto) });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROJECT_UPDATED",
      resourceType: "RemProject",
      resourceId: id,
    });
    return this.getProject(companyId, id);
  }

  async archiveProject(companyId: string, actorId: string, id: string) {
    const project = await this.loadProject(companyId, id);

    const [phases, buildings, units] = await Promise.all([
      this.prisma.remPhase.count({ where: { companyId, projectId: id, archived: false } }),
      this.prisma.remBuilding.count({ where: { companyId, projectId: id, archived: false } }),
      this.prisma.remUnit.count({ where: { companyId, projectId: id, archived: false } }),
    ]);
    if (phases || buildings || units) {
      conflictForm(
        `project still has ${phases} phase(s), ${buildings} building(s) and ${units} unit(s); archive or move them first`,
      );
    }

    await this.prisma.remProject.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROJECT_ARCHIVED",
      resourceType: "RemProject",
      resourceId: id,
      before: { code: project.code },
    });
    return { id, archived: true };
  }

  // ----------------------------------------------------------------- phases

  async listPhases(companyId: string, projectId: string) {
    await this.loadProject(companyId, projectId);
    const [phases, units, buildings] = await Promise.all([
      this.prisma.remPhase.findMany({
        where: { companyId, projectId, archived: false },
        orderBy: [{ sequence: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.remUnit.groupBy({
        by: ["phaseId"],
        where: { companyId, projectId, archived: false },
        _count: { _all: true },
      }),
      this.prisma.remBuilding.groupBy({
        by: ["phaseId"],
        where: { companyId, projectId, archived: false },
        _count: { _all: true },
      }),
    ]);
    const unitsPer = new Map<string, number>();
    for (const row of units) if (row.phaseId) unitsPer.set(row.phaseId, row._count._all);
    const buildingsPer = new Map<string, number>();
    for (const row of buildings) if (row.phaseId) buildingsPer.set(row.phaseId, row._count._all);

    return phases.map((phase) => ({
      ...phase,
      unitsCount: unitsPer.get(phase.id) ?? 0,
      buildingsCount: buildingsPer.get(phase.id) ?? 0,
    }));
  }

  async createPhase(companyId: string, actorId: string, projectId: string, dto: Record<string, any>) {
    await this.loadProject(companyId, projectId);
    const last = await this.prisma.remPhase.findFirst({
      where: { companyId, projectId },
      orderBy: { sequence: "desc" },
      select: { sequence: true },
    });
    const code = dto.code?.trim() || `PH-${(last?.sequence ?? 0) + 1}`;
    const clash = await this.prisma.remPhase.findFirst({
      where: { projectId, code },
      select: { id: true },
    });
    if (clash) conflictField("code", "a phase with this code already exists in this project");

    const created = await this.prisma.remPhase
      .create({
        data: {
          companyId,
          projectId,
          code,
          nameEn: String(dto.nameEn),
          ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
          sequence: dto.sequence ?? (last?.sequence ?? 0) + 1,
          ...(dto.status !== undefined && { status: dto.status }),
          ...(dto.startDate !== undefined && { startDate: toDate(dto.startDate, "startDate") }),
          ...(dto.endDate !== undefined && { endDate: toDate(dto.endDate, "endDate") }),
          ...(dto.budgetAmount !== undefined && { budgetAmount: toDecimal(dto.budgetAmount, "budgetAmount") }),
          ...(dto.progressPercent !== undefined && { progressPercent: dto.progressPercent }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      })
      .catch((error) => uniqueConflict(error, "code", "a phase with this code already exists in this project"));

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PHASE_CREATED",
      resourceType: "RemPhase",
      resourceId: created.id,
      after: { code: created.code, projectId },
    });
    return created;
  }

  private async loadPhase(companyId: string, id: string) {
    const phase = await this.prisma.remPhase.findFirst({ where: { id, companyId } });
    if (!phase) throw new NotFoundException("Phase not found");
    return phase;
  }

  async updatePhase(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    await this.loadPhase(companyId, id);
    const updated = await this.prisma.remPhase.update({
      where: { id },
      data: {
        ...(dto.nameEn !== undefined && { nameEn: dto.nameEn }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.sequence !== undefined && { sequence: dto.sequence }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.startDate !== undefined && { startDate: toDate(dto.startDate, "startDate") }),
        ...(dto.endDate !== undefined && { endDate: toDate(dto.endDate, "endDate") }),
        ...(dto.budgetAmount !== undefined && { budgetAmount: toDecimal(dto.budgetAmount, "budgetAmount") }),
        ...(dto.progressPercent !== undefined && { progressPercent: dto.progressPercent }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PHASE_UPDATED",
      resourceType: "RemPhase",
      resourceId: id,
    });
    return updated;
  }

  async archivePhase(companyId: string, actorId: string, id: string) {
    const phase = await this.loadPhase(companyId, id);
    const [buildings, units] = await Promise.all([
      this.prisma.remBuilding.count({ where: { companyId, phaseId: id, archived: false } }),
      this.prisma.remUnit.count({ where: { companyId, phaseId: id, archived: false } }),
    ]);
    if (buildings || units) {
      conflictForm(`phase still has ${buildings} building(s) and ${units} unit(s); move them first`);
    }
    await this.prisma.remPhase.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PHASE_ARCHIVED",
      resourceType: "RemPhase",
      resourceId: id,
      before: { code: phase.code },
    });
    return { id, archived: true };
  }

  // -------------------------------------------------------------- buildings

  async listBuildings(companyId: string, query: BuildingListQueryDto) {
    const sort = parseSort(query.sort, ["nameEn", "code", "createdAt"], "createdAt:desc");
    const where: Prisma.RemBuildingWhereInput = { companyId, archived: false };
    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.projectId) where.projectId = query.projectId;
    if (query.phaseId) where.phaseId = query.phaseId;
    const search = searchOr(query.q, ["nameEn", "nameAr", "code"]);
    if (search) where.OR = search;

    const [total, rows, units, floors] = await Promise.all([
      this.prisma.remBuilding.count({ where }),
      this.prisma.remBuilding.findMany({
        where,
        orderBy: orderByOf(sort),
        skip: query.skip,
        take: query.take,
        select: {
          id: true,
          code: true,
          nameEn: true,
          nameAr: true,
          propertyId: true,
          projectId: true,
          phaseId: true,
          locationNote: true,
          sharedFacilities: true,
          notes: true,
          archived: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.remUnit.groupBy({
        by: ["buildingId", "occupancyStatus"],
        where: { companyId, archived: false },
        _count: { _all: true },
      }),
      this.prisma.remFloor.groupBy({
        by: ["buildingId"],
        where: { companyId, archived: false },
        _count: { _all: true },
      }),
    ]);

    const unitsPer = new Map<string, { total: number; occupied: number }>();
    for (const row of units) {
      if (!row.buildingId) continue;
      const entry = unitsPer.get(row.buildingId) ?? { total: 0, occupied: 0 };
      entry.total += row._count._all;
      if ((OCCUPIED_STATUSES as readonly string[]).includes(unitStatusOf(row.occupancyStatus))) {
        entry.occupied += row._count._all;
      }
      unitsPer.set(row.buildingId, entry);
    }
    const floorsPer = new Map<string, number>();
    for (const row of floors) floorsPer.set(row.buildingId, row._count._all);

    return {
      items: rows.map((building) => {
        const counts = unitsPer.get(building.id) ?? { total: 0, occupied: 0 };
        return {
          ...building,
          floorsCount: floorsPer.get(building.id) ?? 0,
          unitsCount: counts.total,
          occupancyRate:
            counts.total === 0 ? 0 : Math.round((counts.occupied / counts.total) * 1000) / 10,
        };
      }),
      total,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
    };
  }

  /**
   * A building has exactly one parent — a managed property, or a development
   * project (optionally inside a phase). The database enforces the XOR with a
   * CHECK constraint; this is the message that explains it.
   */
  private async resolveBuildingParent(
    companyId: string,
    dto: { propertyId?: string; projectId?: string; phaseId?: string },
  ) {
    const hasProperty = Boolean(dto.propertyId);
    const hasProject = Boolean(dto.projectId) || Boolean(dto.phaseId);
    if (hasProperty && hasProject) {
      conflictField("propertyId", "a building belongs either to a property or to a project, not both");
    }
    if (!hasProperty && !hasProject) {
      badField("propertyId", "a building needs a propertyId or a projectId");
    }

    if (hasProperty) {
      const property = await this.prisma.remProperty.findFirst({
        where: { id: dto.propertyId, companyId },
        select: { id: true },
      });
      if (!property) badField("propertyId", "property does not exist in your company");
      return { propertyId: dto.propertyId!, projectId: null, phaseId: null };
    }

    let projectId = dto.projectId ?? null;
    if (dto.phaseId) {
      const phase = await this.prisma.remPhase.findFirst({
        where: { id: dto.phaseId, companyId },
        select: { id: true, projectId: true },
      });
      if (!phase) badField("phaseId", "phase does not exist in your company");
      if (projectId && phase.projectId !== projectId) {
        badField("phaseId", "phase does not belong to the given project");
      }
      projectId = phase.projectId;
    }
    const project = await this.prisma.remProject.findFirst({
      where: { id: projectId!, companyId },
      select: { id: true },
    });
    if (!project) badField("projectId", "project does not exist in your company");

    return { propertyId: null, projectId, phaseId: dto.phaseId ?? null };
  }

  private async nextBuildingCode(companyId: string): Promise<string> {
    const count = await this.prisma.remBuilding.count({ where: { companyId } });
    for (let offset = 1; offset <= 500; offset += 1) {
      const candidate = `BLD-${String(count + offset).padStart(4, "0")}`;
      const clash = await this.prisma.remBuilding.findFirst({
        where: { companyId, code: candidate },
        select: { id: true },
      });
      if (!clash) return candidate;
    }
    conflictForm("could not allocate a building code; send an explicit code");
  }

  async createBuilding(companyId: string, actorId: string, dto: Record<string, any>) {
    const parent = await this.resolveBuildingParent(companyId, dto);
    const code = dto.code?.trim() || (await this.nextBuildingCode(companyId));
    const clash = await this.prisma.remBuilding.findFirst({ where: { companyId, code }, select: { id: true } });
    if (clash) conflictField("code", "a building with this code already exists");

    const created = await this.prisma.remBuilding
      .create({
        data: {
          companyId,
          ...parent,
          code,
          nameEn: String(dto.nameEn),
          ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
          ...(dto.locationNote !== undefined && { locationNote: dto.locationNote }),
          ...(dto.sharedFacilities !== undefined && { sharedFacilities: dto.sharedFacilities }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      })
      .catch((error) => uniqueConflict(error, "code", "a building with this code already exists"));

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_BUILDING_CREATED",
      resourceType: "RemBuilding",
      resourceId: created.id,
      after: { code: created.code, propertyId: created.propertyId, projectId: created.projectId },
    });
    return created;
  }

  private async loadBuilding(companyId: string, id: string) {
    const building = await this.prisma.remBuilding.findFirst({ where: { id, companyId } });
    if (!building) throw new NotFoundException("Building not found");
    return building;
  }

  /**
   * Moving a building to another parent re-derives the unit columns that are
   * copied from it, so the tree never disagrees with itself.
   */
  async updateBuilding(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const building = await this.loadBuilding(companyId, id);

    const parentTouched =
      dto.propertyId !== undefined || dto.projectId !== undefined || dto.phaseId !== undefined;
    const parent = parentTouched
      ? await this.resolveBuildingParent(companyId, {
          propertyId: dto.propertyId ?? building.propertyId ?? undefined,
          projectId: dto.projectId ?? building.projectId ?? undefined,
          phaseId: dto.phaseId !== undefined ? dto.phaseId : (building.phaseId ?? undefined),
        })
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.remBuilding.update({
        where: { id },
        data: {
          ...(parent ?? {}),
          ...(dto.nameEn !== undefined && { nameEn: dto.nameEn }),
          ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
          ...(dto.locationNote !== undefined && { locationNote: dto.locationNote }),
          ...(dto.sharedFacilities !== undefined && { sharedFacilities: dto.sharedFacilities }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      });
      if (parent) {
        await tx.remUnit.updateMany({
          where: { companyId, buildingId: id },
          data: {
            propertyId: parent.propertyId,
            projectId: parent.projectId,
            phaseId: parent.phaseId,
          },
        });
      }
      return row;
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_BUILDING_UPDATED",
      resourceType: "RemBuilding",
      resourceId: id,
    });
    return updated;
  }

  async archiveBuilding(companyId: string, actorId: string, id: string) {
    const building = await this.loadBuilding(companyId, id);
    const units = await this.prisma.remUnit.count({ where: { companyId, buildingId: id, archived: false } });
    if (units) conflictForm(`building still has ${units} unit(s); archive or move them first`);

    await this.prisma.remBuilding.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_BUILDING_ARCHIVED",
      resourceType: "RemBuilding",
      resourceId: id,
      before: { code: building.code },
    });
    return { id, archived: true };
  }

  // ----------------------------------------------------------------- floors

  async listFloors(companyId: string, buildingId: string) {
    await this.loadBuilding(companyId, buildingId);
    const [floors, units] = await Promise.all([
      this.prisma.remFloor.findMany({
        where: { companyId, buildingId, archived: false },
        orderBy: { level: "asc" },
      }),
      this.prisma.remUnit.groupBy({
        by: ["floorId", "occupancyStatus"],
        where: { companyId, buildingId, archived: false },
        _count: { _all: true },
      }),
    ]);
    const unitsPer = new Map<string, { total: number; occupied: number }>();
    for (const row of units) {
      if (!row.floorId) continue;
      const entry = unitsPer.get(row.floorId) ?? { total: 0, occupied: 0 };
      entry.total += row._count._all;
      if ((OCCUPIED_STATUSES as readonly string[]).includes(unitStatusOf(row.occupancyStatus))) {
        entry.occupied += row._count._all;
      }
      unitsPer.set(row.floorId, entry);
    }
    return floors.map((floor) => ({
      ...floor,
      unitsCount: unitsPer.get(floor.id)?.total ?? 0,
      occupiedCount: unitsPer.get(floor.id)?.occupied ?? 0,
    }));
  }

  async createFloor(companyId: string, actorId: string, buildingId: string, dto: Record<string, any>) {
    await this.loadBuilding(companyId, buildingId);
    const clash = await this.prisma.remFloor.findFirst({
      where: { buildingId, level: dto.level },
      select: { id: true },
    });
    if (clash) conflictField("level", "this building already has a floor at that level");

    const created = await this.prisma.remFloor
      .create({
        data: {
          companyId,
          buildingId,
          name: String(dto.name),
          level: dto.level,
          ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      })
      .catch((error) => uniqueConflict(error, "level", "this building already has a floor at that level"));

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_FLOOR_CREATED",
      resourceType: "RemFloor",
      resourceId: created.id,
      after: { buildingId, level: created.level },
    });
    return created;
  }

  private async loadFloor(companyId: string, id: string) {
    const floor = await this.prisma.remFloor.findFirst({ where: { id, companyId } });
    if (!floor) throw new NotFoundException("Floor not found");
    return floor;
  }

  async updateFloor(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const floor = await this.loadFloor(companyId, id);
    if (dto.level !== undefined && dto.level !== floor.level) {
      const clash = await this.prisma.remFloor.findFirst({
        where: { buildingId: floor.buildingId, level: dto.level, NOT: { id } },
        select: { id: true },
      });
      if (clash) conflictField("level", "this building already has a floor at that level");
    }
    const updated = await this.prisma.remFloor.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.level !== undefined && { level: dto.level }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_FLOOR_UPDATED",
      resourceType: "RemFloor",
      resourceId: id,
    });
    return updated;
  }

  async archiveFloor(companyId: string, actorId: string, id: string) {
    const floor = await this.loadFloor(companyId, id);
    const units = await this.prisma.remUnit.count({ where: { companyId, floorId: id, archived: false } });
    if (units) conflictForm(`floor still has ${units} unit(s); move them first`);

    await this.prisma.remFloor.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_FLOOR_ARCHIVED",
      resourceType: "RemFloor",
      resourceId: id,
      before: { level: floor.level },
    });
    return { id, archived: true };
  }

  // ------------------------------------------------------------- milestones

  private presentMilestone(milestone: any) {
    const now = Date.now();
    const overdue =
      milestone.status !== "done" &&
      milestone.status !== "cancelled" &&
      milestone.dueDate !== null &&
      new Date(milestone.dueDate).getTime() < now;
    return { ...milestone, overdue };
  }

  async listMilestones(companyId: string, projectId: string) {
    await this.loadProject(companyId, projectId);
    const rows = await this.prisma.remProjectMilestone.findMany({
      where: { companyId, projectId, archived: false },
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    });
    return rows.map((row) => this.presentMilestone(row));
  }

  async createMilestone(companyId: string, actorId: string, projectId: string, dto: Record<string, any>) {
    await this.loadProject(companyId, projectId);
    const status = dto.status ?? "pending";
    const created = await this.prisma.remProjectMilestone.create({
      data: {
        companyId,
        projectId,
        name: String(dto.name),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.dueDate !== undefined && { dueDate: toDate(dto.dueDate, "dueDate") }),
        ...(dto.weight !== undefined && { weight: dto.weight }),
        status,
        completedAt: status === "done" ? (toDate(dto.completedAt, "completedAt") ?? new Date()) : null,
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MILESTONE_CREATED",
      resourceType: "RemProjectMilestone",
      resourceId: created.id,
      after: { projectId, name: created.name },
    });
    return this.presentMilestone(created);
  }

  private async loadMilestone(companyId: string, id: string) {
    const milestone = await this.prisma.remProjectMilestone.findFirst({ where: { id, companyId } });
    if (!milestone) throw new NotFoundException("Milestone not found");
    return milestone;
  }

  async updateMilestone(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    await this.loadMilestone(companyId, id);
    const completedAt =
      dto.status === "done" ? new Date() : dto.status !== undefined ? null : undefined;
    const updated = await this.prisma.remProjectMilestone.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.dueDate !== undefined && { dueDate: toDate(dto.dueDate, "dueDate") }),
        ...(dto.weight !== undefined && { weight: dto.weight }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(completedAt !== undefined && { completedAt }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MILESTONE_UPDATED",
      resourceType: "RemProjectMilestone",
      resourceId: id,
    });
    return this.presentMilestone(updated);
  }

  async completeMilestone(companyId: string, actorId: string, id: string) {
    const milestone = await this.loadMilestone(companyId, id);
    if (milestone.status === "done") conflictForm("milestone is already done");
    if (milestone.status === "cancelled") conflictForm("a cancelled milestone cannot be completed");

    const updated = await this.prisma.remProjectMilestone.update({
      where: { id },
      data: { status: "done", completedAt: new Date() },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MILESTONE_COMPLETED",
      resourceType: "RemProjectMilestone",
      resourceId: id,
    });
    return this.presentMilestone(updated);
  }

  async archiveMilestone(companyId: string, actorId: string, id: string) {
    await this.loadMilestone(companyId, id);
    await this.prisma.remProjectMilestone.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_MILESTONE_ARCHIVED",
      resourceType: "RemProjectMilestone",
      resourceId: id,
    });
    return { id, archived: true };
  }

  // ------------------------------------------------------------ contractors

  async listContractors(companyId: string, projectId: string) {
    await this.loadProject(companyId, projectId);
    return this.prisma.remProjectContractor.findMany({
      where: { companyId, projectId, archived: false },
      orderBy: { createdAt: "asc" },
    });
  }

  async createContractor(companyId: string, actorId: string, projectId: string, dto: Record<string, any>) {
    await this.loadProject(companyId, projectId);
    const created = await this.prisma.remProjectContractor.create({
      data: {
        companyId,
        projectId,
        name: String(dto.name),
        ...(dto.scope !== undefined && { scope: dto.scope }),
        ...(dto.contactName !== undefined && { contactName: dto.contactName }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.contractValue !== undefined && {
          contractValue: toDecimal(dto.contractValue, "contractValue"),
        }),
        ...(dto.currency !== undefined && { currency: dto.currency.toUpperCase() }),
        ...(dto.status !== undefined && { status: dto.status }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_CONTRACTOR_CREATED",
      resourceType: "RemProjectContractor",
      resourceId: created.id,
      after: { projectId, name: created.name },
    });
    return created;
  }

  private async loadContractor(companyId: string, id: string) {
    const contractor = await this.prisma.remProjectContractor.findFirst({ where: { id, companyId } });
    if (!contractor) throw new NotFoundException("Contractor not found");
    return contractor;
  }

  async updateContractor(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    await this.loadContractor(companyId, id);
    const updated = await this.prisma.remProjectContractor.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.scope !== undefined && { scope: dto.scope }),
        ...(dto.contactName !== undefined && { contactName: dto.contactName }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.contractValue !== undefined && {
          contractValue: toDecimal(dto.contractValue, "contractValue"),
        }),
        ...(dto.currency !== undefined && { currency: dto.currency.toUpperCase() }),
        ...(dto.status !== undefined && { status: dto.status }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_CONTRACTOR_UPDATED",
      resourceType: "RemProjectContractor",
      resourceId: id,
    });
    return updated;
  }

  async archiveContractor(companyId: string, actorId: string, id: string) {
    await this.loadContractor(companyId, id);
    await this.prisma.remProjectContractor.update({ where: { id }, data: { archived: true } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_CONTRACTOR_ARCHIVED",
      resourceType: "RemProjectContractor",
      resourceId: id,
    });
    return { id, archived: true };
  }

  // -------------------------------------------------------------- documents

  private documentsOf(project: { documents: Prisma.JsonValue }): any[] {
    return Array.isArray(project.documents) ? (project.documents as any[]) : [];
  }

  async listDocuments(companyId: string, projectId: string) {
    const project = await this.loadProject(companyId, projectId);
    return this.documentsOf(project);
  }

  async addDocument(companyId: string, actorId: string, projectId: string, dto: Record<string, any>) {
    const project = await this.loadProject(companyId, projectId);
    const documents = this.documentsOf(project);
    const document = {
      id: randomUUID(),
      name: String(dto.name),
      url: String(dto.url),
      type: dto.type ?? null,
      size: dto.size ?? null,
      uploadedAt: new Date().toISOString(),
      uploadedBy: actorId,
    };
    await this.prisma.remProject.update({
      where: { id: projectId },
      data: { documents: [...documents, document] as unknown as Prisma.InputJsonValue },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROJECT_DOCUMENT_ADDED",
      resourceType: "RemProject",
      resourceId: projectId,
      after: { documentId: document.id, name: document.name },
    });
    return document;
  }

  async removeDocument(companyId: string, actorId: string, projectId: string, documentId: string) {
    const project = await this.loadProject(companyId, projectId);
    const documents = this.documentsOf(project);
    if (!documents.some((document) => document.id === documentId)) {
      throw new NotFoundException("Document not found");
    }
    const kept = documents.filter((document) => document.id !== documentId);
    await this.prisma.remProject.update({
      where: { id: projectId },
      data: { documents: kept as unknown as Prisma.InputJsonValue },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_PROJECT_DOCUMENT_REMOVED",
      resourceType: "RemProject",
      resourceId: projectId,
      before: { documentId },
    });
    return { id: documentId, removed: true };
  }
}
