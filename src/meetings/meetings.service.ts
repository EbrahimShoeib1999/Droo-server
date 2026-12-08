import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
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
    opts: { status?: string; from?: string; to?: string; page?: number; limit?: number } = {},
  ) {
    this.assertCompany(companyId);
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const where: Prisma.MeetingWhereInput = {
      companyId,
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.from || opts.to
        ? {
            startAt: {
              ...(opts.from ? { gte: new Date(opts.from) } : {}),
              ...(opts.to ? { lte: new Date(opts.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.meeting.findMany({
        where,
        orderBy: { startAt: "asc" },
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
    },
  ) {
    this.assertCompany(companyId);
    const attendeeIds = Array.from(new Set([actorId, ...(dto.attendeeIds ?? [])]));
    const created = await this.prisma.meeting.create({
      data: {
        companyId,
        title: dto.title,
        team: dto.team ?? "",
        agenda: dto.agenda ?? "",
        startAt: new Date(dto.startAt),
        durationMinutes: dto.durationMinutes ?? 30,
        location: dto.location ?? "",
        organizerId: actorId,
        attendeeIds,
        reminderMinutesBefore: dto.reminderMinutesBefore ?? 15,
        status: "scheduled",
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MEETING_CREATED",
      resourceType: "Meeting",
      resourceId: created.id,
      after: { title: created.title, startAt: created.startAt.toISOString() },
    });

    await Promise.all(
      attendeeIds
        .filter((uid) => uid !== actorId)
        .map((uid) =>
          this.notifications.create({
            companyId,
            userId: uid,
            title: `Meeting scheduled: ${created.title}`,
            message: `${created.startAt.toISOString()} (${created.durationMinutes} min)`,
            type: "reminder",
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
    },
  ) {
    const existing = await this.getById(companyId, id);
    if (
      existing.organizerId &&
      existing.organizerId !== actorId &&
      !["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(actorRole)
    ) {
      throw new ForbiddenException("Only the organizer or an admin can update this meeting");
    }

    const updated = await this.prisma.meeting.update({
      where: { id: existing.id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.team !== undefined && { team: dto.team }),
        ...(dto.agenda !== undefined && { agenda: dto.agenda }),
        ...(dto.startAt !== undefined && { startAt: new Date(dto.startAt) }),
        ...(dto.durationMinutes !== undefined && { durationMinutes: dto.durationMinutes }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.attendeeIds !== undefined && { attendeeIds: dto.attendeeIds }),
        ...(dto.reminderMinutesBefore !== undefined && {
          reminderMinutesBefore: dto.reminderMinutesBefore,
        }),
        ...(dto.status !== undefined && { status: dto.status }),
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
