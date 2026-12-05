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
@Controller("hr")
export class WorkLocationsController {
  constructor(private readonly service: WorkLocationsService) {}

  @Get("work-locations")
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
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.get(user.companyId, id);
  }

  @Post("work-locations")
  @RequirePermission("people.manage_employees")
  async create(@Body() body: CreateWorkLocationBody, @CurrentUser() user: any) {
    return this.service.create(user.companyId, user.id, body);
  }

  @Put("work-locations/:id")
  @RequirePermission("people.manage_employees")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateWorkLocationBody,
    @CurrentUser() user: any,
  ) {
    return this.service.update(user.companyId, user.id, id, body);
  }

  @Delete("work-locations/:id")
  @RequirePermission("people.manage_employees")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.remove(user.companyId, user.id, id);
  }

  @Get("work-locations/:id/employees")
  @RequirePermission("people.view")
  async listEmployees(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.listEmployees(user.companyId, id);
  }

  @Post("work-locations/:id/employees/:employeeId")
  @RequirePermission("people.manage_employees")
  async assign(
    @Param("id") id: string,
    @Param("employeeId") employeeId: string,
    @CurrentUser() user: any,
  ) {
    return this.service.assignEmployee(user.companyId, user.id, id, employeeId);
  }

  @Delete("work-locations/:id/employees/:employeeId")
  @RequirePermission("people.manage_employees")
  async unassign(
    @Param("id") id: string,
    @Param("employeeId") employeeId: string,
    @CurrentUser() user: any,
  ) {
    return this.service.removeAssignment(user.companyId, user.id, id, employeeId);
  }

  @Get("employees/:employeeId/work-config")
  @RequirePermission("people.view")
  async getWorkConfig(@Param("employeeId") employeeId: string, @CurrentUser() user: any) {
    return this.service.getEmployeeWorkConfig(user.companyId, employeeId);
  }

  @Put("employees/:employeeId/work-config")
  @RequirePermission("people.manage_employees")
  async updateWorkConfig(
    @Param("employeeId") employeeId: string,
    @Body() body: UpdateEmployeeWorkConfigBody,
    @CurrentUser() user: any,
  ) {
    return this.service.updateEmployeeWorkConfig(user.companyId, user.id, employeeId, body);
  }
}