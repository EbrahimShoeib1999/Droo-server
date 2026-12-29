import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsInt, IsNumber, IsOptional, IsString, Min, Max } from "class-validator";
import { AttendanceService } from "./attendance.service.js";
import { callerUserId, holdsAny, LEAVE_READERS, readableEmployee } from "./own-records.js";
import { LeaveBalancesService } from "./leave-balances.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";

export class UpsertLeaveBalanceBody {
  @IsString()
  employeeId!: string;

  @IsString()
  companyId!: string;

  @IsString()
  leaveType!: string;

  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @IsNumber()
  allocated!: number;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/leave-balances")
export class LeaveBalancesController {
  constructor(
    private readonly leaveBalancesService: LeaveBalancesService,
    private readonly attendance: AttendanceService,
  ) {}

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء upsert (العامة)" })
@ApiOperation({ summary: "إنشاء upsert (العامة)" })

  @RequirePermission("people.manage_employees")
  async upsert(
    @Body() body: UpsertLeaveBalanceBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.leaveBalancesService.upsert(
      { ...body, companyId: user.companyId },
      user.companyId,
      access,
    );
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("people.view")
  async list(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
    @Query("year") year?: string,
    @Access() access?: AccessContext,
  ) {
    const parsedYear = year ? parseInt(year, 10) : undefined;
    const scope = await readableEmployee(user, LEAVE_READERS, this.attendance, employeeId);
    if (!scope) return [];
    return this.leaveBalancesService.list(user.companyId, scope.employeeId, parsedYear, access);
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
    const balance = await this.leaveBalancesService.findOne(id, user.companyId, access);
    if (!holdsAny(user, ...LEAVE_READERS) && balance.employee?.userId !== callerUserId(user)) {
      throw new NotFoundException("Leave balance not found");
    }
    return balance;
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل replace (id)", description: ":id" })
@ApiOperation({ summary: "تعديل replace (id)", description: ":id" })

  @RequirePermission("people.manage_employees")
  async replace(
    @Param("id") id: string,
    @Body() body: UpsertLeaveBalanceBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    // Replace is modelled as upsert keyed by (employee, type, year); the id is
    // accepted for REST symmetry but the natural key drives persistence.
    return this.leaveBalancesService.upsert(
      { ...body, companyId: user.companyId },
      user.companyId,
      access,
    );
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

  @RequirePermission("people.manage_employees")
  async remove(
    @Param("id") id: string,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.leaveBalancesService.remove(id, user.companyId, access);
  }
}