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
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Matches,
  Min,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import {
  OvertimeService,
  type OvertimeRequestStatusValue,
} from "./overtime.service.js";

const OVERTIME_STATUSES: readonly OvertimeRequestStatusValue[] = [
  "PENDING_PREAPPROVAL",
  "PRE_APPROVED",
  "REJECTED",
  "APPROVED",
  "REJECTED_AFTER_WORK",
] as const;

export class SaveOvertimePolicyBody {
  @IsString()
  @MaxLength(40)
  countryKey!: string;

  @IsString()
  @MaxLength(80)
  timezone!: string;

  @IsInt()
  @Min(1)
  @Max(366)
  salaryDivisorDays!: number;

  @IsInt()
  @Min(1)
  @Max(1440)
  standardDailyMinutes!: number;

  @IsInt()
  @Min(1)
  @Max(1000000)
  multiplierBasisPoints!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  minimumOvertimeMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxDailyMinutes?: number | null;

  @IsInt()
  @Min(1)
  @Max(1440)
  roundingIncrementMinutes!: number;

  @IsBoolean()
  isActive!: boolean;
}

export class CreateOvertimeRequestBody {
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsInt()
  @Min(1)
  @Max(1440)
  requestedMinutes!: number;

  @IsString()
  @MaxLength(1000)
  reason!: string;
}

export class OvertimeDecisionBody {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  minutes?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class OvertimeCommentBody {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class ListOvertimeRequestsQuery {
  @IsOptional()
  @IsIn(OVERTIME_STATUSES)
  status?: OvertimeRequestStatusValue;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/overtime")
export class OvertimeController {
  constructor(private readonly overtime: OvertimeService) {}

  @Get("policies")
  @RequirePermission("people.manage_overtime")
  listPolicies(@CurrentUser() user: any) {
    return this.overtime.listPolicies(user.companyId);
  }

  @Patch("policies")
  @RequirePermission("people.manage_overtime")
  savePolicy(@CurrentUser() user: any, @Body() body: SaveOvertimePolicyBody) {
    return this.overtime.savePolicy(
      user.companyId,
      user.userId || user.id,
      body,
    );
  }

  @Get("requests/mine")
  listMyRequests(@CurrentUser() user: any) {
    return this.overtime.listMyRequests(user.companyId, user.userId || user.id);
  }

  @Post("requests")
  createMyRequest(
    @CurrentUser() user: any,
    @Body() body: CreateOvertimeRequestBody,
  ) {
    return this.overtime.createMyRequest(
      user.companyId,
      user.userId || user.id,
      body,
    );
  }

  @Get("requests")
  @RequirePermission("people.view_overtime")
  listRequests(
    @CurrentUser() user: any,
    @Query() query: ListOvertimeRequestsQuery,
    @Access() access?: AccessContext,
  ) {
    return this.overtime.listRequests(
      user.companyId,
      user.userId || user.id,
      Array.isArray(user.permissions) ? user.permissions : [],
      query.status,
      access,
    );
  }

  @Post("requests/:id/preapprove")
  @RequirePermission("people.approve_overtime")
  preapprove(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: OvertimeDecisionBody,
    @Access() access?: AccessContext,
  ) {
    return this.overtime.preapprove(
      user.companyId,
      user.userId || user.id,
      Array.isArray(user.permissions) ? user.permissions : [],
      id,
      body,
      access,
    );
  }

  @Post("requests/:id/reject")
  @RequirePermission("people.approve_overtime")
  reject(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: OvertimeCommentBody,
    @Access() access?: AccessContext,
  ) {
    return this.overtime.reject(
      user.companyId,
      user.userId || user.id,
      Array.isArray(user.permissions) ? user.permissions : [],
      id,
      body.comment,
      access,
    );
  }

  @Post("requests/:id/finalize")
  @RequirePermission("people.approve_overtime")
  finalize(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: OvertimeDecisionBody,
    @Access() access?: AccessContext,
  ) {
    return this.overtime.finalize(
      user.companyId,
      user.userId || user.id,
      Array.isArray(user.permissions) ? user.permissions : [],
      id,
      body,
      access,
    );
  }
}
