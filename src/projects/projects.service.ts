import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { StorageService } from "../storage/storage.service.js";
import { Prisma } from "@prisma/client";
import { CreateProjectDto } from "./dto/create-project.dto.js";
import { UpdateProjectDto } from "./dto/update-project.dto.js";
import { ProjectFilterDto } from "./dto/project-filter.dto.js";
import { CreateMilestoneDto } from "./dto/create-milestone.dto.js";
import { UpdateMilestoneDto } from "./dto/update-milestone.dto.js";
import { AddProjectMemberDto } from "./dto/add-project-member.dto.js";
import { assertStateValues } from "../common/state-values.js";

const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"];
const PROJECT_PRIORITIES = ["low", "medium", "high", "urgent"];
const MEMBER_ROLES = ["owner", "manager", "member", "viewer"];

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function mapProject(project: any) {
  return {
    id: project.id,
    name: project.name,
    slug: project.slug ?? null,
    description: project.description ?? "",
    status: project.status,
    priority: project.priority,
    category: project.category ?? null,
    activityType: project.activityType ?? null,
    startDate: toIso(project.startDate),
    // the screen calls the end of the plan endDate; the column is dueDate
    dueDate: toIso(project.dueDate),
    endDate: toIso(project.dueDate),
    budget: project.budget ?? null,
    currency: project.currency ?? null,
    customFields: project.customFields && typeof project.customFields === "object" ? project.customFields : {},
    contactId: project.contactId ?? null,
    dealId: project.dealId ?? null,
    contractId: project.contractId ?? null,
    progress: project.progress ?? 0,
    ownerId: project.ownerId ?? null,
    createdById: project.createdById ?? null,
    createdBy: project.createdById ?? null,
    department: project.department ?? null,
    tags: Array.isArray(project.tags) ? project.tags : [],
    archivedAt: toIso(project.archivedAt),
    createdAt: toIso(project.createdAt),
    updatedAt: toIso(project.updatedAt),
    members: Array.isArray(project.members)
      ? project.members.map((m: any) => m.userId)
      : [],
    membersCount: project._count?.members ?? project.members?.length ?? 0,
    milestonesCount: project._count?.milestones ?? 0,
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  /** Tenant-scoped fetch; throws NotFound when the project is not in the company. */
  private async loadOwned(companyId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, companyId, deletedAt: null },
    });
    if (!project) throw new NotFoundException("Project not found");
    return project;
  }

  /**
   * Server-derived progress: ratio of completed (done) tasks linked to the project
   * via DepartmentTask.projectId. Falls back to milestone completion when no tasks
   * are linked. Never trusts a client-supplied value.
   */
  async recomputeProgress(companyId: string, projectId: string): Promise<number> {
    const [totalTasks, doneTasks, milestones] = await Promise.all([
      this.prisma.departmentTask.count({
        where: { companyId, projectId, deletedAt: null },
      }),
      this.prisma.departmentTask.count({
        where: { companyId, projectId, deletedAt: null, status: "done" },
      }),
      this.prisma.milestone.findMany({
        where: { companyId, projectId, deletedAt: null },
        select: { status: true },
      }),
    ]);

    if (totalTasks > 0) {
      return Math.round((doneTasks / totalTasks) * 100);
    }
    if (milestones.length > 0) {
      const completed = milestones.filter((m) => m.status === "completed").length;
      return Math.round((completed / milestones.length) * 100);
    }
    return 0;
  }

  async create(companyId: string, userId: string, dto: CreateProjectDto) {
    assertStateValues("Project", dto);
    if (dto.status && !PROJECT_STATUSES.includes(dto.status)) {
      throw new BadRequestException(`Invalid status: ${dto.status}`);
    }
    if (dto.priority && !PROJECT_PRIORITIES.includes(dto.priority)) {
      throw new BadRequestException(`Invalid priority: ${dto.priority}`);
    }
    if (dto.startDate && dto.dueDate) {
      const start = new Date(dto.startDate);
      const due = new Date(dto.dueDate);
      if (due < start) {
        throw new BadRequestException("dueDate must not be before startDate");
      }
    }

    const endDate = dto.dueDate ?? dto.endDate ?? null;
    if (dto.startDate && endDate && new Date(endDate) < new Date(dto.startDate)) {
      throw new BadRequestException("endDate must not be before startDate");
    }
    const memberIds = await this.validateMembers(companyId, dto.members ?? []);
    if (dto.ownerId) {
      const owners = await this.validateMembers(companyId, [dto.ownerId]);
      if (owners.length === 0) {
        throw new BadRequestException("ownerId must be a member of this company");
      }
    }
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    await this.assertLinksBelongToCompany(companyId, dto);

    const project = await this.prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          companyId,
          name: dto.name,
          slug: dto.slug ? slugify(dto.slug) : slugify(dto.name),
          description: dto.description ?? "",
          status: dto.status ?? "planning",
          priority: dto.priority ?? "medium",
          category: dto.category ?? null,
          activityType: dto.activityType ?? null,
          startDate: dto.startDate ? new Date(dto.startDate) : null,
          dueDate: endDate ? new Date(endDate) : null,
          ownerId: dto.ownerId ?? userId,
          // the creator is the authenticated caller, never a body field
          createdById: userId,
          department: dto.department ?? null,
          budget: dto.budget === null || dto.budget === undefined ? null : Math.trunc(dto.budget),
          currency: dto.currency ?? company?.defaultCurrency ?? "SAR",
          customFields: (dto.customFields ?? {}) as Prisma.InputJsonValue,
          contactId: dto.contactId ?? null,
          dealId: dto.dealId ?? null,
          contractId: dto.contractId ?? null,
          tags: (dto.tags ?? []) as Prisma.InputJsonValue,
        },
      });

      // Creator becomes the project owner member.
      await tx.projectMember.create({
        data: { companyId, projectId: created.id, userId, role: "owner" },
      });
      for (const memberId of memberIds) {
        if (memberId === userId) continue;
        await tx.projectMember.create({
          data: { companyId, projectId: created.id, userId: memberId, role: "member" },
        });
      }

      return created;
    });

    await this.auditService.record(companyId, userId, {
      action: "PROJECT_CREATED",
      resourceType: "Project",
      resourceId: project.id,
      after: { name: project.name, status: project.status },
    });

    return mapProject({ ...project, _count: { members: 1, milestones: 0 } });
  }

  /** Members must be users in the same company; anything else is a bad request. */
  private async validateMembers(companyId: string, userIds: string[]): Promise<string[]> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (unique.length === 0) return [];
    const memberships = await this.prisma.companyMembership.findMany({
      where: { companyId, userId: { in: unique }, status: "ACTIVE" },
      select: { userId: true },
    });
    const allowed = new Set(memberships.map((m) => m.userId));
    const rejected = unique.filter((id) => !allowed.has(id));
    if (rejected.length > 0) {
      throw new BadRequestException(
        `These users are not members of this company: ${rejected.join(", ")}`,
      );
    }
    return unique;
  }

  /** A contact, deal or contract may only be linked when it belongs to the company. */
  private async assertLinksBelongToCompany(companyId: string, dto: any) {
    const checks: Array<[string, string, any]> = [
      ["contactId", "customer", this.prisma.customer],
      ["dealId", "deal", this.prisma.deal],
      ["contractId", "contract", this.prisma.crmContract],
    ];
    for (const [field, label, model] of checks) {
      const id = dto[field];
      if (!id) continue;
      const row = await model.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!row) throw new NotFoundException(`${label} ${id} not found in this company`);
    }
  }

  async findAll(companyId: string, filter: ProjectFilterDto, access?: AccessContext) {
    const where: Prisma.ProjectWhereInput = {
      companyId,
      deletedAt: null,
    };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "projects.projects", "ownerId")
      : null;
    if (scopeWhere) {
      where.AND = [scopeWhere];
    }
    if (filter.status) where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    if (filter.ownerId) where.ownerId = filter.ownerId;
    if (filter.department) where.department = filter.department;
    if (filter.search) {
      where.OR = [
        { name: { contains: filter.search, mode: "insensitive" } },
        { description: { contains: filter.search, mode: "insensitive" } },
      ];
    }

    // limit/offset are the canonical names; page/pageSize are accepted too so a
    // caller that pages the usual way gets a page, not a 400
    const pageSize = filter.pageSize ?? filter.limit ?? 50;
    const limit = Math.min(Math.max(pageSize, 1), 100);
    const offset =
      filter.offset ?? (filter.page ? Math.max(0, (filter.page - 1) * limit) : 0);

    const [records, total] = await Promise.all([
      this.prisma.project.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: limit,
        include: {
          _count: { select: { members: true, milestones: true } },
          // the list screen shows the team, so it needs the members, not just
          // a count
          members: { select: { userId: true, role: true } },
        },
      }),
      this.prisma.project.count({ where }),
    ]);

    return { records: records.map(mapProject), total, limit, offset };
  }

  async findOne(companyId: string, projectId: string, access?: AccessContext) {
    const baseWhere: Prisma.ProjectWhereInput = { id: projectId, companyId, deletedAt: null };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "projects.projects", "ownerId")
      : null;
    const project = await this.prisma.project.findFirst({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: {
        _count: { select: { members: true, milestones: true } },
        members: true,
        milestones: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } },
      },
    });
    if (!project) throw new NotFoundException("Project not found");

    const progress = await this.recomputeProgress(companyId, projectId);
    return {
      ...mapProject(project),
      progress,
      members: project.members.map((m) => ({
        id: m.id,
        userId: m.userId,
        role: m.role,
      })),
      milestones: project.milestones.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description,
        dueDate: toIso(m.dueDate),
        status: m.status,
        completedAt: toIso(m.completedAt),
      })),
    };
  }

  async update(companyId: string, userId: string, projectId: string, dto: UpdateProjectDto) {
    assertStateValues("Project", dto);
    await this.loadOwned(companyId, projectId);

    if (dto.status && !PROJECT_STATUSES.includes(dto.status)) {
      throw new BadRequestException(`Invalid status: ${dto.status}`);
    }
    if (dto.priority && !PROJECT_PRIORITIES.includes(dto.priority)) {
      throw new BadRequestException(`Invalid priority: ${dto.priority}`);
    }

    const data: Prisma.ProjectUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.status !== undefined && { status: dto.status }),
      ...(dto.priority !== undefined && { priority: dto.priority }),
      ...(dto.startDate !== undefined && {
        startDate: dto.startDate ? new Date(dto.startDate) : null,
      }),
      ...(dto.dueDate !== undefined && {
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      }),
      ...(dto.dueDate === undefined && dto.endDate !== undefined && {
        dueDate: dto.endDate ? new Date(dto.endDate) : null,
      }),
      ...(dto.slug !== undefined && { slug: dto.slug ? slugify(dto.slug) : null }),
      ...(dto.category !== undefined && { category: dto.category }),
      ...(dto.activityType !== undefined && { activityType: dto.activityType }),
      ...(dto.budget !== undefined && {
        budget: dto.budget === null ? null : Math.trunc(dto.budget),
      }),
      ...(dto.currency !== undefined && { currency: dto.currency }),
      ...(dto.customFields !== undefined && {
        customFields: (dto.customFields ?? {}) as Prisma.InputJsonValue,
      }),
      ...(dto.contactId !== undefined && { contactId: dto.contactId }),
      ...(dto.dealId !== undefined && { dealId: dto.dealId }),
      ...(dto.contractId !== undefined && { contractId: dto.contractId }),
      ...(dto.ownerId !== undefined && { ownerId: dto.ownerId }),
      ...(dto.department !== undefined && { department: dto.department }),
      ...(dto.tags !== undefined && { tags: dto.tags as Prisma.InputJsonValue }),
      ...(dto.archivedAt !== undefined && {
        archivedAt: dto.archivedAt ? new Date(dto.archivedAt) : null,
      }),
    };

    if (dto.members) {
      const memberIds = await this.validateMembers(companyId, dto.members);
      for (const memberId of memberIds) {
        await this.prisma.projectMember.upsert({
          where: { projectId_userId: { projectId, userId: memberId } },
          create: { companyId, projectId, userId: memberId, role: "member" },
          update: {},
        });
      }
    }

    // progress is server-derived and never taken from the client payload.
    const updated = await this.prisma.project.update({
      where: { id: projectId },
      data,
    });
    const progress = await this.recomputeProgress(companyId, projectId);
    if (progress !== updated.progress) {
      await this.prisma.project.update({
        where: { id: projectId },
        data: { progress },
      });
    }

    await this.auditService.record(companyId, userId, {
      action: "PROJECT_UPDATED",
      resourceType: "Project",
      resourceId: projectId,
      before: { status: updated.status, name: updated.name },
      after: data,
    });

    return this.findOne(companyId, projectId);
  }

  async remove(companyId: string, userId: string, projectId: string) {
    await this.loadOwned(companyId, projectId);
    await this.prisma.project.update({
      where: { id: projectId },
      data: { deletedAt: new Date() },
    });
    await this.auditService.record(companyId, userId, {
      action: "PROJECT_DELETED",
      resourceType: "Project",
      resourceId: projectId,
    });
    return null;
  }

  // ---- Members -----------------------------------------------------------

  async listMembers(companyId: string, projectId: string) {
    await this.loadOwned(companyId, projectId);
    return this.prisma.projectMember.findMany({
      where: { companyId, projectId },
      orderBy: { createdAt: "asc" },
    });
  }

  async addMember(companyId: string, userId: string, projectId: string, dto: AddProjectMemberDto) {
    await this.loadOwned(companyId, projectId);
    const role = dto.role ?? "member";
    if (!MEMBER_ROLES.includes(role)) {
      throw new BadRequestException(`Invalid role: ${role}`);
    }

    // Reject cross-company membership: the target user must belong to this company.
    const membership = await this.prisma.companyMembership.findFirst({
      where: { userId: dto.userId, companyId, status: "ACTIVE" },
    });
    if (!membership) {
      throw new BadRequestException("User is not an active member of this company");
    }

    const member = await this.prisma.projectMember.upsert({
      where: { projectId_userId: { projectId, userId: dto.userId } },
      update: { role },
      create: { companyId, projectId, userId: dto.userId, role },
    });

    await this.auditService.record(companyId, userId, {
      action: "PROJECT_MEMBER_ADDED",
      resourceType: "Project",
      resourceId: projectId,
      after: { userId: dto.userId, role },
    });
    return member;
  }

  async removeMember(companyId: string, userId: string, projectId: string, memberUserId: string) {
    await this.loadOwned(companyId, projectId);
    if (memberUserId === userId) {
      throw new BadRequestException("You cannot remove yourself from the project");
    }
    await this.prisma.projectMember.deleteMany({
      where: { companyId, projectId, userId: memberUserId },
    });
    await this.auditService.record(companyId, userId, {
      action: "PROJECT_MEMBER_REMOVED",
      resourceType: "Project",
      resourceId: projectId,
      after: { userId: memberUserId },
    });
    return null;
  }

  // ---- Milestones --------------------------------------------------------

  async listMilestones(companyId: string, projectId: string) {
    await this.loadOwned(companyId, projectId);
    return this.prisma.milestone.findMany({
      where: { companyId, projectId, deletedAt: null },
      orderBy: { createdAt: "asc" },
    });
  }

  async addMilestone(companyId: string, userId: string, projectId: string, dto: CreateMilestoneDto) {
    await this.loadOwned(companyId, projectId);
    const milestone = await this.prisma.milestone.create({
      data: {
        companyId,
        projectId,
        title: dto.title,
        description: dto.description ?? "",
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      },
    });
    await this.auditService.record(companyId, userId, {
      action: "PROJECT_MILESTONE_ADDED",
      resourceType: "Milestone",
      resourceId: milestone.id,
      after: { title: milestone.title },
    });
    return milestone;
  }

  async updateMilestone(
    companyId: string,
    userId: string,
    projectId: string,
    milestoneId: string,
    dto: UpdateMilestoneDto,
  ) {
    await this.loadOwned(companyId, projectId);
    const milestone = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, companyId, projectId, deletedAt: null },
    });
    if (!milestone) throw new NotFoundException("Milestone not found");

    if (dto.status && !["pending", "completed"].includes(dto.status)) {
      throw new BadRequestException(`Invalid milestone status: ${dto.status}`);
    }

    const updated = await this.prisma.milestone.update({
      where: { id: milestoneId },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.dueDate !== undefined && {
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        }),
        ...(dto.status !== undefined && {
          status: dto.status,
          completedAt: dto.status === "completed" ? new Date() : null,
        }),
      },
    });

    await this.recomputeProgress(companyId, projectId).then((progress) =>
      this.prisma.project.update({ where: { id: projectId }, data: { progress } }),
    );

    await this.auditService.record(companyId, userId, {
      action: "PROJECT_MILESTONE_UPDATED",
      resourceType: "Milestone",
      resourceId: milestoneId,
      after: { status: updated.status, title: updated.title },
    });
    return updated;
  }

  async removeMilestone(companyId: string, userId: string, projectId: string, milestoneId: string) {
    await this.loadOwned(companyId, projectId);
    const milestone = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, companyId, projectId, deletedAt: null },
    });
    if (!milestone) throw new NotFoundException("Milestone not found");
    await this.prisma.milestone.update({
      where: { id: milestoneId },
      data: { deletedAt: new Date() },
    });
    await this.auditService.record(companyId, userId, {
      action: "PROJECT_MILESTONE_REMOVED",
      resourceType: "Milestone",
      resourceId: milestoneId,
    });
    return null;
  }

  // ---- Tasks & stats -----------------------------------------------------

  /** Tasks linked to the project via DepartmentTask.projectId (tenant-scoped). */
  async listTasks(companyId: string, projectId: string) {
    await this.loadOwned(companyId, projectId);
    return this.prisma.departmentTask.findMany({
      where: { companyId, projectId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        assigneeId: true,
        dueDate: true,
      },
    });
  }

  /**
   * A project's sprints are the sprints that carry its id. Nothing else: a
   * sprint planned in another project, or one attached to no project at all,
   * does not belong on this screen.
   */
  async listSprints(companyId: string, projectId: string) {
    await this.loadOwned(companyId, projectId);
    return this.prisma.sprint.findMany({
      where: { companyId, projectId, deletedAt: null },
      orderBy: { startDate: "desc" },
    });
  }

  async stats(companyId: string, projectId: string) {
    await this.loadOwned(companyId, projectId);
    const [totalTasks, doneTasks, totalMilestones, completedMilestones, membersCount] =
      await Promise.all([
        this.prisma.departmentTask.count({ where: { companyId, projectId, deletedAt: null } }),
        this.prisma.departmentTask.count({
          where: { companyId, projectId, deletedAt: null, status: "done" },
        }),
        this.prisma.milestone.count({ where: { companyId, projectId, deletedAt: null } }),
        this.prisma.milestone.count({
          where: { companyId, projectId, deletedAt: null, status: "completed" },
        }),
        this.prisma.projectMember.count({ where: { companyId, projectId } }),
      ]);

    return {
      progress: await this.recomputeProgress(companyId, projectId),
      totalTasks,
      doneTasks,
      totalMilestones,
      completedMilestones,
      membersCount,
    };
  }
}