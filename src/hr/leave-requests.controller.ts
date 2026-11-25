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
import { IsString, IsOptional } from "class-validator";
import { LeaveRequestsService } from "./leave-requests.service";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { EntitlementGuard } from "../entitlements/entitlement.guard";
import { RequireModule } from "../entitlements/require-module.decorator";
import { RequirePermission } from "../auth/decorators/require-permission.decorator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";

export class CreateLeaveRequestBody {
  @IsString()
  employeeId!: string;

  @IsString()
  companyId!: string;

  @IsString()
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
  @IsString()
  status?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr")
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
    return { data: leaveRequest, message: "Leave request created" };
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
        return { data: [], message: "Leave requests listed" };
      }
      if (employeeId && employeeId !== callerEmployee.id) {
        throw new ForbiddenException("Cannot view another employee's leave requests");
      }
      effectiveEmployeeId = callerEmployee.id;
    }
    const requests = await this.leaveRequestsService.findAll(user.companyId, effectiveEmployeeId, status);
    return { data: requests, message: "Leave requests listed" };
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
    return { data: leaveRequest, message: "Leave request retrieved" };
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
    return { data: leaveRequest, message: "Leave request updated" };
  }
}
