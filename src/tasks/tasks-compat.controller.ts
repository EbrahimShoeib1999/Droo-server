import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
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
  @ResponseMessage("Sprint fetched")
  async getSprint(@Param("id") id: string, @CurrentUser() user: any) {
    const sprint = await this.prisma.sprint.findFirst({
      where: { id, companyId: user.companyId, deletedAt: null },
    });
    if (!sprint) throw new NotFoundException("Sprint not found");
    return sprint;
  }

  @Get("tasks/:id/time-logs")
  @ResponseMessage("Time logs listed")
  async listTimeLogs(@Param("id") id: string, @CurrentUser() user: any) {
    return this.prisma.taskTimeLog.findMany({
      where: { taskId: id, companyId: user.companyId },
      orderBy: { date: "desc" },
    });
  }

  @Post("tasks/:id/time-logs")
  @ResponseMessage("Time log created")
  async createTimeLog(
    @Param("id") id: string,
    @Body() dto: CreateTimeLogDto,
    @CurrentUser() user: any,
  ) {
    return this.tasks.createTimeLog(user.companyId, user.id ?? user.userId, id, dto);
  }

  @Get("tasks/:id/subtasks")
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
