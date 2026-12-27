import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { IsBoolean, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { TimeTrackingService } from "./time-tracking.service.js";

export class StartTimerBody {
  @IsString()
  taskId!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  stopPrevious?: boolean;
}

export class StopTimerBody {
  @IsOptional()
  @IsString()
  id?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller("time-tracking")
export class TimeTrackingController {
  constructor(private readonly timeTracking: TimeTrackingService) {}

  @Post("start")
  // Logging time is work, not reading: a viewer cannot start a timer.
  @RequirePermission("tasks.edit")
  @ResponseMessage("Timer started")
  async start(@CurrentUser() user: any, @Body() body: StartTimerBody) {
    return this.timeTracking.start(user.companyId, user.id ?? user.userId, body);
  }

  @Post("stop")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Timer stopped")
  async stop(@CurrentUser() user: any, @Body() body: StopTimerBody) {
    return this.timeTracking.stop(user.companyId, user.id ?? user.userId, body ?? {});
  }

  @Get("running")
  @RequirePermission("tasks.view")
  async running(@CurrentUser() user: any) {
    return this.timeTracking.running(user.companyId, user.id ?? user.userId);
  }

  @Get("logs")
  @RequirePermission("tasks.view")
  async logs(
    @CurrentUser() user: any,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("projectId") projectId?: string,
    @Query("taskId") taskId?: string,
    @Query("userId") userId?: string,
    @Query("limit") limit?: string,
  ) {
    return this.timeTracking.logs(user.companyId, {
      from,
      to,
      projectId,
      taskId,
      userId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get("summary")
  @RequirePermission("tasks.view")
  async summary(
    @CurrentUser() user: any,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("projectId") projectId?: string,
    @Query("taskId") taskId?: string,
    @Query("userId") userId?: string,
  ) {
    return this.timeTracking.summary(user.companyId, { from, to, projectId, taskId, userId });
  }

  @Get("tasks/:taskId/total")
  @RequirePermission("tasks.view")
  async taskTotal(@CurrentUser() user: any, @Param("taskId") taskId: string) {
    return this.timeTracking.taskTotals(user.companyId, taskId);
  }

  @Delete("logs/:id")
  // The handler still decides whether this person may delete someone else's
  // log; the guard only keeps read-only roles out of the write path.
  @RequirePermission("tasks.edit")
  @ResponseMessage("Time log deleted")
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    const isManager =
      Array.isArray(user.permissions) &&
      (user.permissions.includes("tasks.approve") || user.permissions.includes("projects.manage"));
    return this.timeTracking.remove(user.companyId, user.id ?? user.userId, id, isManager);
  }
}
