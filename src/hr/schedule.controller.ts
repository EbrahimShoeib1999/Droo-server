import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { ScheduleMode, ThresholdMode, ThresholdActionKind } from "@prisma/client";
import { ScheduleTemplatesService, ScheduleAssignmentsService } from "./schedule.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateScheduleTemplateBody {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(ScheduleMode)
  mode!: ScheduleMode;

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  @Min(0, { each: true })
  workingDays?: number[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  breakMinutes?: number;

  @IsOptional()
  @IsBoolean()
  breakCountsAsWork?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  graceMinutes?: number;

  @IsOptional()
  @IsNumber()
  requiredDailyMinutes?: number | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  flexibleStartWindow?: string[];

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  overtimeEnabled?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  overtimeAfterWorkMinutes?: number;

  @IsOptional()
  @IsString()
  effectiveFrom?: string | null;

  @IsOptional()
  @IsString()
  effectiveTo?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateScheduleTemplateBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(ScheduleMode)
  mode?: ScheduleMode;

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  @Min(0, { each: true })
  workingDays?: number[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  breakMinutes?: number;

  @IsOptional()
  @IsBoolean()
  breakCountsAsWork?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  graceMinutes?: number;

  @IsOptional()
  @IsNumber()
  requiredDailyMinutes?: number | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  flexibleStartWindow?: string[];

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  overtimeEnabled?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  overtimeAfterWorkMinutes?: number;

  @IsOptional()
  @IsString()
  effectiveFrom?: string | null;

  @IsOptional()
  @IsString()
  effectiveTo?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SetScheduleActiveBody {
  @IsBoolean()
  isActive!: boolean;

  @IsString()
  reason!: string;
}

export class OverrideScheduleValuesBody {
  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  @Min(0, { each: true })
  workingDays?: number[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  breakMinutes?: number;

  @IsOptional()
  @IsBoolean()
  breakCountsAsWork?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  graceMinutes?: number;

  @IsOptional()
  @IsNumber()
  requiredDailyMinutes?: number | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  flexibleStartWindow?: string[];

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  overtimeEnabled?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  overtimeAfterWorkMinutes?: number;
}

export class CreateScheduleAssignmentBody {
  @IsEnum(["employee", "group"])
  scope!: "employee" | "group";

  @IsOptional()
  @IsString()
  employeeId?: string | null;

  @IsOptional()
  @IsString()
  department?: string | null;

  @IsString()
  templateId!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => OverrideScheduleValuesBody)
  overrides?: OverrideScheduleValuesBody;

  @IsString()
  effectiveFrom!: string;

  @IsOptional()
  @IsString()
  effectiveTo?: string | null;

  @IsOptional()
  @IsString()
  reason?: string | null;
}

export class UpdateScheduleAssignmentBody {
  @IsOptional()
  @ValidateNested()
  @Type(() => OverrideScheduleValuesBody)
  overrides?: OverrideScheduleValuesBody;

  @IsOptional()
  @IsString()
  effectiveTo?: string | null;

  @IsString()
  reason!: string;
}

export class DeactivateAssignmentBody {
  @IsString()
  reason!: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/schedules")
export class SchedulesController {
  constructor(
    private readonly templates: ScheduleTemplatesService,
    private readonly assignments: ScheduleAssignmentsService,
  ) {}

  // ==================== Templates ====================

  @Post("templates/seed")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء seed Defaults (templates/seed)", description: "templates/seed" })
@ApiOperation({ summary: "إنشاء seed Defaults (templates/seed)", description: "templates/seed" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Default templates seeded")
  async seedDefaults(@CurrentUser() user: any) {
    return this.templates.ensureDefaultTemplates(user.companyId, user.id);
  }

  @Get("templates")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Templates (templates)", description: "templates" })
@ApiOperation({ summary: "عرض list Templates (templates)", description: "templates" })

  @RequirePermission("people.view")
  async listTemplates(@CurrentUser() user: any) {
    return this.templates.list(user.companyId);
  }

  @Get("templates/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Template (templates/:id)", description: "templates/:id" })
@ApiOperation({ summary: "عرض get Template (templates/:id)", description: "templates/:id" })

  @RequirePermission("people.view")
  async getTemplate(@Param("id") id: string, @CurrentUser() user: any) {
    return this.templates.get(user.companyId, id);
  }

  @Post("templates")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Template (templates)", description: "templates" })
@ApiOperation({ summary: "إنشاء create Template (templates)", description: "templates" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule template created")
  async createTemplate(@Body() body: CreateScheduleTemplateBody, @CurrentUser() user: any) {
    return this.templates.create(user.companyId, user.id, body);
  }

  @Put("templates/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update Template (templates/:id)", description: "templates/:id" })
@ApiOperation({ summary: "تعديل update Template (templates/:id)", description: "templates/:id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule template updated")
  async updateTemplate(
    @Param("id") id: string,
    @Body() body: UpdateScheduleTemplateBody,
    @Query("reason") reason: string,
    @CurrentUser() user: any,
  ) {
    return this.templates.update(user.companyId, user.id, id, body, reason || "—");
  }

  @Put("templates/:id/active")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل set Template Active (templates/:id/active)", description: "templates/:id/active" })
@ApiOperation({ summary: "تعديل set Template Active (templates/:id/active)", description: "templates/:id/active" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule template status updated")
  async setTemplateActive(
    @Param("id") id: string,
    @Body() body: SetScheduleActiveBody,
    @CurrentUser() user: any,
  ) {
    return this.templates.setActive(user.companyId, user.id, id, body.isActive, body.reason);
  }

  // ==================== Assignments ====================

  @Get("assignments")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Assignments (assignments)", description: "assignments" })
@ApiOperation({ summary: "عرض list Assignments (assignments)", description: "assignments" })

  @RequirePermission("people.view")
  async listAssignments(@CurrentUser() user: any) {
    return this.assignments.list(user.companyId);
  }

  @Get("assignments/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Assignment (assignments/:id)", description: "assignments/:id" })
@ApiOperation({ summary: "عرض get Assignment (assignments/:id)", description: "assignments/:id" })

  @RequirePermission("people.view")
  async getAssignment(@Param("id") id: string, @CurrentUser() user: any) {
    return this.assignments.get(user.companyId, id);
  }

  @Post("assignments")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Assignment (assignments)", description: "assignments" })
@ApiOperation({ summary: "إنشاء create Assignment (assignments)", description: "assignments" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule assignment created")
  async createAssignment(@Body() body: CreateScheduleAssignmentBody, @CurrentUser() user: any, @Access() access?: AccessContext) {
    return this.assignments.create(user.companyId, user.id, body, access);
  }

  @Put("assignments/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update Assignment (assignments/:id)", description: "assignments/:id" })
@ApiOperation({ summary: "تعديل update Assignment (assignments/:id)", description: "assignments/:id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule assignment updated")
  async updateAssignment(
    @Param("id") id: string,
    @Body() body: UpdateScheduleAssignmentBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.assignments.update(user.companyId, user.id, id, body, access);
  }

  @Post("assignments/:id/deactivate")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء deactivate Assignment (assignments/:id/deactivate)", description: "assignments/:id/deactivate" })
@ApiOperation({ summary: "إنشاء deactivate Assignment (assignments/:id/deactivate)", description: "assignments/:id/deactivate" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Schedule assignment deactivated")
  async deactivateAssignment(
    @Param("id") id: string,
    @Body() body: DeactivateAssignmentBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.assignments.deactivate(user.companyId, user.id, id, body.reason, access);
  }

  @Get("assignments/resolve/:employeeId")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض resolve Assignment (assignments/resolve/:employeeId)", description: "assignments/resolve/:employeeId" })
@ApiOperation({ summary: "عرض resolve Assignment (assignments/resolve/:employeeId)", description: "assignments/resolve/:employeeId" })

  @RequirePermission("people.view")
  async resolveAssignment(
    @Param("employeeId") employeeId: string,
    @Query("department") department: string | undefined,
    @Query("date") date: string,
    @CurrentUser() user: any,
  ) {
    return this.assignments.resolveAssignment(user.companyId, employeeId, department, date);
  }
}
