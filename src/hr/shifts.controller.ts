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
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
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
@Controller("hr")
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get("shifts")
  @RequirePermission("people.view")
  @ResponseMessage("Shifts listed")
  async list(@CurrentUser() user: any) {
    return this.shifts.list(user.companyId);
  }

  @Post("shifts")
  @RequirePermission("people.manage_schedules")
  @ResponseMessage("Shift created")
  async create(@Body() body: CreateShiftBody, @CurrentUser() user: any) {
    return this.shifts.create(user.companyId, body, user.id ?? user.userId);
  }

  @Patch("shifts/:id")
  @RequirePermission("people.manage_schedules")
  @ResponseMessage("Shift updated")
  async update(@Param("id") id: string, @Body() body: UpdateShiftBody, @CurrentUser() user: any) {
    return this.shifts.update(user.companyId, id, body, user.id ?? user.userId);
  }

  @Get("shift-assignments")
  @RequirePermission("people.view")
  @ResponseMessage("Shift assignments listed")
  async assignments(@CurrentUser() user: any, @Query("employeeId") employeeId?: string) {
    return this.shifts.listAssignments(user.companyId, employeeId);
  }

  @Post("shift-assignments")
  @RequirePermission("people.manage_schedules")
  @ResponseMessage("Shift assigned")
  async assign(@Body() body: AssignShiftBody, @CurrentUser() user: any) {
    return this.shifts.assign(user.companyId, body, user.id ?? user.userId);
  }
}
