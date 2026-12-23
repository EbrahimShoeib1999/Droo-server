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

import { IsString, IsOptional } from "class-validator";
import { CrmTasksService } from "./crm-tasks.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateCrmTaskBody {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  taskType?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  priority?: string;

  @IsOptional()
  dueDate?: string | Date;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsString()
  entityId!: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  tags?: string[];
}

export class UpdateCrmTaskBody {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  taskType?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  priority?: string;

  @IsOptional()
  dueDate?: string | Date;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  entityId?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  tags?: string[];
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
@ApiTags("CRM")
@ApiBearerAuth("bearer")
@Controller("crm/tasks")
export class CrmTasksController {
  constructor(private readonly crmTasksService: CrmTasksService) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

  @RequirePermission("crm.view")
  @ResponseMessage("Tasks retrieved")
  async findAll(
    @Query("status") status?: string,
    @Query("entityType") entityType?: string,
    @Query("entityId") entityId?: string,
    @Query("assigneeId") assigneeId?: string,
    @Query("taskType") taskType?: string,
    @CurrentUser() user?: any
  ) {
    return this.crmTasksService.findAll(user.companyId, {
      status,
      entityType,
      entityId,
      assigneeId,
      taskType,
    });
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("crm.view")
  @ResponseMessage("Task retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.crmTasksService.findOne(id, user.companyId);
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
  @ResponseMessage("Task created")
  async create(@Body() body: CreateCrmTaskBody, @CurrentUser() user: any) {
    return this.crmTasksService.create(body, user.companyId, user.userId || user.id);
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
  @ResponseMessage("Task updated")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateCrmTaskBody,
    @CurrentUser() user: any
  ) {
    return this.crmTasksService.update(id, body, user.companyId);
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
  @ResponseMessage("Task updated")
  async patch(
    @Param("id") id: string,
    @Body() body: UpdateCrmTaskBody,
    @CurrentUser() user: any
  ) {
    return this.crmTasksService.update(id, body, user.companyId);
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
  @ResponseMessage("Task deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.crmTasksService.remove(id, user.companyId);
  }
}
