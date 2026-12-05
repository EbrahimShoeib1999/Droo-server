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
@Controller("hr/attendance-late-policies")
export class AttendanceLatePoliciesController {
  constructor(private readonly service: AttendanceLatePoliciesService) {}

  @Post()
  @RequirePermission("people.manage_employees")
  async upsert(@Body() body: UpsertLatePolicyBody, @CurrentUser() user: any) {
    return this.service.upsert({ ...body, companyId: user.companyId }, user.companyId);
  }

  @Get()
  @RequirePermission("people.view")
  async list(@CurrentUser() user: any) {
    return this.service.list(user.companyId);
  }

  @Get(":id")
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("people.manage_employees")
  async replace(@Param("id") id: string, @Body() body: UpsertLatePolicyBody, @CurrentUser() user: any) {
    return this.service.upsert({ ...body, companyId: user.companyId }, user.companyId);
  }

  @Delete(":id")
  @RequirePermission("people.manage_employees")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.remove(id, user.companyId);
  }
}