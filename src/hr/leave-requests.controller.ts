import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  Query,
  ForbiddenException,
} from "@nestjs/common";
import { IsEnum, IsString, IsOptional } from "class-validator";
import { LeaveStatus, LeaveType } from "@prisma/client";
import { LeaveRequestsService } from "./leave-requests.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class CreateLeaveRequestBody {
  @IsString()
  employeeId!: string;

  @IsString()
  companyId!: string;

  @IsEnum(LeaveType)
  type!: string;

  @IsOptional()
  startDate?: Date;

  @IsOptional()
  endDate?: Date;

  @IsString()
  reason!: string;
}

export class UpdateLeaveRequestBody {
  @IsOptional()
  @IsEnum(LeaveStatus)
  status?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/leave-requests")
export class LeaveRequestsController {
  constructor(private readonly leaveRequestsService: LeaveRequestsService) {}

  @Post()
  @RequirePermission("people.view")
  async create(@Body() body: CreateLeaveRequestBody, @CurrentUser() user: any) {
    const leaveRequest = await this.leaveRequestsService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user,
    );
    return leaveRequest;
  }

  @Get()
  @RequirePermission("people.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
    @Query("status") status?: string,
  ) {
    const canApprove = user?.permissions?.includes("people.approve_leave");
    let effectiveEmployeeId = employeeId;
    if (!canApprove) {
      const callerEmployee = await this.leaveRequestsService.findEmployeeByUserId(
        user.userId || user.id,
        user.companyId,
      );
      if (!callerEmployee) {
        return [];
      }
      if (employeeId && employeeId !== callerEmployee.id) {
        throw new ForbiddenException("Cannot view another employee's leave requests");
      }
      effectiveEmployeeId = callerEmployee.id;
    }
    const requests = await this.leaveRequestsService.findAll(user.companyId, effectiveEmployeeId, status);
    return requests;
  }

  @Get(":id")
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    const canApprove = user?.permissions?.includes("people.approve_leave");
    const leaveRequest = await this.leaveRequestsService.findOne(id, user.companyId);
    const currentUserId = user.userId || user.id;
    if (!canApprove && leaveRequest.employee?.userId !== currentUserId) {
      throw new ForbiddenException("Cannot view another employee's leave request");
    }
    return leaveRequest;
  }

  @Put(":id")
  @RequirePermission("people.approve_leave")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateLeaveRequestBody,
    @CurrentUser() user: any,
  ) {
    const leaveRequest = await this.leaveRequestsService.update(
      id,
      body,
      user.userId || user.id,
      user.companyId,
    );
    return leaveRequest;
  }
}
