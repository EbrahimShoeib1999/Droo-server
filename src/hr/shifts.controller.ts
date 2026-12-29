import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ShiftsService } from "./shifts.service.js";

export class CreateShiftBody {
  @IsString()
  name!: string;

  @IsString()
  startTime!: string;

  @IsString()
  endTime!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  graceMinutes?: number;

  @IsOptional()
  @IsArray()
  workDays?: number[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateShiftBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  graceMinutes?: number;

  @IsOptional()
  @IsArray()
  workDays?: number[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AssignShiftBody {
  @IsString()
  employeeId!: string;

  @IsString()
  shiftId!: string;

  @IsOptional()
  @IsString()
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  effectiveTo?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr")
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get("shifts")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (shifts)", description: "shifts" })
@ApiOperation({ summary: "عرض list (shifts)", description: "shifts" })

  @RequirePermission("people.view")
  @ResponseMessage("Shifts listed")
  async list(@CurrentUser() user: any) {
    return this.shifts.list(user.companyId);
  }

  @Post("shifts")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (shifts)", description: "shifts" })
@ApiOperation({ summary: "إنشاء create (shifts)", description: "shifts" })

  @RequirePermission("people.manage_schedules")
  @ResponseMessage("Shift created")
  async create(@Body() body: CreateShiftBody, @CurrentUser() user: any) {
    return this.shifts.create(user.companyId, body, user.id ?? user.userId);
  }

  @Patch("shifts/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي update (shifts/:id)", description: "shifts/:id" })
@ApiOperation({ summary: "تعديل جزئي update (shifts/:id)", description: "shifts/:id" })

  @RequirePermission("people.manage_schedules")
  @ResponseMessage("Shift updated")
  async update(@Param("id") id: string, @Body() body: UpdateShiftBody, @CurrentUser() user: any, @Access() access?: AccessContext) {
    return this.shifts.update(user.companyId, id, body, user.id ?? user.userId, access);
  }

  @Get("shift-assignments")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض assignments (shift-assignments)", description: "shift-assignments" })
@ApiOperation({ summary: "عرض assignments (shift-assignments)", description: "shift-assignments" })

  @RequirePermission("people.view")
  @ResponseMessage("Shift assignments listed")
  async assignments(@CurrentUser() user: any, @Query("employeeId") employeeId?: string) {
    return this.shifts.listAssignments(user.companyId, employeeId);
  }

  @Post("shift-assignments")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء assign (shift-assignments)", description: "shift-assignments" })
@ApiOperation({ summary: "إنشاء assign (shift-assignments)", description: "shift-assignments" })

  @RequirePermission("people.manage_schedules")
  @ResponseMessage("Shift assigned")
  async assign(@Body() body: AssignShiftBody, @CurrentUser() user: any, @Access() access?: AccessContext) {
    return this.shifts.assign(user.companyId, body, user.id ?? user.userId, access);
  }
}
