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
import { IsInt, IsNumber, IsOptional, IsString, Min, Max } from "class-validator";
import { LeaveBalancesService } from "./leave-balances.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class UpsertLeaveBalanceBody {
  @IsString()
  employeeId!: string;

  @IsString()
  companyId!: string;

  @IsString()
  leaveType!: string;

  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @IsNumber()
  allocated!: number;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/leave-balances")
export class LeaveBalancesController {
  constructor(private readonly leaveBalancesService: LeaveBalancesService) {}

  @Post()
  @RequirePermission("people.manage_employees")
  async upsert(@Body() body: UpsertLeaveBalanceBody, @CurrentUser() user: any) {
    return this.leaveBalancesService.upsert(
      { ...body, companyId: user.companyId },
      user.companyId,
    );
  }

  @Get()
  @RequirePermission("people.view")
  async list(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
    @Query("year") year?: string,
  ) {
    const parsedYear = year ? parseInt(year, 10) : undefined;
    return this.leaveBalancesService.list(user.companyId, employeeId, parsedYear);
  }

  @Get(":id")
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.leaveBalancesService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("people.manage_employees")
  async replace(@Param("id") id: string, @Body() body: UpsertLeaveBalanceBody, @CurrentUser() user: any) {
    // Replace is modelled as upsert keyed by (employee, type, year); the id is
    // accepted for REST symmetry but the natural key drives persistence.
    return this.leaveBalancesService.upsert(
      { ...body, companyId: user.companyId },
      user.companyId,
    );
  }

  @Delete(":id")
  @RequirePermission("people.manage_employees")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.leaveBalancesService.remove(id, user.companyId);
  }
}