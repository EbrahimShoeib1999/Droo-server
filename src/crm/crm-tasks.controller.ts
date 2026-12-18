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
@Controller("crm/tasks")
export class CrmTasksController {
  constructor(private readonly crmTasksService: CrmTasksService) {}

  @Get()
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
  @RequirePermission("crm.view")
  @ResponseMessage("Task retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.crmTasksService.findOne(id, user.companyId);
  }

  @Post()
  @RequirePermission("crm.manage_tasks")
  @ResponseMessage("Task created")
  async create(@Body() body: CreateCrmTaskBody, @CurrentUser() user: any) {
    return this.crmTasksService.create(body, user.companyId, user.userId || user.id);
  }

  @Put(":id")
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
  @RequirePermission("crm.delete")
  @ResponseMessage("Task deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.crmTasksService.remove(id, user.companyId);
  }
}
