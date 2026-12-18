import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { orderByOf, parseSort } from "../common/dto/list-query.dto.js";
import { decimalOf, money, pageParams, toIso } from "./agency.util.js";

const TIME_SORT_FIELDS = ["startedAt", "createdAt", "minutes"] as const;

export interface TimeListQuery {
  page?: number | string;
  limit?: number | string;
  sort?: string;
  userId?: string;
  projectId?: string;
  contentItemId?: string;
  billable?: boolean | string;
  from?: string;
  to?: string;
}

function presentTimeEntry(entry: any) {
  return {
    id: entry.id,
    userId: entry.userId,
    projectId: entry.projectId ?? null,
    taskId: entry.taskId ?? null,
    contentItemId: entry.contentItemId ?? null,
    startedAt: toIso(entry.startedAt),
    endedAt: toIso(entry.endedAt),
    minutes: entry.minutes,
    hours: (entry.minutes / 60).toFixed(2),
    billable: Boolean(entry.billable),
    hourlyRate: entry.hourlyRate === null || entry.hourlyRate === undefined ? null : money(entry.hourlyRate),
    billableAmount:
      entry.hourlyRate === null || entry.hourlyRate === undefined
        ? null
        : money(decimalOf(entry.hourlyRate).mul(entry.minutes).div(60)),
    currency: entry.currency,
    notes: entry.notes ?? null,
    running: entry.endedAt === null || entry.endedAt === undefined,
    createdAt: toIso(entry.createdAt),
    updatedAt: toIso(entry.updatedAt),
  };
}

@Injectable()
export class AgencyTimeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, query: TimeListQuery = {}) {
    const { page, limit, skip, take } = pageParams(query);
    const billable =
      query.billable === undefined ? undefined : query.billable === true || query.billable === "true";
    const where: Prisma.MktTimeEntryWhereInput = {
      companyId,
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.contentItemId ? { contentItemId: query.contentItemId } : {}),
      ...(billable === undefined ? {} : { billable }),
      ...(query.from || query.to
        ? {
            startedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const orderBy = orderByOf(parseSort(query.sort, TIME_SORT_FIELDS, "startedAt:desc"));
    const [rows, total] = await Promise.all([
      this.prisma.mktTimeEntry.findMany({ where, orderBy, skip, take }),
      this.prisma.mktTimeEntry.count({ where }),
    ]);
    const totalMinutes = rows.reduce((sum, row) => sum + row.minutes, 0);
    // A time row belongs to a person, not to an identifier: the table showed
    // "usr-agency-am" because only the id travelled. The name travels with it.
    const userIds = [...new Set(rows.map((row) => row.userId))];
    const people = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const nameOf = new Map(people.map((person) => [person.id, person.name || person.email || person.id]));
    return {
      items: rows.map((row) => ({ ...presentTimeEntry(row), userName: nameOf.get(row.userId) ?? null })),
      total,
      page,
      limit,
      totalMinutes,
      totalHours: (totalMinutes / 60).toFixed(2),
    };
  }

  async create(companyId: string, actorId: string, dto: Record<string, any>) {
    const userId = dto?.userId ?? actorId;
    await this.assertMember(companyId, userId);
    await this.assertRefs(companyId, dto);

    const startedAt = dto?.startedAt ? new Date(dto.startedAt) : new Date();
    if (Number.isNaN(startedAt.getTime())) {
      throw new BadRequestException({
        message: "Invalid start time",
        errors: { startedAt: ["startedAt must be an ISO date"] },
      });
    }
    const endedAt = dto?.endedAt ? new Date(dto.endedAt) : null;
    if (endedAt && Number.isNaN(endedAt.getTime())) {
      throw new BadRequestException({
        message: "Invalid end time",
        errors: { endedAt: ["endedAt must be an ISO date"] },
      });
    }
    const minutes = this.resolveMinutes(dto?.minutes, startedAt, endedAt);

    const created = await this.prisma.mktTimeEntry.create({
      data: {
        companyId,
        userId,
        projectId: dto?.projectId ?? null,
        taskId: dto?.taskId ?? null,
        contentItemId: dto?.contentItemId ?? null,
        startedAt,
        endedAt,
        minutes,
        billable: dto?.billable === undefined ? true : Boolean(dto.billable),
        hourlyRate: dto?.hourlyRate === undefined || dto.hourlyRate === null ? null : decimalOf(dto.hourlyRate).toFixed(2),
        currency: dto?.currency ?? "SAR",
        notes: dto?.notes ?? null,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_TIME_LOGGED",
      resourceType: "MktTimeEntry",
      resourceId: created.id,
      after: { minutes: created.minutes, projectId: created.projectId },
    });
    return presentTimeEntry(created);
  }

  /** A timer is one open row per user: starting a second one is a mistake. */
  async startTimer(companyId: string, actorId: string, dto: Record<string, any> = {}) {
    const userId = dto?.userId ?? actorId;
    await this.assertMember(companyId, userId);
    await this.assertRefs(companyId, dto);

    const running = await this.prisma.mktTimeEntry.findFirst({
      where: { companyId, userId, endedAt: null },
    });
    if (running) {
      throw new ConflictException("A timer is already running for this user");
    }
    const created = await this.prisma.mktTimeEntry.create({
      data: {
        companyId,
        userId,
        projectId: dto?.projectId ?? null,
        taskId: dto?.taskId ?? null,
        contentItemId: dto?.contentItemId ?? null,
        startedAt: new Date(),
        endedAt: null,
        minutes: 0,
        billable: dto?.billable === undefined ? true : Boolean(dto.billable),
        hourlyRate: dto?.hourlyRate === undefined || dto.hourlyRate === null ? null : decimalOf(dto.hourlyRate).toFixed(2),
        currency: dto?.currency ?? "SAR",
        notes: dto?.notes ?? null,
      },
    });
    return presentTimeEntry(created);
  }

  async stopTimer(companyId: string, actorId: string, id: string) {
    const entry = await this.prisma.mktTimeEntry.findFirst({ where: { id, companyId } });
    if (!entry) throw new NotFoundException("Time entry not found");
    if (entry.endedAt) throw new ConflictException("This timer is already stopped");

    const endedAt = new Date();
    const minutes = this.resolveMinutes(undefined, entry.startedAt, endedAt);
    const updated = await this.prisma.mktTimeEntry.update({
      where: { id: entry.id },
      data: { endedAt, minutes },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_TIMER_STOPPED",
      resourceType: "MktTimeEntry",
      resourceId: entry.id,
      after: { minutes },
    });
    return presentTimeEntry(updated);
  }

  async update(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const entry = await this.prisma.mktTimeEntry.findFirst({ where: { id, companyId } });
    if (!entry) throw new NotFoundException("Time entry not found");
    await this.assertRefs(companyId, dto);

    const startedAt = dto?.startedAt ? new Date(dto.startedAt) : entry.startedAt;
    const endedAt = dto?.endedAt === undefined
      ? entry.endedAt
      : dto.endedAt === null
        ? null
        : new Date(dto.endedAt);
    const minutes =
      dto?.minutes === undefined && dto?.endedAt === undefined && dto?.startedAt === undefined
        ? entry.minutes
        : this.resolveMinutes(dto?.minutes, startedAt, endedAt);

    const updated = await this.prisma.mktTimeEntry.update({
      where: { id: entry.id },
      data: {
        startedAt,
        endedAt,
        minutes,
        ...(dto.projectId !== undefined && { projectId: dto.projectId }),
        ...(dto.taskId !== undefined && { taskId: dto.taskId }),
        ...(dto.contentItemId !== undefined && { contentItemId: dto.contentItemId }),
        ...(dto.billable !== undefined && { billable: Boolean(dto.billable) }),
        ...(dto.hourlyRate !== undefined && {
          hourlyRate: dto.hourlyRate === null ? null : decimalOf(dto.hourlyRate).toFixed(2),
        }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_TIME_UPDATED",
      resourceType: "MktTimeEntry",
      resourceId: entry.id,
    });
    return presentTimeEntry(updated);
  }

  /** What one person logged in a window, and how much of it is billable. */
  async summary(
    companyId: string,
    query: { userId?: string; projectId?: string; from?: string; to?: string } = {},
  ) {
    const rows = await this.prisma.mktTimeEntry.findMany({
      where: {
        companyId,
        ...(query.userId ? { userId: query.userId } : {}),
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.from || query.to
          ? {
              startedAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      select: { userId: true, minutes: true, billable: true, hourlyRate: true, currency: true },
    });

    const perUser = new Map<
      string,
      { minutes: number; billableMinutes: number; billableAmount: Prisma.Decimal; currency: string }
    >();
    for (const row of rows) {
      const bucket = perUser.get(row.userId) ?? {
        minutes: 0,
        billableMinutes: 0,
        billableAmount: decimalOf(0),
        currency: row.currency,
      };
      bucket.minutes += row.minutes;
      if (row.billable) {
        bucket.billableMinutes += row.minutes;
        if (row.hourlyRate !== null && row.hourlyRate !== undefined) {
          bucket.billableAmount = bucket.billableAmount.plus(
            decimalOf(row.hourlyRate).mul(row.minutes).div(60),
          );
        }
      }
      perUser.set(row.userId, bucket);
    }

    // The same rule as the list: a row belongs to a person, so the name travels
    // with the id and the screen never has to print an identifier.
    const summaryUserIds = [...perUser.keys()];
    const summaryPeople = summaryUserIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: summaryUserIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const summaryNameOf = new Map(
      summaryPeople.map((person) => [person.id, person.name || person.email || person.id]),
    );
    const items = [...perUser.entries()].map(([userId, bucket]) => ({
      userId,
      userName: summaryNameOf.get(userId) ?? null,
      minutes: bucket.minutes,
      hours: (bucket.minutes / 60).toFixed(2),
      billableMinutes: bucket.billableMinutes,
      billableHours: (bucket.billableMinutes / 60).toFixed(2),
      billableAmount: money(bucket.billableAmount),
      currency: bucket.currency,
    }));
    const totalMinutes = items.reduce((sum, item) => sum + item.minutes, 0);
    return {
      items,
      totalMinutes,
      totalHours: (totalMinutes / 60).toFixed(2),
    };
  }

  private resolveMinutes(raw: unknown, startedAt: Date, endedAt: Date | null): number {
    if (raw !== undefined && raw !== null && raw !== "") {
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) {
        throw new BadRequestException({
          message: "Invalid duration",
          errors: { minutes: ["minutes must be zero or more"] },
        });
      }
      return Math.round(value);
    }
    if (!endedAt) return 0;
    if (endedAt.getTime() < startedAt.getTime()) {
      throw new BadRequestException({
        message: "The end time is before the start time",
        errors: { endedAt: ["endedAt must be on or after startedAt"] },
      });
    }
    return Math.round((endedAt.getTime() - startedAt.getTime()) / 60000);
  }

  private async assertMember(companyId: string, userId: string) {
    const membership = await this.prisma.companyMembership.findFirst({
      where: { companyId, userId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!membership) {
      throw new BadRequestException({
        message: "That user is not an active member of this company",
        errors: { userId: ["userId must be an active member of the company"] },
      });
    }
  }

  private async assertRefs(companyId: string, dto: Record<string, any>) {
    await assertTenantRefs(companyId, [
      { value: dto?.projectId, model: this.prisma.project, label: "project", softDelete: true },
      { value: dto?.taskId, model: this.prisma.departmentTask, label: "task", softDelete: true },
      {
        value: dto?.contentItemId,
        model: this.prisma.mktContentItem,
        label: "contentItem",
      },
    ]);
  }
}
