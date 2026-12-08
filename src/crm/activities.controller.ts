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
@Controller("crm/activities")
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Get()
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
  @RequirePermission("crm.view")
  @ResponseMessage("Activity retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.activitiesService.findOne(id, user.companyId);
  }

  @Post()
  @RequirePermission("crm.manage_tasks")
  @ResponseMessage("Activity created")
  async create(@Body() body: CreateActivityBody, @CurrentUser() user: any) {
    return this.activitiesService.create(body, user.companyId, user.userId);
  }

  @Put(":id")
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
  @RequirePermission("crm.delete")
  @ResponseMessage("Activity deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    await this.activitiesService.remove(id, user.companyId);
    return { removed: true };
  }
}
