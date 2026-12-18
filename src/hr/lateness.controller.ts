import { ForbiddenException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  IsArray,
  IsBoolean,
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
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class ActionBody {
  @IsEnum(ThresholdActionKind)
  kind!: ThresholdActionKind;

  @IsOptional()
  @IsNumber()
  @Min(1)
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

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/lateness")
export class LatenessController {
  constructor(
    private readonly policies: LatenessPoliciesService,
    private readonly cases: DeductionCasesService,
  ) {}

  // ==================== Policies ====================

  @Post("policies/seed")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Default lateness policy seeded")
  async seedDefaults(@CurrentUser() user: any) {
    return this.policies.ensureDefaultPolicy(user.companyId, user.id);
  }

  @Get("policies")
  @RequirePermission("people.view")
  async listPolicies(@CurrentUser() user: any) {
    return this.policies.list(user.companyId);
  }

  @Get("policies/:id")
  @RequirePermission("people.view")
  async getPolicy(@Param("id") id: string, @CurrentUser() user: any) {
    return this.policies.get(user.companyId, id);
  }

  @Post("policies")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Lateness policy created")
  async createPolicy(@Body() body: CreateLatenessPolicyBody, @CurrentUser() user: any) {
    return this.policies.create(user.companyId, user.id, body);
  }

  @Put("policies/:id")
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
  @RequirePermission("people.view")
  async listCases(
    @CurrentUser() user: any,
    @Query("status") status?: string,
    @Query("mine") mine?: string,
  ) {
    return this.cases.list(user.companyId, status, mine === "true" ? (user.id ?? user.userId ?? "") : undefined);
  }

  @Get("cases/:id")
  @RequirePermission("people.view")
  async getCase(@Param("id") id: string, @CurrentUser() user: any) {
    return this.cases.get(user.companyId, id);
  }

  @Post("cases/:id/transition")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Deduction case transitioned")
  async transitionCase(
    @Param("id") id: string,
    @Body() body: TransitionDeductionCaseBody,
    @CurrentUser() user: any,
  ) {
    // Money moves differently per action, so each action has its own atom: a
    // manager may decide a case, but posting it to the ledger or reversing it
    // takes the payroll-level grant. One guard on the route cannot say that.
    const atomFor: Record<string, string> = {
      approve: "people.decide_deductions",
      reject: "people.decide_deductions",
      post: "people.post_deductions",
      reverse: "people.reverse_deductions",
    };
    const atom = atomFor[body.action];
    const permissions: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
    if (!atom || !permissions.includes(atom)) {
      throw new ForbiddenException({
        message: "مش عندك صلاحية تنفيذ الحركة دي على حالة الخصم",
        code: "MISSING_PERMISSION",
        required: atom ?? null,
      });
    }
    return this.cases.transition(user.companyId, user.id, id, body);
  }

  @Post("evaluate/:periodKey")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Monthly evaluation triggered")
  async evaluateMonthly(
    @Param("periodKey") periodKey: string,
    @CurrentUser() user: any,
  ) {
    return this.cases.evaluateMonthly(user.companyId, periodKey, user.id);
  }
}