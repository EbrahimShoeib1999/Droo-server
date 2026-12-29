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
} from "class-validator";
import { AttendanceCheckMode } from "@prisma/client";
import { WorkLocationsService } from "./work-locations.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";

export class CreateWorkLocationBody {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsNumber()
  lat!: number;

  @IsNumber()
  lng!: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  radiusMeters?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  geofenceEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  requireGps?: boolean;
}

export class UpdateWorkLocationBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  radiusMeters?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  geofenceEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  requireGps?: boolean;
}

export class UpdateEmployeeWorkConfigBody {
  @IsOptional()
  @IsEnum(AttendanceCheckMode)
  attendanceCheckMode?: AttendanceCheckMode;

  @IsOptional()
  @IsBoolean()
  allowRemoteTimer?: boolean;

  @IsOptional()
  @IsString()
  workType?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  workLocationIds?: string[];
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr")
export class WorkLocationsController {
  constructor(private readonly service: WorkLocationsService) {}

  @Get("work-locations")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (work-locations)", description: "work-locations" })
@ApiOperation({ summary: "عرض list (work-locations)", description: "work-locations" })

  @RequirePermission("people.view")
  async list(
    @CurrentUser() user: any,
    @Query("search") search?: string,
    @Query("isActive") isActive?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.list(user.companyId, {
      search,
      isActive: isActive === undefined ? undefined : isActive === "true",
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("work-locations/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (work-locations/:id)", description: "work-locations/:id" })
@ApiOperation({ summary: "عرض find One (work-locations/:id)", description: "work-locations/:id" })

  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.get(user.companyId, id);
  }

  @Post("work-locations")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (work-locations)", description: "work-locations" })
@ApiOperation({ summary: "إنشاء create (work-locations)", description: "work-locations" })

  @RequirePermission("people.manage_employees")
  async create(@Body() body: CreateWorkLocationBody, @CurrentUser() user: any) {
    return this.service.create(user.companyId, user.id, body);
  }

  @Put("work-locations/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (work-locations/:id)", description: "work-locations/:id" })
@ApiOperation({ summary: "تعديل update (work-locations/:id)", description: "work-locations/:id" })

  @RequirePermission("people.manage_employees")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateWorkLocationBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.service.update(user.companyId, user.id, id, body, access);
  }

  @Delete("work-locations/:id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (work-locations/:id)", description: "work-locations/:id" })
@ApiOperation({ summary: "حذف remove (work-locations/:id)", description: "work-locations/:id" })

  @RequirePermission("people.manage_employees")
  async remove(@Param("id") id: string, @CurrentUser() user: any, @Access() access?: AccessContext) {
    return this.service.remove(user.companyId, user.id, id, access);
  }

  @Get("work-locations/:id/employees")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Employees (work-locations/:id/employees)", description: "work-locations/:id/employees" })
@ApiOperation({ summary: "عرض list Employees (work-locations/:id/employees)", description: "work-locations/:id/employees" })

  @RequirePermission("people.view")
  async listEmployees(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.listEmployees(user.companyId, id);
  }

  @Post("work-locations/:id/employees/:employeeId")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء assign (work-locations/:id/employees/:employeeId)", description: "work-locations/:id/employees/:employeeId" })
@ApiOperation({ summary: "إنشاء assign (work-locations/:id/employees/:employeeId)", description: "work-locations/:id/employees/:employeeId" })

  @RequirePermission("people.manage_employees")
  async assign(
    @Param("id") id: string,
    @Param("employeeId") employeeId: string,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.service.assignEmployee(user.companyId, user.id, id, employeeId, access);
  }

  @Delete("work-locations/:id/employees/:employeeId")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف unassign (work-locations/:id/employees/:employeeId)", description: "work-locations/:id/employees/:employeeId" })
@ApiOperation({ summary: "حذف unassign (work-locations/:id/employees/:employeeId)", description: "work-locations/:id/employees/:employeeId" })

  @RequirePermission("people.manage_employees")
  async unassign(
    @Param("id") id: string,
    @Param("employeeId") employeeId: string,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.service.removeAssignment(user.companyId, user.id, id, employeeId, access);
  }

  @Get("employees/:employeeId/work-config")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Work Config (employees/:employeeId/work-config)", description: "employees/:employeeId/work-config" })
@ApiOperation({ summary: "عرض get Work Config (employees/:employeeId/work-config)", description: "employees/:employeeId/work-config" })

  @RequirePermission("people.view")
  async getWorkConfig(@Param("employeeId") employeeId: string, @CurrentUser() user: any) {
    return this.service.getEmployeeWorkConfig(user.companyId, employeeId);
  }

  @Put("employees/:employeeId/work-config")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update Work Config (employees/:employeeId/work-config)", description: "employees/:employeeId/work-config" })
@ApiOperation({ summary: "تعديل update Work Config (employees/:employeeId/work-config)", description: "employees/:employeeId/work-config" })

  @RequirePermission("people.manage_employees")
  async updateWorkConfig(
    @Param("employeeId") employeeId: string,
    @Body() body: UpdateEmployeeWorkConfigBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.service.updateEmployeeWorkConfig(user.companyId, user.id, employeeId, body, access);
  }
}
