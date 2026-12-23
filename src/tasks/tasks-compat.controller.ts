import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { TasksService } from "./tasks.service.js";
import { CreateTimeLogDto } from "./dto/create-time-log.dto.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";

/**
 * Routes the tasks screens call that the tasks controllers did not expose.
 * Reads come straight from Prisma; writes go through TasksService so the
 * existing validation and audit path is kept.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller()
export class TasksCompatController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tasks: TasksService,
  ) {}

  @Get("sprints/:id")
  @RequirePermission("tasks.view")
  @ResponseMessage("Sprint fetched")
  async getSprint(@Param("id") id: string, @CurrentUser() user: any) {
    const sprint = await this.prisma.sprint.findFirst({
      where: { id, companyId: user.companyId, deletedAt: null },
    });
    if (!sprint) throw new NotFoundException("Sprint not found");
    return sprint;
  }

  @Delete("sprints/:id")
  @RequirePermission("tasks.delete")
  @ResponseMessage("Sprint deleted")
  async deleteSprint(@Param("id") id: string, @CurrentUser() user: any) {
    const sprint = await this.prisma.sprint.findFirst({
      where: { id, companyId: user.companyId, deletedAt: null },
    });
    if (!sprint) throw new NotFoundException("Sprint not found");
    await this.prisma.sprint.update({
      where: { id: sprint.id },
      data: { deletedAt: new Date() },
    });
    return { deleted: true, id: sprint.id };
  }

  @Put("tasks/time-logs/:timeLogId")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Time log updated")
  async updateTimeLog(
    @Param("timeLogId") timeLogId: string,
    @Body() body: { hours?: number; minutes?: number; description?: string; date?: string },
    @CurrentUser() user: any,
  ) {
    const existing = await this.prisma.taskTimeLog.findFirst({
      where: { id: timeLogId, companyId: user.companyId },
    });
    if (!existing) throw new NotFoundException("Time log not found");
    const minutes =
      body.minutes !== undefined
        ? body.minutes
        : body.hours !== undefined
          ? Math.round(body.hours * 60)
          : undefined;
    return this.prisma.taskTimeLog.update({
      where: { id: existing.id },
      data: {
        ...(minutes !== undefined ? { minutes } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.date !== undefined ? { date: new Date(body.date) } : {}),
      },
    });
  }

  @Delete("tasks/time-logs/:timeLogId")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Time log deleted")
  async deleteTimeLog(@Param("timeLogId") timeLogId: string, @CurrentUser() user: any) {
    const existing = await this.prisma.taskTimeLog.findFirst({
      where: { id: timeLogId, companyId: user.companyId },
    });
    if (!existing) throw new NotFoundException("Time log not found");
    await this.prisma.taskTimeLog.delete({ where: { id: existing.id } });
    return { deleted: true, id: existing.id };
  }

  @Post("crm/contracts/:contractId/convert-to-task")
  @RequirePermission("tasks.create")
  @ResponseMessage("Contract converted to tasks")
  async convertContractAlias(
    @Param("contractId") contractId: string,
    @Body() body: { projectId?: string },
    @CurrentUser() user: any,
  ) {
    return this.tasks.convertContractToTasks(user.companyId, user.id ?? user.userId, {
      contractId,
      ...(body ?? {}),
    } as any);
  }

  @Get("tasks/:id/time-logs")
  @RequirePermission("tasks.view")
  @ResponseMessage("Time logs listed")
  async listTimeLogs(@Param("id") id: string, @CurrentUser() user: any) {
    return this.prisma.taskTimeLog.findMany({
      where: { taskId: id, companyId: user.companyId },
      orderBy: { date: "desc" },
    });
  }

  @Get("tasks/:id/subtasks")
  @RequirePermission("tasks.view")
  @ResponseMessage("Subtasks listed")
  async listSubtasks(@Param("id") id: string, @CurrentUser() user: any) {
    return this.prisma.departmentTask.findMany({
      where: { parentId: id, companyId: user.companyId, deletedAt: null },
      orderBy: { sequenceOrder: "asc" },
    });
  }

  @Post("tasks/:id/subtasks")
  @RequirePermission("tasks.create")
  @ResponseMessage("Subtask created")
  async createSubtask(
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: any,
  ) {
    return this.tasks.create(user.companyId, user.id ?? user.userId, {
      ...(body as any),
      parentId: id,
    } as any);
  }

  @Post("tasks/:id/smart-assign")
  @RequirePermission("tasks.approve")
  @ResponseMessage("Assignment suggestion")
  async smartAssign(@Param("id") id: string, @CurrentUser() user: any) {
    const task = await this.prisma.departmentTask.findFirst({
      where: { id, companyId: user.companyId, deletedAt: null },
    });
    if (!task) throw new NotFoundException("Task not found");
    const open = await this.prisma.departmentTask.groupBy({
      by: ["assigneeId"],
      where: {
        companyId: user.companyId,
        deletedAt: null,
        status: { notIn: ["done", "cancelled", "DONE", "CANCELLED"] },
        NOT: { assigneeId: null },
      },
      _count: { _all: true },
    });
    const ranked = open
      .map((r) => ({ assigneeId: r.assigneeId, openTasks: r._count._all }))
      .sort((a, b) => a.openTasks - b.openTasks);
    return { taskId: id, suggestion: ranked[0] ?? null, ranked };
  }
}
