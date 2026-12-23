import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsString, IsOptional, IsNumber } from "class-validator";
import { ActivitiesService } from "./activities.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateActivityBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsString()
  subject!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  entityType!: string;

  @IsString()
  entityId!: string;

  @IsOptional()
  occurredAt?: string | Date;

  @IsOptional()
  @IsNumber()
  durationMinutes?: number;
}

export class UpdateActivityBody {
  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  subject?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  entityId?: string;

  @IsOptional()
  occurredAt?: string | Date;

  @IsOptional()
  @IsNumber()
  durationMinutes?: number;
}

export class ReassignActivitiesBody {
  @IsString()
  fromType!: string;

  @IsString()
  fromId!: string;

  @IsString()
  toType!: string;

  @IsString()
  toId!: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
@ApiTags("CRM")
@ApiBearerAuth("bearer")
@Controller("crm/activities")
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

  @RequirePermission("crm.view")
  @ResponseMessage("Activities retrieved")
  async findAll(
    @Query("entityType") entityType?: string,
    @Query("entityId") entityId?: string,
    @CurrentUser() user?: any
  ) {
    const filter = entityType || entityId ? { entityType, entityId } : undefined;
    return this.activitiesService.findAll(user.companyId, filter);
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("crm.view")
  @ResponseMessage("Activity retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.activitiesService.findOne(id, user.companyId);
  }

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("crm.manage_tasks")
  @ResponseMessage("Activity created")
  async create(@Body() body: CreateActivityBody, @CurrentUser() user: any) {
    return this.activitiesService.create(body, user.companyId, user.userId);
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("crm.manage_tasks")
  @ResponseMessage("Activity updated")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateActivityBody,
    @CurrentUser() user: any
  ) {
    return this.activitiesService.update(id, body, user.companyId);
  }

  @Patch(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي patch (id)", description: ":id" })
@ApiOperation({ summary: "تعديل جزئي patch (id)", description: ":id" })

  @RequirePermission("crm.manage_tasks")
  @ResponseMessage("Activity updated")
  async patch(
    @Param("id") id: string,
    @Body() body: UpdateActivityBody,
    @CurrentUser() user: any
  ) {
    return this.activitiesService.update(id, body, user.companyId);
  }

  @Post("reassign")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء reassign (reassign)", description: "reassign" })
@ApiOperation({ summary: "إنشاء reassign (reassign)", description: "reassign" })

  @RequirePermission("crm.manage_tasks")
  @ResponseMessage("Activities reassigned")
  async reassign(
    @Body() body: ReassignActivitiesBody,
    @CurrentUser() user: any
  ) {
    return this.activitiesService.reassignEntityActivities(
      user.companyId,
      body.fromType,
      body.fromId,
      body.toType,
      body.toId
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

  @RequirePermission("crm.delete")
  @ResponseMessage("Activity deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    await this.activitiesService.remove(id, user.companyId);
    return { removed: true };
  }
}
