import { Body, Controller, Get, Put, Query, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsNumber, IsOptional, IsString } from "class-validator";
import { AttendanceService } from "./attendance.service.js";
import { LEAVE_READERS, readableEmployee } from "./own-records.js";
import { LeaveEntitlementsService } from "./leave-entitlements.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class UpsertLeavePolicyBody {
  @IsString()
  leaveType!: string;

  /** Days; send null for a leave type that is not capped by a balance. */
  @IsOptional()
  @IsNumber()
  annualDays!: number | null;

  /** Limits the policy to one country; leave out for the company default. */
  @IsOptional()
  @IsString()
  countryKey?: string;
}

export class UpsertEntitlementBody {
  @IsString()
  employeeId!: string;

  @IsString()
  leaveType!: string;

  @IsOptional()
  @IsNumber()
  annualDays!: number | null;
}

/**
 * Leave entitlements: the company default per leave type, and the per-employee
 * override. These are what a new year's balance row is created from.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/leave-entitlements")
export class LeaveEntitlementsController {
  constructor(
    private readonly entitlements: LeaveEntitlementsService,
    private readonly attendance: AttendanceService,
  ) {}

  @Get("policies")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض policies (policies)", description: "policies" })
@ApiOperation({ summary: "عرض policies (policies)", description: "policies" })

  @RequirePermission("people.view")
  async policies(@CurrentUser() user: any) {
    return this.entitlements.listPolicies(user.companyId);
  }

  @Get("country-policies")
  @ApiOperation({ summary: "Leave policies that differ by country" })
  @RequirePermission("people.view")
  async countryPolicies(@CurrentUser() user: any) {
    return this.entitlements.listCountryPolicies(user.companyId);
  }

  @Put("policies")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل set Policy (policies)", description: "policies" })
@ApiOperation({ summary: "تعديل set Policy (policies)", description: "policies" })

  @RequirePermission("people.manage_employees")
  async setPolicy(@Body() body: UpsertLeavePolicyBody, @CurrentUser() user: any) {
    return this.entitlements.upsertPolicy(user.companyId, user.userId || user.id, body);
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("people.view")
  async list(@CurrentUser() user: any, @Query("employeeId") employeeId?: string) {
    const scope = await readableEmployee(user, LEAVE_READERS, this.attendance, employeeId);
    if (!scope) return [];
    return this.entitlements.listEntitlements(user.companyId, scope.employeeId);
  }

  @Put()
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل set Entitlement (العامة)" })
@ApiOperation({ summary: "تعديل set Entitlement (العامة)" })

  @RequirePermission("people.manage_employees")
  async setEntitlement(@Body() body: UpsertEntitlementBody, @CurrentUser() user: any) {
    return this.entitlements.upsertEntitlement(user.companyId, user.userId || user.id, body);
  }
}
