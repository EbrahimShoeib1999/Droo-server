import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
  Query,
  ForbiddenException,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsEnum, IsString, IsOptional } from "class-validator";
import { LeaveStatus, LeaveType } from "@prisma/client";
import { LeaveRequestsService } from "./leave-requests.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";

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
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/leave-requests")
export class LeaveRequestsController {
  constructor(private readonly leaveRequestsService: LeaveRequestsService) {}

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("people.view")
  async create(@Body() body: CreateLeaveRequestBody, @CurrentUser() user: any, @Access() access?: AccessContext) {
    const leaveRequest = await this.leaveRequestsService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user,
      access,
    );
    return leaveRequest;
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

  @RequirePermission("people.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
    @Query("status") status?: string,
    @Access() access?: AccessContext,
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
    const requests = await this.leaveRequestsService.findAll(user.companyId, effectiveEmployeeId, status, access);
    return requests;
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any, @Access() access?: AccessContext) {
    const canApprove = user?.permissions?.includes("people.approve_leave");
    const leaveRequest = await this.leaveRequestsService.findOne(id, user.companyId, access);
    const currentUserId = user.userId || user.id;
    if (!canApprove && leaveRequest.employee?.userId !== currentUserId) {
      throw new ForbiddenException("Cannot view another employee's leave request");
    }
    return leaveRequest;
  }

  @Post(":id/cancel")
  @HttpCode(200)
  @RequirePermission("people.view")
  async cancelMine(@Param("id") id: string, @CurrentUser() user: any) {
    return this.leaveRequestsService.cancelMine(id, user.userId || user.id, user.companyId);
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("people.approve_leave")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateLeaveRequestBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    const leaveRequest = await this.leaveRequestsService.update(
      id,
      body,
      user.userId || user.id,
      user.companyId,
      access,
    );
    return leaveRequest;
  }
}
