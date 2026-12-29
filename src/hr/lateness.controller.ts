import { ForbiddenException,
  Delete,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { ScheduleMode, ThresholdMode, ThresholdActionKind, DayWageBasis } from "@prisma/client";
import { LatenessPoliciesService, DeductionCasesService } from "./lateness.service.js";
import { callerUserId, holdsAny } from "./own-records.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class ActionBody {
  @IsEnum(ThresholdActionKind)
  kind!: ThresholdActionKind;

  @IsOptional()
  @IsNumber()
  @Min(0.25)
  deductionDays?: number | null;

  @IsOptional()
  @IsEnum(DayWageBasis)
  basis?: DayWageBasis | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  fraction?: number | null;
}

export class LatenessThresholdBody {
  @IsString()
  id!: string;

  @IsNumber()
  @Min(1)
  afterMinutes!: number;

  @ValidateNested()
  @Type(() => ActionBody)
  action!: ActionBody;

  @IsBoolean()
  automatic!: boolean;
}

export class CreateLatenessPolicyBody {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsEnum(ScheduleMode, { each: true })
  appliesToWorkModes?: ScheduleMode[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  appliesToDepartments?: string[];

  @IsOptional()
  @IsString()
  period?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LatenessThresholdBody)
  thresholds!: LatenessThresholdBody[];

  @IsOptional()
  @IsEnum(ThresholdMode)
  thresholdMode?: ThresholdMode;

  @IsOptional()
  @IsNumber()
  @Min(1)
  workingDaysPerMonth?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  hoursPerDeductionDay?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  maxMonthlyDeductionAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  maxMonthlyDeductionGrossFraction?: number;

  @IsOptional()
  @IsString()
  legalBasis?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateLatenessPolicyBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsEnum(ScheduleMode, { each: true })
  appliesToWorkModes?: ScheduleMode[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  appliesToDepartments?: string[];

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LatenessThresholdBody)
  thresholds?: LatenessThresholdBody[];

  @IsOptional()
  @IsEnum(ThresholdMode)
  thresholdMode?: ThresholdMode;

  @IsOptional()
  @IsNumber()
  @Min(1)
  workingDaysPerMonth?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  hoursPerDeductionDay?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  maxMonthlyDeductionAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  maxMonthlyDeductionGrossFraction?: number;

  @IsOptional()
  @IsString()
  legalBasis?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SetLatenessPolicyActiveBody {
  @IsBoolean()
  isActive!: boolean;
}

export class TransitionDeductionCaseBody {
  @IsEnum(["approve", "reject", "post", "reverse"])
  action!: "approve" | "reject" | "post" | "reverse";

  @IsOptional()
  @IsString()
  note?: string;
}

/**
 * Money moves differently per action, so each action has its own atom: a
 * manager may decide a case, but posting it to the ledger or reversing it
 * takes the payroll-level grant. One guard on the route cannot say that.
 */
export function assertMayTransitionDeduction(user: any, action: string): void {
  const atomFor: Record<string, string> = {
    approve: "people.decide_deductions",
    reject: "people.decide_deductions",
    post: "people.post_deductions",
    reverse: "people.reverse_deductions",
  };
  const atom = atomFor[action];
  if (!atom || !holdsAny(user, atom)) {
    throw new ForbiddenException({
      message: "مش عندك صلاحية تنفيذ الحركة دي على حالة الخصم",
      code: "MISSING_PERMISSION",
      required: atom ?? null,
    });
  }
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/lateness")
export class LatenessController {
  constructor(
    private readonly policies: LatenessPoliciesService,
    private readonly cases: DeductionCasesService,
  ) {}

  // ==================== Policies ====================

  @Post("policies/seed")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء seed Defaults (policies/seed)", description: "policies/seed" })
@ApiOperation({ summary: "إنشاء seed Defaults (policies/seed)", description: "policies/seed" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Default lateness policy seeded")
  async seedDefaults(@CurrentUser() user: any) {
    return this.policies.ensureDefaultPolicy(user.companyId, user.id);
  }

  @Get("policies")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Policies (policies)", description: "policies" })
@ApiOperation({ summary: "عرض list Policies (policies)", description: "policies" })

  @RequirePermission("people.view")
  async listPolicies(@CurrentUser() user: any) {
    return this.policies.list(user.companyId);
  }

  @Get("policies/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Policy (policies/:id)", description: "policies/:id" })
@ApiOperation({ summary: "عرض get Policy (policies/:id)", description: "policies/:id" })

  @RequirePermission("people.view")
  async getPolicy(@Param("id") id: string, @CurrentUser() user: any) {
    return this.policies.get(user.companyId, id);
  }

  @Post("policies")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Policy (policies)", description: "policies" })
@ApiOperation({ summary: "إنشاء create Policy (policies)", description: "policies" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Lateness policy created")
  async createPolicy(@Body() body: CreateLatenessPolicyBody, @CurrentUser() user: any) {
    return this.policies.create(user.companyId, user.id, body);
  }

  @Put("policies/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update Policy (policies/:id)", description: "policies/:id" })
@ApiOperation({ summary: "تعديل update Policy (policies/:id)", description: "policies/:id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Lateness policy updated")
  async updatePolicy(
    @Param("id") id: string,
    @Body() body: UpdateLatenessPolicyBody,
    @CurrentUser() user: any,
  ) {
    return this.policies.update(user.companyId, user.id, id, body);
  }

  @Put("policies/:id/active")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل set Policy Active (policies/:id/active)", description: "policies/:id/active" })
@ApiOperation({ summary: "تعديل set Policy Active (policies/:id/active)", description: "policies/:id/active" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Lateness policy status updated")
  async setPolicyActive(
    @Param("id") id: string,
    @Body() body: SetLatenessPolicyActiveBody,
    @CurrentUser() user: any,
  ) {
    return this.policies.setActive(user.companyId, user.id, id, body.isActive);
  }

  // ==================== Deduction Cases ====================

  @Get("cases")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Cases (cases)", description: "cases" })
@ApiOperation({ summary: "عرض list Cases (cases)", description: "cases" })

  @RequirePermission("people.view")
  async listCases(
    @CurrentUser() user: any,
    @Query("status") status?: string,
    @Query("mine") mine?: string,
    @Access() access?: AccessContext,
  ) {
    const ownOnly = mine === "true" || !holdsAny(user, "people.view_lateness");
    return this.cases.list(user.companyId, status, ownOnly ? callerUserId(user) : undefined, access);
  }

  @Get("cases/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Case (cases/:id)", description: "cases/:id" })
@ApiOperation({ summary: "عرض get Case (cases/:id)", description: "cases/:id" })

  @RequirePermission("people.view")
  async getCase(@Param("id") id: string, @CurrentUser() user: any) {
    return this.cases.getReadable(user, id);
  }

  @Post("cases/:id/transition")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء transition Case (cases/:id/transition)", description: "cases/:id/transition" })
@ApiOperation({ summary: "إنشاء transition Case (cases/:id/transition)", description: "cases/:id/transition" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Deduction case transitioned")
  async transitionCase(
    @Param("id") id: string,
    @Body() body: TransitionDeductionCaseBody,
    @CurrentUser() user: any,
  ) {
    assertMayTransitionDeduction(user, body.action);
    return this.cases.transition(user.companyId, user.id, id, body);
  }

  @Post("evaluate/:periodKey")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء evaluate Monthly (evaluate/:periodKey)", description: "evaluate/:periodKey" })
@ApiOperation({ summary: "إنشاء evaluate Monthly (evaluate/:periodKey)", description: "evaluate/:periodKey" })

  @RequirePermission("people.evaluate_lateness")
  @ResponseMessage("Monthly evaluation completed")
  async evaluateMonthly(
    @Param("periodKey") periodKey: string,
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
  ) {
    return this.cases.evaluateMonthly(user.companyId, periodKey, user.id, employeeId);
  }

  @Get("report/:periodKey")
  @ApiOperation({ summary: "Late minutes and deduction cases per employee for a month" })
  @RequirePermission("people.view_lateness")
  async monthlyReport(@Param("periodKey") periodKey: string, @CurrentUser() user: any) {
    return this.cases.monthlyReport(user.companyId, periodKey);
  }

  @Delete("policies/:id")
  @ApiOperation({ summary: "Delete a lateness policy that has no cases" })
  @RequirePermission("people.manage_lateness_policies")
  @ResponseMessage("Lateness policy deleted")
  async deletePolicy(@Param("id") id: string, @CurrentUser() user: any) {
    return this.policies.remove(user.companyId, user.id, id);
  }
}