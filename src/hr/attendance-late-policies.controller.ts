import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsBoolean, IsOptional, IsString, IsInt, Min } from "class-validator";
import { AttendanceLatePoliciesService } from "./attendance-late-policies.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class UpsertLatePolicyBody {
  @IsOptional()
  @IsString()
  branchId?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  standardStartTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  gracePeriodMinutes?: number;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  effectiveFrom?: Date;

  @IsOptional()
  @IsString()
  effectiveTo?: Date | null;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/attendance-late-policies")
export class AttendanceLatePoliciesController {
  constructor(private readonly service: AttendanceLatePoliciesService) {}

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
  async upsert(@Body() body: UpsertLatePolicyBody, @CurrentUser() user: any) {
    return this.service.upsert({ ...body, companyId: user.companyId }, user.companyId);
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("people.view")
  async list(@CurrentUser() user: any) {
    return this.service.list(user.companyId);
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.findOne(id, user.companyId);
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
  async replace(@Param("id") id: string, @Body() body: UpsertLatePolicyBody, @CurrentUser() user: any) {
    return this.service.upsert({ ...body, companyId: user.companyId }, user.companyId);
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
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.remove(id, user.companyId);
  }
}