import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { dayBound } from "../common/date-bounds.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";

@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
      private readonly notifications: NotificationsService,
  ) {}

  /**
   * Tenant-isolation guard: a missing companyId must never silently remove the
   * Prisma tenant filter. Platform admins (no membership) cannot use these
   * tenant-scoped endpoints.
   */
  private assertCompany(companyId: string | undefined | null): asserts companyId is string {
    if (!companyId) {
      throw new ForbiddenException("Company context required");
    }
  }

  async list(
    companyId: string,
    opts: {
      status?: string;
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
      projectId?: string;
      customerId?: string;
    } = {},
  ) {
    this.assertCompany(companyId);
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const where: Prisma.MeetingWhereInput = {
      companyId,
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.projectId ? { projectId: opts.projectId } : {}),
      ...(opts.customerId ? { customerId: opts.customerId } : {}),
      ...(opts.from || opts.to
        ? {
            startTime: {
              ...(dayBound(opts.from, "start") ? { gte: dayBound(opts.from, "start")! } : {}),
              ...(dayBound(opts.to, "end") ? { lte: dayBound(opts.to, "end")! } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.meeting.findMany({
        where,
        orderBy: { startTime: "asc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.meeting.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getById(companyId: string, id: string) {
    this.assertCompany(companyId);
    const meeting = await this.prisma.meeting.findFirst({ where: { id, companyId } });
    if (!meeting) throw new NotFoundException("Meeting not found");
    return meeting;
  }

  async create(
    companyId: string,
    actorId: string,
    dto: {
      title: string;
      team?: string;
      agenda?: string;
      startAt: string;
      durationMinutes?: number;
      location?: string;
      attendeeIds?: string[];
      reminderMinutesBefore?: number;
      projectId?: string;
      customerId?: string;
    },
  ) {
    this.assertCompany(companyId);
    const attendeeIds = Array.from(new Set([actorId, ...(dto.attendeeIds ?? [])]));
    // the meeting can hang off a project and a customer, and both have to be
    // this company's: an id from another tenant is a 404, not a silent link
    if (dto.projectId) {
      const project = await this.prisma.project.findFirst({
        where: { id: dto.projectId, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!project) throw new NotFoundException("Project not found");
    }
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!customer) throw new NotFoundException("Customer not found");
    }
    const durationMinutes = dto.durationMinutes ?? 30;
    const startTime = new Date(dto.startAt);
    const created = await this.prisma.meeting.create({
      data: {
        companyId,
        title: dto.title,
        description: dto.agenda ?? "",
        startTime,
        endTime: new Date(startTime.getTime() + durationMinutes * 60000),
        durationMinutes,
        location: dto.location ?? "",
        organizerId: actorId,
        entityType: dto.projectId ? "project" : dto.customerId ? "customer" : "general",
        entityId: dto.projectId ?? dto.customerId ?? null,
        projectId: dto.projectId ?? null,
        customerId: dto.customerId ?? null,
        attendees: attendeeIds,
        status: "scheduled",
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MEETING_CREATED",
      resourceType: "Meeting",
      resourceId: created.id,
      after: { title: created.title, startAt: created.startTime.toISOString() },
    });

    await Promise.all(
      attendeeIds
        .filter((uid) => uid !== actorId)
        .map((uid) =>
          this.notifications.create({
            companyId,
            userId: uid,
            type: "meeting_scheduled",
            titleKey: "notifications.meeting_scheduled.title",
            bodyKey: "notifications.meeting_scheduled.body",
            title: `Meeting scheduled: ${created.title}`,
            message: `${created.title} starts at ${created.startTime.toISOString()} and lasts ${created.durationMinutes} minutes.`,
            params: {
              meetingId: created.id,
              title: created.title,
              startAt: created.startTime.toISOString(),
              durationMinutes: created.durationMinutes,
              location: created.location ?? null,
              projectId: (created as any).projectId ?? null,
              customerId: (created as any).customerId ?? null,
            },
            link: `/meetings/${created.id}`,
          }),
        ),
    );

    return created;
  }

  async update(
    companyId: string,
    actorId: string,
    actorRole: string,
    id: string,
    dto: {
      title?: string;
      team?: string;
      agenda?: string;
      startAt?: string;
      durationMinutes?: number;
      location?: string;
      attendeeIds?: string[];
      reminderMinutesBefore?: number;
      status?: "scheduled" | "cancelled";
      remindedUserIds?: string[];
    },
  ) {
    const existing = await this.getById(companyId, id);
    if (
      existing.organizerId &&
      existing.organizerId !== actorId &&
      // A manager is not an admin over other people's meetings: the organizer
      // or an admin may change one, nobody else.
      !["SUPER_ADMIN", "ADMIN"].includes(actorRole)
    ) {
      throw new ForbiddenException("Only the organizer or an admin can update this meeting");
    }

    const nextStart = dto.startAt !== undefined ? new Date(dto.startAt) : existing.startTime;
    const nextDuration = dto.durationMinutes ?? existing.durationMinutes;
    const updated = await this.prisma.meeting.update({
      where: { id: existing.id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.agenda !== undefined && { description: dto.agenda }),
        ...((dto.startAt !== undefined || dto.durationMinutes !== undefined) && {
          startTime: nextStart,
          endTime: new Date(nextStart.getTime() + nextDuration * 60000),
        }),
        ...(dto.durationMinutes !== undefined && { durationMinutes: dto.durationMinutes }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.attendeeIds !== undefined && { attendees: dto.attendeeIds }),
        ...(dto.status !== undefined && { status: dto.status }),
        // Clients reset this on reschedule so reminders fire again.
        ...(dto.remindedUserIds !== undefined && { remindedUserIds: dto.remindedUserIds }),
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: dto.status === "cancelled" ? "MEETING_CANCELLED" : "MEETING_UPDATED",
      resourceType: "Meeting",
      resourceId: updated.id,
      after: { status: updated.status, title: updated.title },
    });

    return updated;
  }

  async markReminded(companyId: string, userId: string, id: string) {
    const existing = await this.getById(companyId, id);
    if (existing.remindedUserIds.includes(userId)) {
      return existing;
    }
    return this.prisma.meeting.update({
      where: { id: existing.id },
      data: {
        remindedUserIds: [...existing.remindedUserIds, userId],
      },
    });
  }

  async remove(companyId: string, actorId: string, actorRole: string, id: string) {
    const existing = await this.getById(companyId, id);
    if (
      existing.organizerId &&
      existing.organizerId !== actorId &&
      !["SUPER_ADMIN", "ADMIN"].includes(actorRole)
    ) {
      throw new ForbiddenException("Only the organizer or an admin can delete this meeting");
    }
    await this.prisma.meeting.delete({ where: { id: existing.id } });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MEETING_DELETED",
      resourceType: "Meeting",
      resourceId: existing.id,
    });
    return { deleted: true, id: existing.id };
  }
}
