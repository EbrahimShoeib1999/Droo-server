import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Query,
  UseGuards,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Optional,
  Request,
} from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { IsString, IsOptional, IsEnum, IsBoolean, IsInt, Min, Max, IsUrl, IsDateString, MinLength, MaxLength, Length, IsObject, IsArray, IsEmail, Matches, IsIn } from "class-validator";
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiBody,
  ApiResponse,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiExtraModels,
} from "@nestjs/swagger";
import {
  ApiSuccessEnvelopeDto,
  PaginatedApiSuccessEnvelopeDto,
  ApiErrorResponseDto,
} from "../common/dto/api-response.dto.js";
import { v4 as uuidv4 } from "uuid";
import { RoleSlug } from "@prisma/client";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { PlatformAdminGuard } from "./platform-admin.guard.js";
import { notifyCompanyClosing } from "./company-status-notice.js";
import { PlatformOnly } from "../auth/decorators/platform-only.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { timeZoneForCurrency } from "../common/company-time.js";
import { Prisma, TaxProfile } from "@prisma/client";
import { PlatformAuditService } from "./platform-audit.service.js";
import { PlatformAnalyticsService } from "./platform-analytics.service.js";
import { EntitlementService, planRank } from "../entitlements/entitlement.service.js";
import { SubscriptionRequestsService } from "../entitlements/subscription-requests.service.js";
import { invalidateSubscriptionPolicyCache } from "../entitlements/subscription-policy.js";
import { FEATURES, LIMIT_LABELS, isKnownFeature, isKnownLimit } from "../entitlements/feature-keys.js";
import { CORE_MODULE_KEYS, isCoreModule, summarizePlan } from "../entitlements/entitlement-keys.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ReconciliationService } from "../reconciliation/reconciliation.service.js";
import { PlatformOpsService } from "./platform-ops.service.js";
import { PlatformJobsService } from "./platform-jobs.service.js";
import { PlatformPermissionGuard } from "./platform-permission.guard.js";
import { RequirePlatformPermission } from "./platform-permission.decorator.js";
import { PLATFORM_ROLES, ROLE_DESCRIPTIONS, ROLE_PERMISSIONS, PLATFORM_PERMISSIONS, resolvePlatformRole } from "./platform-permissions.js";
import { randomBytes } from "crypto";
import { dayBound } from "../common/date-bounds.js";
import { ProvisioningService } from "../entitlements/provisioning.service.js";
import { MembershipChangesService } from "../authorization/membership-changes.service.js";
import { COMPANY_ROLES } from "../authorization/role-assignment.policy.js";
import { enableModuleRow } from "../entitlements/module-activation.js";

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

export class ChangeCompanyStatusDto {
  @ApiProperty({
    description: "New tenant lifecycle status.",
    enum: ["ACTIVE", "SUSPENDED", "ARCHIVED", "PROVISIONING", "PENDING_SETUP"],
    example: "SUSPENDED",
  })
  @IsString()
  @IsEnum(["ACTIVE", "SUSPENDED", "ARCHIVED", "PROVISIONING", "PENDING_SETUP"])
  status!: "ACTIVE" | "SUSPENDED" | "ARCHIVED" | "PROVISIONING" | "PENDING_SETUP";
}


/**
 * Platform-wide default currency: the stored setting first, then the
 * environment, then the currency most of the existing companies use.
 */
export async function resolvePlatformDefaultCurrency(prisma: any): Promise<string> {
  const stored = await prisma.platformSetting.findUnique({ where: { key: "defaultCurrency" } });
  if (stored?.value) return stored.value.toUpperCase();
  const fromEnv = process.env.PLATFORM_DEFAULT_CURRENCY;
  if (fromEnv) return fromEnv.toUpperCase();
  const groups = await prisma.company.groupBy({ by: ["defaultCurrency"], _count: { _all: true } });
  const top = groups.sort((a: any, b: any) => b._count._all - a._count._all)[0];
  return (top?.defaultCurrency ?? "SAR").toUpperCase();
}

/** The activity values a tenant can be created with. The tenant's own screens
 *  are gated on exactly these strings, so the API refuses anything else. */
export const PLATFORM_ACTIVITIES = [
  "REAL_ESTATE_MANAGEMENT",
  "REAL_ESTATE_DEVELOPMENT",
  "MARKETING_AGENCY",
  "GENERAL_BUSINESS",
  "FACILITIES_MANAGEMENT",
  "SCHOOL_MANAGEMENT",
] as const;

export class CreateCompanyPlatformDto {
  @ApiProperty({ description: "Company name (unique).", example: "Acme Corp" })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  nameAr?: string;

  @IsOptional()
  @IsEnum(TaxProfile)
  taxProfile?: TaxProfile;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  vatNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  commercialRegister?: string;

  @ApiPropertyOptional({
    description: "Primary business activity (one of the platform's activity values).",
    example: "REAL_ESTATE_MANAGEMENT",
  })
  @IsOptional()
  @IsIn(PLATFORM_ACTIVITIES, {
    message:
      "\u0627\u0644\u0646\u0634\u0627\u0637 \u063a\u064a\u0631 \u0645\u0639\u0631\u0648\u0641. \u0627\u062e\u062a\u0631 \u0646\u0634\u0627\u0637 \u0645\u0646 \u0627\u0644\u0642\u0627\u0626\u0645\u0629.",
  })
  primaryActivity?: string;

  @ApiPropertyOptional({ description: "Default currency (ISO 4217, 3 chars).", example: "SAR" })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  defaultCurrency?: string;

  @ApiPropertyOptional({ description: "Currency; the dialog's name for defaultCurrency.", example: "SAR" })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiPropertyOptional({ description: "Company settings JSON.", example: {} })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;

  @ApiPropertyOptional({ description: "Plan code to provision (e.g., STARTER, PRO).", example: "STARTER" })
  @IsOptional()
  @IsString()
  planCode?: string;

  @ApiPropertyOptional({ description: "Company slug / public code (unique).", example: "acme-corp" })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: "code must be lowercase letters, digits and single hyphens" })
  @MaxLength(64)
  code?: string;

  @ApiPropertyOptional({ description: "Email of the user who will own the company.", example: "owner@acme.com" })
  @IsOptional()
  @IsEmail()
  ownerEmail?: string;

  @ApiPropertyOptional({ description: "Owner display name, used when the owner account is created here." })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  ownerName?: string;

  @ApiPropertyOptional({ description: "Owner password, required only when the owner account does not exist yet." })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  ownerPassword?: string;

  @ApiPropertyOptional({ description: "Trial length in days (0 = no trial, subscription starts ACTIVE).", example: 14 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays?: number;
}

export class ChangeCompanyTaxProfileDto {
  @IsEnum(TaxProfile)
  taxProfile!: TaxProfile;
}

export class ChangeCompanyPlanDto {
  @ApiProperty({ description: "Target plan code.", example: "PRO" })
  @IsString()
  planCode!: string;

  @ApiPropertyOptional({ description: "Reason recorded in subscription history.", example: "Upgrade request from account manager" })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ description: "Disable modules the target plan does not include instead of refusing.", example: true })
  @IsOptional()
  @IsBoolean()
  disableUnincluded?: boolean;
}

export class CreatePlatformNotificationDto {
  @ApiProperty({ description: "Notification title.", example: "Scheduled maintenance" })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ description: "Notification body.", example: "The platform will be read-only between 02:00 and 03:00." })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message!: string;

  @ApiPropertyOptional({ description: "Severity.", enum: ["info", "warning", "critical"], example: "info" })
  @IsOptional()
  @IsIn(["info", "warning", "critical"])
  severity?: string;

  @ApiPropertyOptional({ description: "Category label.", example: "SYSTEM" })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ description: "Deep link shown with the notification.", example: "/platform/health" })
  @IsOptional()
  @IsString()
  link?: string;

  @ApiPropertyOptional({ description: "Audience: PLATFORM staff inbox, or COMPANY tenant users.", enum: ["PLATFORM", "COMPANY"], example: "PLATFORM" })
  @IsOptional()
  @IsIn(["PLATFORM", "COMPANY"])
  audience?: string;

  @ApiPropertyOptional({ description: "Company id, required when audience is COMPANY.", example: "cmp_abc123" })
  @IsOptional()
  @IsString()
  companyId?: string;
}

export class CreatePlanDto {
  @ApiProperty({ description: "Stable plan code (unique).", example: "pro" })
  @IsString()
  code!: string;

  @ApiProperty({ description: "Plan display name.", example: "Pro" })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ description: "Arabic display name.", example: "احترافي" })
  @IsOptional()
  @IsString()
  nameAr?: string;

  @ApiPropertyOptional({ description: "Plan description.", example: "For growing teams" })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: "ISO currency code.", example: "SAR" })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ description: "Monthly price in minor units.", minimum: 0, example: 9900 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priceMonthly?: number;

  @ApiPropertyOptional({ description: "Yearly price in minor units.", minimum: 0, example: 99000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priceYearly?: number;

  @ApiPropertyOptional({ description: "Maximum users included.", minimum: 1, example: 25 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsers?: number;

  @ApiPropertyOptional({ description: "Maximum branches included.", minimum: 1, example: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxBranches?: number;

  @ApiPropertyOptional({ description: "Storage quota in MB.", minimum: 0, example: 10240 })
  @IsOptional()
  @IsInt()
  @Min(0)
  storageQuotaMb?: number;

  @ApiPropertyOptional({ description: "Trial length in days.", minimum: 1, example: 14 })
  @IsOptional()
  @IsInt()
  @Min(1)
  trialDays?: number;

  @ApiPropertyOptional({ description: "Whether the plan is publicly selectable.", example: true })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @ApiPropertyOptional({ description: "Whether the plan can be used.", example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: "Catalog module keys included by default.",
    type: [String],
    example: ["crm", "hr"],
  })
  @IsOptional()
  @IsString({ each: true })
  moduleKeys?: string[];
}

export class UpdatePlanDto {
  @ApiPropertyOptional({ description: "Plan display name.", example: "Pro Plus" })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ description: "Arabic display name.", example: "احترافي بلس" })
  @IsOptional()
  @IsString()
  nameAr?: string;

  @ApiPropertyOptional({ description: "Plan description.", example: "Plan for growing teams with advanced features" })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: "ISO currency code.", example: "SAR" })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ description: "Monthly price in minor units.", minimum: 0, example: 14900 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priceMonthly?: number;

  @ApiPropertyOptional({ description: "Yearly price in minor units.", minimum: 0, example: 149000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priceYearly?: number;

  @ApiPropertyOptional({ description: "Maximum users included.", minimum: 1, example: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsers?: number;

  @ApiPropertyOptional({ description: "Maximum branches included.", minimum: 1, example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxBranches?: number;

  @ApiPropertyOptional({ description: "Storage quota in MB.", minimum: 0, example: 20480 })
  @IsOptional()
  @IsInt()
  @Min(0)
  storageQuotaMb?: number;

  @ApiPropertyOptional({ description: "Trial length in days.", minimum: 1, example: 30 })
  @IsOptional()
  @IsInt()
  @Min(1)
  trialDays?: number;

  @ApiPropertyOptional({ description: "Whether the plan is publicly selectable.", example: true })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @ApiPropertyOptional({ description: "Whether the plan can be used.", example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: "Catalog module keys to include on the plan (additive; core modules are always included and cannot be removed via this field).",
    type: [String],
    example: ["crm", "tasks", "hr_core", "finance", "projects"],
  })
  @IsOptional()
  @IsString({ each: true })
  moduleKeys?: string[];
}

export class ChangeSubscriptionDto {
  @ApiPropertyOptional({ description: "Target plan id (must be active)." })
  @IsOptional()
  @IsString()
  planId?: string;

  @ApiPropertyOptional({
    description: "New subscription status.",
    enum: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED", "CANCELLED", "EXPIRED"],
    example: "ACTIVE",
  })
  @IsOptional()
  @IsEnum(["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED", "CANCELLED", "EXPIRED"])
  status?: "TRIALING" | "ACTIVE" | "PAST_DUE" | "GRACE_PERIOD" | "SUSPENDED" | "CANCELLED" | "EXPIRED";

  @ApiPropertyOptional({ description: "Billing interval.", enum: ["MONTHLY", "YEARLY"], example: "MONTHLY" })
  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @ApiPropertyOptional({ description: "Reason recorded in subscription history." })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateSubscriptionDto {
  @ApiProperty({ description: "Target company id." })
  @IsString()
  companyId!: string;

  @ApiPropertyOptional({ description: "Target plan id." })
  @IsOptional()
  @IsString()
  planId?: string;

  @ApiPropertyOptional({ description: "Target plan code (e.g. STARTER).", example: "STARTER" })
  @IsOptional()
  @IsString()
  planCode?: string;

  @ApiPropertyOptional({
    description: "Initial subscription status.",
    enum: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED", "CANCELLED", "EXPIRED"],
    example: "ACTIVE",
  })
  @IsOptional()
  @IsEnum(["TRIALING", "ACTIVE", "PAST_DUE", "GRACE_PERIOD", "SUSPENDED", "CANCELLED", "EXPIRED"])
  status?: "TRIALING" | "ACTIVE" | "PAST_DUE" | "GRACE_PERIOD" | "SUSPENDED" | "CANCELLED" | "EXPIRED";

  @ApiPropertyOptional({ description: "Billing interval.", enum: ["MONTHLY", "YEARLY"], example: "MONTHLY" })
  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @ApiPropertyOptional({ description: "ISO period end override." })
  @IsOptional()
  @IsDateString()
  currentPeriodEnd?: string;

  @ApiPropertyOptional({ description: "Reason recorded in subscription history." })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ChangePlanActionDto {
  @ApiPropertyOptional({ description: "Target plan id." })
  @IsOptional()
  @IsString()
  planId?: string;

  @ApiPropertyOptional({ description: "Target plan code.", example: "PRO" })
  @IsOptional()
  @IsString()
  planCode?: string;

  @ApiPropertyOptional({ description: "Billing interval.", enum: ["MONTHLY", "YEARLY"], example: "MONTHLY" })
  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @ApiPropertyOptional({ description: "Reason recorded in subscription history." })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class RenewSubscriptionActionDto {
  @ApiPropertyOptional({ description: "Billing interval.", enum: ["MONTHLY", "YEARLY"], example: "MONTHLY" })
  @IsOptional()
  @IsEnum(["MONTHLY", "YEARLY"])
  billingInterval?: "MONTHLY" | "YEARLY";

  @ApiPropertyOptional({ description: "Number of billing periods to extend (1-12).", minimum: 1, maximum: 12, example: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  periods?: number;

  @ApiPropertyOptional({ description: "Reason recorded in subscription history." })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class SubscriptionReasonDto {
  @ApiPropertyOptional({ description: "Reason recorded in subscription history / audit." })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ValidatePlanChangeDto {
  @ApiPropertyOptional({ description: "Target plan id to validate against current usage." })
  @IsOptional()
  @IsString()
  planId?: string;

  @ApiPropertyOptional({ description: "Target plan code." })
  @IsOptional()
  @IsString()
  planCode?: string;

  @ApiPropertyOptional({ description: "Proposed maxUsers to validate." })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxUsers?: number;

  @ApiPropertyOptional({ description: "Proposed maxBranches to validate." })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxBranches?: number;

  @ApiPropertyOptional({ description: "Proposed storageQuotaMb to validate." })
  @IsOptional()
  @IsInt()
  @Min(0)
  storageQuotaMb?: number;

  @ApiPropertyOptional({ description: "Optional reason." })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpsertModuleDto {
  @ApiProperty({ description: "Stable catalog module key (unique).", example: "crm" })
  @IsString()
  key!: string;

  @ApiProperty({ description: "Module display name.", example: "CRM" })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ description: "Arabic display name.", example: "إدارة العملاء" })
  @IsOptional()
  @IsString()
  nameAr?: string;

  @ApiPropertyOptional({ description: "Module description." })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: "Catalog category.", example: "CORE" })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ description: "Optional icon token." })
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({ description: "Whether the module is globally active.", example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ToggleCompanyModuleDto {
  @ApiProperty({ description: "Requested activation state (route path also encodes enable/disable).", example: true })
  @IsBoolean()
  isEnabled!: boolean;
}

export class PlanEntitlementBodyDto {
  @ApiPropertyOptional({
    description: "Feature keys this module carries on this plan (see the feature registry). Empty means the whole module.",
    example: ["real_estate.sales", "real_estate.collections"],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  features?: string[];

  @ApiPropertyOptional({
    description: 'Numeric limits for this module on this plan, e.g. {"max_custom_modules": 5}. 0 means unlimited.',
    example: { max_custom_modules: 5 },
  })
  @IsOptional()
  @IsObject()
  limits?: Record<string, number>;
}

export class PlatformOverrideDto {
  @ApiProperty({ description: "Target company id.", example: "cmp_abc123def456" })
  @IsString()
  companyId!: string;

  @ApiProperty({ description: "Catalog module key.", example: "crm" })
  @IsString()
  moduleKey!: string;

  @ApiProperty({ description: "Grant or deny the module for the company.", enum: ["GRANT", "DENY"], example: "GRANT" })
  @IsEnum(["GRANT", "DENY"])
  overrideType!: "GRANT" | "DENY";

  @ApiPropertyOptional({ description: "Reason recorded in audit log.", example: "Granted CRM module for enterprise trial" })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ description: "ISO expiry timestamp; empty means no expiry.", example: "2027-12-31T23:59:59Z" })
  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export class ChangeUserStatusDto {
  @ApiProperty({ description: "Tenant membership status.", enum: ["ACTIVE", "SUSPENDED", "REMOVED"], example: "SUSPENDED" })
  @IsEnum(["ACTIVE", "SUSPENDED", "REMOVED"])
  status!: "ACTIVE" | "SUSPENDED" | "REMOVED";
}

export class ChangeUserRoleDto {
  @ApiProperty({
    description: "Tenant role slug.",
    enum: COMPANY_ROLES,
    example: "MANAGER",
  })
  @IsIn(COMPANY_ROLES)
  role!: RoleSlug;
}

export class StartImpersonationDto {
  @ApiProperty({ description: "Company to impersonate." })
  @IsString()
  companyId!: string;

  @ApiPropertyOptional({ description: "Optional target tenant user." })
  @IsOptional()
  @IsString()
  targetUserId?: string;

  @ApiProperty({ description: "Mandatory reason (min 3 characters), recorded in audit log.", minLength: 3, example: "Support ticket investigation" })
  @IsString()
  reason!: string;
}

export class ChangeStaffRoleDto {
  @ApiProperty({
    description: "Platform role slug.",
    enum: ["SUPER_ADMIN", "PLATFORM_ADMIN", "AUDITOR", "SUPPORT", "BILLING_ADMIN", "OPERATIONS_ADMIN"],
    example: "SUPPORT",
  })
  @IsString()
  @IsIn([...PLATFORM_ROLES])
  role!: string;
}

export class CreatePlatformStaffDto {
  @ApiProperty({ description: "Full name of the platform staff member.", example: "Sara Ahmed" })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ description: "Login email. Must be unique.", example: "sara@d-arrow.local" })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    description: "Platform role slug.",
    enum: ["SUPER_ADMIN", "PLATFORM_ADMIN", "AUDITOR", "SUPPORT", "BILLING_ADMIN", "OPERATIONS_ADMIN"],
    example: "PLATFORM_ADMIN",
  })
  @IsString()
  @IsIn([...PLATFORM_ROLES])
  role!: string;

  @ApiProperty({ description: "Initial password (minimum 8 characters).", minLength: 8, example: "D-Arrow@2026!Secure" })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ description: "Arabic name, when the member uses one.", example: "سارة أحمد" })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameAr?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizePlan(plan: any): any {
  if (!plan || typeof plan !== "object") return plan;
  const { limits, capabilities } = summarizePlan(plan);
  return { ...plan, limits, capabilities };
}

function actorOf(req: any): { actorId: string; actorEmail: string; ip: string; ua: string } {
  const user = req.user ?? {};
  return {
    actorId: user.id ?? user.userId ?? "system",
    actorEmail: user.email ?? "",
    ip: req.ip ?? req.headers["x-forwarded-for"] ?? null,
    ua: req.headers["user-agent"] ?? null,
  };
}

async function audit(
  prisma: PrismaService,
  auditService: PlatformAuditService,
  actor: { actorId: string; actorEmail: string; ip: string; ua: string },
  action: string,
  category: string,
  targetEntity: string,
  targetId: string | null,
  targetTenant: string | null,
  details?: Record<string, unknown>,
) {
  await auditService.record({
    actorId: actor.actorId,
    actorEmail: actor.actorEmail,
    action,
    category,
    targetEntity,
    targetId,
    targetTenant,
    correlationId: undefined,
    ipAddress: actor.ip,
    userAgent: actor.ua,
    details,
  });
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

@UseGuards(JwtAuthGuard, PlatformAdminGuard, PermissionsGuard, PlatformPermissionGuard)
@ApiTags("Platform")
@ApiBearerAuth("bearer")
@ApiExtraModels(ApiSuccessEnvelopeDto, PaginatedApiSuccessEnvelopeDto, ApiErrorResponseDto)
@Controller("platform")
export class PlatformController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
    private readonly analytics: PlatformAnalyticsService,
    private readonly entitlements: EntitlementService,
    private readonly subscriptionRequests: SubscriptionRequestsService,
    private readonly reconciliation: ReconciliationService,
    private readonly ops: PlatformOpsService,
    private readonly jobs: PlatformJobsService,
    private readonly provisioning: ProvisioningService,
    @Optional()
    private readonly memberships: MembershipChangesService = new MembershipChangesService(prisma),
  ) {}

  // =========================================================================
  // Analytics / Operational Intelligence
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Platform Operations")
  @ApiOperation({ summary: "Get platform analytics overview", description: "Get platform analytics overview. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "from", required: false, type: String, description: "ISO date lower bound" })
  @ApiQuery({ name: "to", required: false, type: String, description: "ISO date upper bound" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("analytics")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Analytics (analytics)", description: "analytics" })
@ApiOperation({ summary: "عرض get Analytics (analytics)", description: "analytics" })

  async getAnalytics(@Query("from") from?: string, @Query("to") to?: string) {
    return this.analytics.getOverview(
      dayBound(from, "start"),
      dayBound(to, "end"),
    );
  }

  // =========================================================================
  // Companies / Tenants
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Tenants")
  @ApiOperation({ summary: "List companies (tenants)", description: "List companies (tenants). Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiQuery({ name: "search", required: false, type: String, description: "Case-insensitive text search" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("companies")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Companies (companies)", description: "companies" })
@ApiOperation({ summary: "عرض list Companies (companies)", description: "companies" })

  async listCompanies(@Request() req: any, @Query("page") page = "1", @Query("limit") limit = "20", @Query("search") search?: string) {
    const actor = actorOf(req);
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = search ? { name: { contains: search, mode: "insensitive" } } : {};
    const [items, total] = await Promise.all([
      this.prisma.company.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        orderBy: { createdAt: "desc" },
        include: {
          _count: { select: { memberships: true, branches: true } },
          subscription: { include: { plan: true } },
        },
      }),
      this.prisma.company.count({ where }),
    ]);
    await audit(this.prisma, this.audit, actor, "COMPANY_LIST", "PLATFORM_ADMIN", "Company", null, null, { count: items.length, search });
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Tenants")
  @ApiOperation({ summary: "Create a new company (tenant)", description: "Create a new company (tenant) with optional plan provisioning. Authentication: Bearer JWT (platform staff only). Required permission: companies.write." })
  @ApiBody({ type: CreateCompanyPlatformDto, required: true, schema: { example: { name: "Acme Corp", primaryActivity: "Technology", defaultCurrency: "SAR", planCode: "STARTER" } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Post("companies")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Company (companies)", description: "companies" })
@ApiOperation({ summary: "إنشاء create Company (companies)", description: "companies" })

  async createCompany(@Request() req: any, @Body() body: CreateCompanyPlatformDto) {
    const actor = actorOf(req);
    const code = body.code?.trim() ? body.code.trim().toLowerCase() : null;
    const ownerEmail = body.ownerEmail?.trim().toLowerCase() ?? null;
    const planCode = body.planCode ?? "STARTER";
    const currency = (
      body.currency ??
      body.defaultCurrency ??
      (await resolvePlatformDefaultCurrency(this.prisma))
    ).toUpperCase();

    // One transaction for the whole provisioning: a failure at any step leaves
    // no half-created tenant behind, so a retry starts clean.
    //
    // The budget is explicit because Prisma's default interactive transaction
    // gives up after 5 seconds, and provisioning a tenant - chart of accounts,
    // RBAC, module rows - against a remote database takes longer than that. The
    // default turned every real create into P2028 and a 500 while a local
    // database was fast enough to hide it.
    const company = await this.prisma.$transaction(async (tx) => {
      if (code) {
        const existing = await tx.company.findFirst({ where: { code } });
        if (existing) throw new ConflictException(`Company code "${code}" is already in use`);
      }
      const plan = await tx.subscriptionPlan.findUnique({ where: { code: planCode } });
      if (!plan) throw new BadRequestException(`Unknown plan code ${planCode}`);

      let ownerId: string | null = null;
      if (ownerEmail) {
        const owner = await tx.user.findFirst({ where: { email: ownerEmail, deletedAt: null } });
        if (owner) {
          // One account belongs to one company: an existing member cannot own a
          // second tenant, and silently skipping the membership would leave the
          // new tenant with no owner at all.
          const membership = await tx.companyMembership.findUnique({ where: { userId: owner.id } });
          if (membership) {
            throw new ConflictException({
              message: "This owner already belongs to another company",
              code: "OWNER_HAS_COMPANY",
              errors: { ownerEmail: ["already a member of another company"] },
            });
          }
          if (body.ownerPassword) {
            throw new ConflictException("الحساب موجود بالفعل. تحقّق من بريد المالك من جديد.");
          }
          ownerId = owner.id;
        } else {
          if (!body.ownerPassword) {
            throw new BadRequestException({
              message: "ownerPassword is required to create the owner account",
              errors: { ownerPassword: ["at least 8 characters"] },
            });
          }
          const created = await tx.user.create({
            data: {
              id: uuidv4(),
              email: ownerEmail,
              name: body.ownerName ?? ownerEmail,
              nameAr: body.ownerName ?? ownerEmail,
              passwordHash: await bcrypt.hash(body.ownerPassword, 10),
            },
          });
          ownerId = created.id;
        }
      }

      const row = await tx.company.create({
        data: {
          id: uuidv4(),
          name: body.name,
          nameAr: body.nameAr?.trim() || "",
          code,
          ownerId,
          primaryActivity: body.primaryActivity ?? null,
          defaultCurrency: currency,
          taxProfile: body.taxProfile ?? TaxProfile.GENERIC,
          address: body.address?.trim() || null,
          vatNumber: body.vatNumber?.trim() || null,
          commercialRegister: body.commercialRegister?.trim() || null,
          timezone: timeZoneForCurrency(currency),
          settings: (body.settings ?? Prisma.DbNull) as any,
          status: "PROVISIONING",
        } as any,
      });

      const provision = await this.provisioning.provisionCompany(tx as any, row.id, planCode);
      if (!provision.provisioned && provision.reason === "NO_ACTIVE_PLAN") {
        throw new BadRequestException(
          "No subscription plan is configured on the platform; create a plan before creating companies",
        );
      }

      if (body.trialDays !== undefined) {
        const subscription = await tx.subscription.findUnique({
          where: { companyId: row.id },
          select: { id: true },
        });
        if (subscription) {
          const start = new Date();
          await tx.subscription.update({
            where: { id: subscription.id },
            data: {
              status: body.trialDays > 0 ? "TRIALING" : "ACTIVE",
              currentPeriodStart: start,
              currentPeriodEnd: new Date(start.getTime() + (body.trialDays > 0 ? body.trialDays : 365) * 86400000),
              trialStartedAt: body.trialDays > 0 ? start : null,
              trialEndsAt: body.trialDays > 0 ? new Date(start.getTime() + body.trialDays * 86400000) : null,
            },
          });
        }
      }

      if (ownerId) {
        await tx.companyMembership.create({
          data: { userId: ownerId, companyId: row.id, role: "SUPER_ADMIN", status: "ACTIVE" },
        });
      }

      return tx.company.update({
        where: { id: row.id },
        data: { status: "ACTIVE" },
        include: { subscription: { include: { plan: true } } },
      });
    }, { maxWait: 15_000, timeout: 45_000 });

    await audit(this.prisma, this.audit, actor, "COMPANY_CREATED", "PLATFORM_ADMIN", "Company", company.id, company.id, { name: body.name, planCode });
    return company;
  }

  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  @ApiTags("Platform", "Settings")
  @ApiOperation({ summary: "Platform defaults", description: "Platform-wide defaults used when creating companies (default currency)." })
  @Get("settings")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Platform Settings (settings)", description: "settings" })
@ApiOperation({ summary: "عرض get Platform Settings (settings)", description: "settings" })

  async getPlatformSettings() {
    const rows = await this.prisma.platformSetting.findMany({ orderBy: { key: "asc" } });
    return {
      settings: Object.fromEntries(rows.map((r) => [r.key, r.value])),
      defaultCurrency: await resolvePlatformDefaultCurrency(this.prisma),
    };
  }

  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  @ApiTags("Platform", "Settings")
  @ApiOperation({ summary: "Update a platform default", description: "Sets a platform-wide default such as defaultCurrency." })
  @Put("settings/:key")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل set Platform Setting (settings/:key)", description: "settings/:key" })
@ApiOperation({ summary: "تعديل set Platform Setting (settings/:key)", description: "settings/:key" })

  async setPlatformSetting(
    @Param("key") key: string,
    @Body() body: { value: string },
    @Request() req: any,
  ) {
    if (!body?.value || typeof body.value !== "string") {
      throw new BadRequestException("value is required");
    }
    const value = key === "defaultCurrency" ? body.value.toUpperCase() : body.value;
    const row = await this.prisma.platformSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
    if (key.startsWith("subscription.")) {
      // The subscription policy is read on the hot path of every guarded
      // request; a change to it has to take effect now, not in a minute.
      invalidateSubscriptionPolicyCache();
      this.entitlements.invalidateAccessCache();
    }
    await audit(this.prisma, this.audit, actorOf(req), "PLATFORM_SETTING_UPDATED", "PLATFORM_ADMIN", "PlatformSetting", key, null, { value });
    return row;
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Global Users")
  @ApiOperation({ summary: "List global users", description: "List global users. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiQuery({ name: "search", required: false, type: String, description: "Case-insensitive text search" })
  @ApiQuery({ name: "role", required: false, type: String, description: "Filter by role slug" })
  @ApiQuery({ name: "status", required: false, type: String, description: "Filter by status" })
  @ApiQuery({ name: "companyId", required: false, type: String, description: "Filter by company id" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("users")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Users (users)", description: "users" })
@ApiOperation({ summary: "عرض list Users (users)", description: "users" })

  async listUsers(
    @Query("page") page = "1",
    @Query("limit") limit = "20",
    @Query("search") search?: string,
    @Query("role") role?: string,
    @Query("status") status?: string,
    @Query("companyId") companyId?: string,
  ) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

    // Build the membership filter (role / status / company) incrementally.
    const membershipSome: Record<string, unknown> = {};
    if (role) membershipSome.role = role as any;
    if (status) membershipSome.status = status.toUpperCase();
    if (companyId) membershipSome.companyId = companyId;

    const where: any = { deletedAt: null };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }
    if (Object.keys(membershipSome).length > 0) {
      where.memberships = { some: membershipSome };
    }

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        select: {
          id: true,
          email: true,
          name: true,
          nameAr: true,
          avatar: true,
          isPlatformAdmin: true,
          lastLogin: true,
          createdAt: true,
          memberships: {
            select: {
              role: true,
              status: true,
              company: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.user.count({ where }),
    ]);

    const items = rows.map((user) => {
      const membership = user.memberships ?? undefined;
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        nameAr: user.nameAr,
        avatar: user.avatar,
        role: membership?.role ?? (user.isPlatformAdmin ? "PLATFORM_ADMIN" : "VIEWER"),
        companyId: membership?.company.id ?? "",
        companyName: membership?.company.name ?? "",
        isPlatformAdmin: user.isPlatformAdmin,
        status: membership?.status === "ACTIVE" || !membership ? "active" : "suspended",
        lastLogin: (user as any).lastLogin ?? null,
        createdAt: user.createdAt,
      };
    });

    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Tenants")
  @ApiOperation({ summary: "Get company details", description: "Get company details. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("companies/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Company (companies/:id)", description: "companies/:id" })
@ApiOperation({ summary: "عرض get Company (companies/:id)", description: "companies/:id" })

  async getCompany(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({
      where: { id },
      include: {
        branches: true,
        memberships: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, isPlatformAdmin: true } } } },
        subscription: { include: { plan: { include: { entitlements: true } } } },
        companyModules: true,
        platformOverrides: true,
      },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    await audit(this.prisma, this.audit, actor, "COMPANY_VIEW", "TENANT_LIFECYCLE", "Company", id, company.id, {});
    return company;
  }

  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Tenants")
  @ApiOperation({ summary: "Change company lifecycle status", description: "Change company lifecycle status. Authentication: Bearer JWT (platform staff only). Required permission: companies.write." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String, example: "cmp_abc123def456" })
  @ApiBody({ type: ChangeCompanyStatusDto, required: true, schema: { example: { status: "SUSPENDED" } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "cmp_abc123def456", status: "SUSPENDED", subscription: { plan: { code: "STARTER" } } }, message: "Company status updated" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed", errors: { status: ["status must be one of the following values: ACTIVE, SUSPENDED, ARCHIVED, PROVISIONING, PENDING_SETUP"] } } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Company not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Patch("companies/:id/status")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change Company Status (companies/:id/status)", description: "companies/:id/status" })
@ApiOperation({ summary: "تعديل جزئي change Company Status (companies/:id/status)", description: "companies/:id/status" })

  async changeCompanyStatus(@Request() req: any, @Param("id") id: string, @Body() body: ChangeCompanyStatusDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    // The notice and the status change are one write: a notice about a suspension
    // that then failed to apply would be a lie the tenant could read.
    let notified = 0;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (body.status === "SUSPENDED" || body.status === "ARCHIVED") {
        notified = await notifyCompanyClosing(tx, id, "COMPANY_STATUS", body.status);
      }
      return tx.company.update({
        where: { id },
        data: { status: body.status },
        include: { subscription: { include: { plan: true } } },
      });
    });

    await audit(this.prisma, this.audit, actor, "COMPANY_STATUS_CHANGED", "TENANT_LIFECYCLE", "Company", id, company.id, {
      previousStatus: company.status,
      newStatus: body.status,
      notified,
    });
    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  @Patch("companies/:id/tax-profile")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change Company Tax Profile (companies/:id/tax-profile)", description: "companies/:id/tax-profile" })
@ApiOperation({ summary: "تعديل جزئي change Company Tax Profile (companies/:id/tax-profile)", description: "companies/:id/tax-profile" })

  async changeCompanyTaxProfile(@Request() req: any, @Param("id") id: string, @Body() body: ChangeCompanyTaxProfileDto) {
    const actor = actorOf(req);
    // The tax profile decides whether a document claims to be a tax invoice, so
    // it is an explicit, audited choice on the company row and never inferred
    // from the currency, the country or the numbers on an invoice.
    const before = await this.prisma.company.findFirst({
      where: { id, deletedAt: null },
      select: { taxProfile: true },
    });
    if (!before) throw new NotFoundException("الشركة غير موجودة.");
    const updated = await this.prisma.company.update({
      where: { id },
      data: { taxProfile: body.taxProfile },
      select: { id: true, taxProfile: true },
    });
    await audit(this.prisma, this.audit, actor, "COMPANY_TAX_PROFILE_CHANGED", "TENANT_LIFECYCLE", "Company", id, id, {
      previousTaxProfile: before.taxProfile,
      newTaxProfile: updated.taxProfile,
    });
    return updated;
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Entitlements")
  @ApiOperation({ summary: "Inspect a company's effective entitlements", description: "Inspect a company's effective entitlements. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("companies/:id/entitlements")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Company Entitlements (companies/:id/entitlements)", description: "companies/:id/entitlements" })
@ApiOperation({ summary: "عرض get Company Entitlements (companies/:id/entitlements)", description: "companies/:id/entitlements" })

  async getCompanyEntitlements(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const ents = await this.entitlements.getMyEntitlements(id);
    await audit(this.prisma, this.audit, actor, "ENTITLEMENT_INSPECT", "ENTITLEMENT", "Company", id, id, {});
    return { companyId: id, companyStatus: company.status, ...ents };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Entitlements")
  @ApiOperation({ summary: "Run entitlement reconciliation (dry-run by default)", description: "Run entitlement reconciliation (dry-run by default). Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String })
  @ApiQuery({ name: "apply", required: false, type: String, description: "Set to true to apply reconciliation instead of dry-run" })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Post("reconciliation/:companyId")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء reconcile Company (reconciliation/:companyId)", description: "reconciliation/:companyId" })
@ApiOperation({ summary: "إنشاء reconcile Company (reconciliation/:companyId)", description: "reconciliation/:companyId" })

  async reconcileCompany(@Request() req: any, @Param("companyId") companyId: string, @Query("apply") apply = "false") {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const doApply = apply === "true";
    const result = doApply
      ? await this.reconciliation.apply(companyId, false)
      : await this.reconciliation.dryRun(companyId);

    await audit(this.prisma, this.audit, actor, `RECONCILIATION_${doApply ? "APPLY" : "DRY_RUN"}`, "ENTITLEMENT", "Company", companyId, companyId, {
      mode: doApply ? "APPLY" : "DRY_RUN",
      result,
    });
    return result;
  }

  // =========================================================================
  // Plans
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "List subscription plans", description: "List subscription plans. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("plans")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Plans (plans)", description: "plans" })
@ApiOperation({ summary: "عرض list Plans (plans)", description: "plans" })

  @ResponseMessage("Plans listed")
  async listPlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      include: { entitlements: true, _count: { select: { subscriptions: true } } },
      orderBy: { createdAt: "desc" },
    });
    return plans.map((p) => normalizePlan(p));
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.read")
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Get subscription plan details", description: "Get a plan by id or code with normalized limits and capabilities (core modules guaranteed). Authentication: Bearer JWT (platform staff only). Required permission: plans.read." })
  @ApiParam({ name: "id", description: "Plan id or plan code", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Plan not found", type: ApiErrorResponseDto })
  @Get("plans/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Plan (plans/:id)", description: "plans/:id" })
@ApiOperation({ summary: "عرض get Plan (plans/:id)", description: "plans/:id" })

  @ResponseMessage("Plan retrieved")
  async getPlan(@Param("id") id: string) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { OR: [{ id }, { code: id }, { code: id.toUpperCase() }] },
      include: { entitlements: true, _count: { select: { subscriptions: true } } },
    });
    if (!plan) throw new NotFoundException("Plan not found");
    return normalizePlan(plan);
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.read")
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Retrieve plan limits and capabilities", description: "Resolved usage limits (UNSET/UNLIMITED/LIMITED) and capabilities; core modules are guaranteed on every plan. Authentication: Bearer JWT (platform staff only). Required permission: plans.read." })
  @ApiParam({ name: "id", description: "Plan id or plan code", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Plan not found", type: ApiErrorResponseDto })
  @Get("plans/:id/limits")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Plan Limits (plans/:id/limits)", description: "plans/:id/limits" })
@ApiOperation({ summary: "عرض get Plan Limits (plans/:id/limits)", description: "plans/:id/limits" })

  @ResponseMessage("Plan limits retrieved")
  async getPlanLimits(@Param("id") id: string) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { OR: [{ id }, { code: id }, { code: id.toUpperCase() }] },
      include: { entitlements: true },
    });
    if (!plan) throw new NotFoundException("Plan not found");
    const { limits, capabilities } = summarizePlan(plan);
    return {
      planId: plan.id,
      planCode: plan.code,
      limits,
      quotas: {
        maxUsers: plan.maxUsers,
        maxBranches: plan.maxBranches,
        storageQuotaMb: plan.storageQuotaMb,
        trialDays: plan.trialDays,
      },
      capabilities,
      coreModules: [...CORE_MODULE_KEYS],
    };
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Validate a plan change without persisting", description: "Validates proposed limits / target plan against current usage of subscribed companies. Authentication: Bearer JWT (platform staff only). Required permission: plans.write." })
  @ApiParam({ name: "id", description: "Plan id or code (for target-plan validation, the body planId/planCode takes precedence)", type: String })
  @ApiBody({ type: ValidatePlanChangeDto, required: false })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Plan not found", type: ApiErrorResponseDto })
  @Post("plans/:id/validate-change")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء validate Plan Change (plans/:id/validate-change)", description: "plans/:id/validate-change" })
@ApiOperation({ summary: "إنشاء validate Plan Change (plans/:id/validate-change)", description: "plans/:id/validate-change" })

  @ResponseMessage("Plan change validated")
  async validatePlanChange(@Param("id") id: string, @Body() body: ValidatePlanChangeDto) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { OR: [{ id }, { code: id }, { code: id.toUpperCase() }] },
      include: { entitlements: true, _count: { select: { subscriptions: true } } },
    });
    if (!plan) throw new NotFoundException("Plan not found");
    const errors: string[] = [];
    const warnings: string[] = [];

    if (body.maxUsers !== undefined && body.maxUsers < 0) errors.push("maxUsers must be >= 0");
    if (body.maxBranches !== undefined && body.maxBranches < 0) errors.push("maxBranches must be >= 0");
    if (body.storageQuotaMb !== undefined && body.storageQuotaMb < 0) errors.push("storageQuotaMb must be >= 0");

    // Usage of companies currently subscribed to this plan.
    const subscribedCompanyIds = (
      await this.prisma.subscription.findMany({
        where: { planId: plan.id },
        select: { companyId: true },
      })
    ).map((s) => s.companyId);
    if (subscribedCompanyIds.length > 0) {
      const [users, branches] = await Promise.all([
        this.prisma.companyMembership.count({ where: { companyId: { in: subscribedCompanyIds } } }),
        this.prisma.branch.count({ where: { companyId: { in: subscribedCompanyIds }, deletedAt: null } }),
      ]);
      const proposedUsers = body.maxUsers ?? plan.maxUsers;
      const proposedBranches = body.maxBranches ?? plan.maxBranches;
      if (proposedUsers > 0 && users > proposedUsers) {
        warnings.push(`Proposed maxUsers (${proposedUsers}) is below current subscribed usage (${users} users across ${subscribedCompanyIds.length} companies)`);
      }
      if (proposedBranches > 0 && branches > proposedBranches) {
        warnings.push(`Proposed maxBranches (${proposedBranches}) is below current subscribed usage (${branches} branches)`);
      }
    }

    if (body.planId || body.planCode) {
      const target = await this.prisma.subscriptionPlan.findFirst({
        where: {
          OR: [
            ...(body.planId ? [{ id: body.planId }] : []),
            ...(body.planCode ? [{ code: body.planCode }, { code: body.planCode.toUpperCase() }] : []),
          ],
        },
      });
      if (!target) errors.push("Target plan not found");
      else if (!target.isActive) errors.push("Target plan is not active");
      else if (target.id === plan.id) warnings.push("Target plan is the same as the current plan");
    }

    const { limits, capabilities } = summarizePlan(plan);
    return {
      valid: errors.length === 0,
      errors,
      warnings,
      planId: plan.id,
      planCode: plan.code,
      coreModulesGuaranteed: [...CORE_MODULE_KEYS],
      limits,
      capabilities,
    };
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Create a subscription plan", description: "Create a subscription plan. Authentication: Bearer JWT (platform staff only). Required permission: plans.write." })
  @ApiBody({ type: CreatePlanDto, required: true, schema: { example: { code: "pro", name: "Pro", nameAr: "احترافي", description: "For growing teams", currency: "SAR", priceMonthly: 9900, priceYearly: 99000, maxUsers: 25, maxBranches: 3, storageQuotaMb: 10240, trialDays: 14, isPublic: true, isActive: true, moduleKeys: ["crm", "tasks", "hr_core"] } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "plan_xyz789", code: "pro", name: "Pro", nameAr: "احترافي", description: "For growing teams", currency: "SAR", priceMonthly: 9900, priceYearly: 99000, maxUsers: 25, maxBranches: 3, storageQuotaMb: 10240, trialDays: 14, isPublic: true, isActive: true, entitlements: [{ moduleKey: "crm", isIncluded: true }, { moduleKey: "tasks", isIncluded: true }, { moduleKey: "hr_core", isIncluded: true }] }, message: "Plan created" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Plan with code \"pro\" already exists" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Plan code already exists" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("plans")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Plan (plans)", description: "plans" })
@ApiOperation({ summary: "إنشاء create Plan (plans)", description: "plans" })

  async createPlan(@Request() req: any, @Body() body: CreatePlanDto) {
    const actor = actorOf(req);

    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { code: body.code } });
    if (existing) {
      throw new BadRequestException(`Plan with code "${body.code}" already exists`);
    }

    // D2: every plan includes all core modules. Stored rows are created for
    // catalogued keys (FK safety); calculation enforces core regardless.
    const requestedKeys = [...new Set([...CORE_MODULE_KEYS, ...(body.moduleKeys ?? [])])];
    let keysToCreate = requestedKeys;
    try {
      const catalog: any =
        typeof (this.prisma as any).moduleCatalog?.findMany === "function"
          ? await this.prisma.moduleCatalog.findMany({
              where: { key: { in: requestedKeys } },
              select: { key: true },
            })
          : null;
      if (Array.isArray(catalog)) {
        const present = new Set(catalog.map((m: any) => m.key));
        const missingRequested = (body.moduleKeys ?? []).filter((k) => !present.has(k));
        if (missingRequested.length > 0 && (body.moduleKeys?.length ?? 0) > 0) {
          // Only reject explicitly requested unknown keys when the catalog
          // actually responded with rows; an empty catalog falls back below.
          if (present.size > 0) {
            throw new BadRequestException(`Module(s) not found in catalog: ${missingRequested.join(", ")}`);
          }
        }
        keysToCreate = requestedKeys.filter((k) => present.has(k));
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      keysToCreate = requestedKeys;
    }

    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        code: body.code,
        name: body.name,
        nameAr: body.nameAr ?? "",
        description: body.description ?? "",
        currency: body.currency ?? "SAR",
        priceMonthly: body.priceMonthly ?? 0,
        priceYearly: body.priceYearly ?? 0,
        maxUsers: body.maxUsers ?? 10,
        maxBranches: body.maxBranches ?? 2,
        storageQuotaMb: body.storageQuotaMb ?? 10240,
        trialDays: body.trialDays ?? 14,
        isPublic: body.isPublic ?? true,
        isActive: body.isActive ?? true,
        entitlements: keysToCreate.length
          ? {
              create: keysToCreate.map((mk) => ({ moduleKey: mk, isIncluded: true })),
            }
          : undefined,
      },
      include: { entitlements: true },
    });

    await audit(this.prisma, this.audit, actor, "PLAN_CREATED", "SUBSCRIPTION", "SubscriptionPlan", plan.id, null, {
      code: plan.code,
      name: plan.name,
      moduleKeys: body.moduleKeys,
    });
    return plan;
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Update a subscription plan", description: "Update a subscription plan. Authentication: Bearer JWT (platform staff only). Required permission: plans.write." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String, example: "plan_xyz789" })
  @ApiBody({ type: UpdatePlanDto, required: true, schema: { example: { name: "Pro Plus", priceMonthly: 14900, priceYearly: 149000, maxUsers: 50, isActive: true } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "plan_xyz789", code: "pro", name: "Pro Plus", priceMonthly: 14900, priceYearly: 149000, maxUsers: 50, isActive: true, entitlements: [] }, message: "Plan updated" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Plan not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Put("plans/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update Plan (plans/:id)", description: "plans/:id" })
@ApiOperation({ summary: "تعديل update Plan (plans/:id)", description: "plans/:id" })

  async updatePlan(@Request() req: any, @Param("id") id: string, @Body() body: UpdatePlanDto) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!plan) {
      throw new NotFoundException("Plan not found");
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.nameAr !== undefined && { nameAr: body.nameAr }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.currency !== undefined && { currency: body.currency }),
        ...(body.priceMonthly !== undefined && { priceMonthly: body.priceMonthly }),
        ...(body.priceYearly !== undefined && { priceYearly: body.priceYearly }),
        ...(body.maxUsers !== undefined && { maxUsers: body.maxUsers }),
        ...(body.maxBranches !== undefined && { maxBranches: body.maxBranches }),
        ...(body.storageQuotaMb !== undefined && { storageQuotaMb: body.storageQuotaMb }),
        ...(body.trialDays !== undefined && { trialDays: body.trialDays }),
        ...(body.isPublic !== undefined && { isPublic: body.isPublic }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
      },
      include: { entitlements: true },
    });

    await audit(this.prisma, this.audit, actor, "PLAN_UPDATED", "SUBSCRIPTION", "SubscriptionPlan", id, null, {
      previousCode: plan.code,
      changes: body,
    });
    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Delete an unused subscription plan", description: "Delete an unused subscription plan. Authentication: Bearer JWT (platform staff only). Required permission: plans.write." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String, example: "plan_xyz789" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { removed: true, code: "pro" }, message: "Plan deleted" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Cannot delete a plan that has active subscriptions" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Plan not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Delete("plans/:id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف delete Plan (plans/:id)", description: "plans/:id" })
@ApiOperation({ summary: "حذف delete Plan (plans/:id)", description: "plans/:id" })

  async deletePlan(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      include: { subscriptions: true, entitlements: true },
    });
    if (!plan) {
      throw new NotFoundException("Plan not found");
    }
    if (plan.subscriptions && plan.subscriptions.length > 0) {
      throw new BadRequestException("Cannot delete a plan that has active subscriptions");
    }

    await this.prisma.subscriptionPlan.delete({ where: { id } });
    await audit(this.prisma, this.audit, actor, "PLAN_DELETED", "SUBSCRIPTION", "SubscriptionPlan", id, null, { code: plan.code });
    return { removed: true, code: plan.code };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Add or enable a module entitlement on a plan", description: "Add or enable a module entitlement on a plan. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "planId", description: "Subscription plan identifier", type: String, example: "plan_xyz789" })
  @ApiParam({ name: "moduleKey", description: "Module catalog key", type: String, example: "finance" })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "ent_abc123", planId: "plan_xyz789", moduleKey: "finance", isIncluded: true }, message: "Entitlement added" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Plan not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("plans/:planId/entitlements/:moduleKey")
  @ApiResponse({ status: 201, description: "Resource created successfully" })
  @ApiResponse({ status: 400, description: "Validation error - invalid fields" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @ApiResponse({ status: 403, description: "Forbidden" })
  @ApiResponse({ status: 404, description: "Resource not found" })
  @ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
  @ApiOperation({ summary: "إنشاء add Plan Entitlement (plans/:planId/entitlements/:moduleKey)", description: "plans/:planId/entitlements/:moduleKey" })
  async addPlanEntitlement(
    @Request() req: any,
    @Param("planId") planId: string,
    @Param("moduleKey") moduleKey: string,
    @Body() body?: PlanEntitlementBodyDto,
  ) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) {
      throw new NotFoundException("Plan not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }

    // Features are validated against the registry and against the module they
    // belong to: a plan row that names real_estate.sales on the finance module
    // would grant nothing and hide the mistake.
    const features = body?.features;
    if (features) {
      for (const key of features) {
        if (!isKnownFeature(key)) throw new BadRequestException(`Unknown feature: ${key}`);
        const feature = FEATURES.find((f) => f.key === key);
        if (feature && feature.moduleKey !== moduleKey) {
          throw new BadRequestException(`Feature ${key} belongs to module ${feature.moduleKey}, not ${moduleKey}`);
        }
      }
    }
    const limits = body?.limits;
    if (limits) {
      for (const key of Object.keys(limits)) {
        if (!isKnownLimit(key)) throw new BadRequestException(`Unknown limit key: ${key}`);
        const value = limits[key];
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
          throw new BadRequestException(`Limit ${key} must be a number of 0 or more (0 means unlimited)`);
        }
      }
    }

    const entitlement = await this.prisma.planEntitlement.upsert({
      where: { planId_moduleKey: { planId, moduleKey } },
      create: {
        planId,
        moduleKey,
        isIncluded: true,
        ...(features ? { features } : {}),
        ...(limits ? { limits: limits as Prisma.InputJsonValue } : {}),
      },
      update: {
        isIncluded: true,
        ...(features ? { features } : {}),
        ...(limits ? { limits: limits as Prisma.InputJsonValue } : {}),
      },
    });
    // A plan row decides access for every company on the plan.
    this.entitlements.invalidateAccessCache();
    await audit(this.prisma, this.audit, actor, "PLAN_ENTITLEMENT_ADDED", "ENTITLEMENT", "PlanEntitlement", entitlement.id, null, {
      planId,
      moduleKey,
      features: features ?? null,
      limits: limits ?? null,
    });
    return entitlement;
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Plans")
  @ApiOperation({ summary: "Remove a module entitlement from a plan", description: "Remove a module entitlement from a plan. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "planId", description: "Subscription plan identifier", type: String, example: "plan_xyz789" })
  @ApiParam({ name: "moduleKey", description: "Module catalog key", type: String, example: "finance" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { removed: true }, message: "Entitlement removed" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Plan entitlement not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Delete("plans/:planId/entitlements/:moduleKey")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove Plan Entitlement (plans/:planId/entitlements/:moduleKey)", description: "plans/:planId/entitlements/:moduleKey" })
@ApiOperation({ summary: "حذف remove Plan Entitlement (plans/:planId/entitlements/:moduleKey)", description: "plans/:planId/entitlements/:moduleKey" })

  async removePlanEntitlement(@Request() req: any, @Param("planId") planId: string, @Param("moduleKey") moduleKey: string) {
    const actor = actorOf(req);
    const entitlement = await this.prisma.planEntitlement.findUnique({
      where: { planId_moduleKey: { planId, moduleKey } },
    });
    if (!entitlement) {
      throw new NotFoundException("Plan entitlement not found");
    }
    await this.prisma.planEntitlement.delete({ where: { planId_moduleKey: { planId, moduleKey } } });
    this.entitlements.invalidateAccessCache();
    await audit(this.prisma, this.audit, actor, "PLAN_ENTITLEMENT_REMOVED", "ENTITLEMENT", "PlanEntitlement", entitlement.id, null, {
      planId,
      moduleKey,
    });
    return { removed: true };
  }

  // =========================================================================
  // Subscriptions
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Subscriptions")
  @ApiOperation({ summary: "List company subscriptions", description: "List company subscriptions. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("subscriptions")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Subscriptions (subscriptions)", description: "subscriptions" })
@ApiOperation({ summary: "عرض list Subscriptions (subscriptions)", description: "subscriptions" })

  async listSubscriptions(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [items, total] = await Promise.all([
      this.prisma.subscription.findMany({
        skip: (p - 1) * l,
        take: l,
        include: { plan: true, company: true },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.subscription.count(),
    ]);
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Subscriptions")
  @ApiOperation({ summary: "Change a company subscription (transactional history)", description: "Change a company subscription (transactional history). Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String, example: "cmp_abc123def456" })
  @ApiBody({ type: ChangeSubscriptionDto, required: true, schema: { example: { planId: "plan_xyz789", status: "ACTIVE", billingInterval: "MONTHLY", reason: "Plan upgrade for growing team" } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "sub_lmn456", companyId: "cmp_abc123def456", planId: "plan_xyz789", status: "ACTIVE", billingInterval: "MONTHLY" }, message: "Subscription changed" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Target plan not found or not active" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Subscription not found for company" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Put("subscriptions/:companyId")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل change Subscription (subscriptions/:companyId)", description: "subscriptions/:companyId" })
@ApiOperation({ summary: "تعديل change Subscription (subscriptions/:companyId)", description: "subscriptions/:companyId" })

  async changeSubscription(@Request() req: any, @Param("companyId") companyId: string, @Body() body: ChangeSubscriptionDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
      include: { plan: { include: { entitlements: true } } },
    });
    if (!subscription) {
      throw new NotFoundException("Subscription not found for company");
    }

    const oldPlanId = subscription.planId;
    const oldStatus = subscription.status;

    // Validate plan exists and is active if changing plan
    let newPlanId = subscription.planId;
    if (body.planId && body.planId !== subscription.planId) {
      const newPlan = await this.prisma.subscriptionPlan.findUnique({ where: { id: body.planId } });
      if (!newPlan || !newPlan.isActive) {
        throw new BadRequestException("Target plan not found or not active");
      }
      newPlanId = newPlan.id;
    }

    const newStatus = body.status ?? subscription.status;
    const billingInterval = body.billingInterval ?? subscription.billingInterval;

    // A lapsed subscription closes the tenant's data the same way a suspended
    // company does, so it carries the same notice - written in the same
    // transaction as the status, never one without the other.
    let notified = 0;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (newStatus !== oldStatus && ["PAST_DUE", "SUSPENDED", "EXPIRED"].includes(String(newStatus))) {
        notified = await notifyCompanyClosing(tx, companyId, "SUBSCRIPTION_STATUS", String(newStatus));
      }
      const sub = await tx.subscription.update({
        where: { companyId },
        data: {
          planId: newPlanId,
          status: newStatus,
          billingInterval,
          ...(body.status === "SUSPENDED" && { suspendedAt: new Date() }),
          ...(body.status === "ACTIVE" && { suspendedAt: null }),
        },
        include: { plan: true },
      });

      if (newPlanId !== oldPlanId || newStatus !== oldStatus) {
        await tx.subscriptionHistory.create({
          data: {
            subscriptionId: sub.id,
            companyId,
            oldPlanId,
            newPlanId,
            oldStatus,
            newStatus,
            reason: body.reason ?? "",
            actorUserId: actor.actorId,
          },
        });
      }
      return sub;
    });

    await audit(this.prisma, this.audit, actor, "SUBSCRIPTION_CHANGED", "SUBSCRIPTION", "Subscription", updated.id, companyId, {
      previousPlanId: oldPlanId,
      newPlanId,
      previousStatus: oldStatus,
      newStatus,
      reason: body.reason,
      notified,
    });
    return updated;
  }

  // =========================================================================
  // Module Catalog
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Module Catalog")
  @ApiOperation({ summary: "List module catalog entries", description: "List module catalog entries. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "isActive", required: false, type: String, description: "Filter by active state (true/false)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("modules")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Modules (modules)", description: "modules" })
@ApiOperation({ summary: "عرض list Modules (modules)", description: "modules" })

  async listModules(@Query("isActive") isActive?: string) {
    const where = isActive !== undefined ? { isActive: isActive === "true" } : {};
    const rows = await this.prisma.moduleCatalog.findMany({
      where,
      include: { planEntitlements: true, companyModules: { take: 5 } },
      orderBy: { key: "asc" },
    });
    // the platform screen binds `enabled`; the column is isActive
    return rows.map((row) => ({ ...row, enabled: row.isActive, version: "1.0.0" }));
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Module Catalog")
  @ApiOperation({ summary: "Create a module catalog entry", description: "Create a module catalog entry. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiBody({ type: UpsertModuleDto, required: true, schema: { example: { key: "real_estate", name: "Real Estate", nameAr: "العقارات", description: "Real estate management module", category: "OPERATIONS", icon: "building", isActive: true } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "mod_real_estate", key: "real_estate", name: "Real Estate", nameAr: "العقارات", description: "Real estate management module", category: "OPERATIONS", icon: "building", isActive: true }, message: "Module created" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: 'Module with key "real_estate" already exists' } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Module key already exists" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("modules")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Module (modules)", description: "modules" })
@ApiOperation({ summary: "إنشاء create Module (modules)", description: "modules" })

  async createModule(@Request() req: any, @Body() body: UpsertModuleDto) {
    const actor = actorOf(req);
    const existing = await this.prisma.moduleCatalog.findUnique({ where: { key: body.key } });
    if (existing) {
      throw new BadRequestException(`Module with key "${body.key}" already exists`);
    }

    const module = await this.prisma.moduleCatalog.create({
      data: {
        key: body.key,
        name: body.name,
        nameAr: body.nameAr ?? "",
        description: body.description ?? "",
        category: body.category ?? "CORE",
        isActive: body.isActive ?? true,
      },
    });
    await audit(this.prisma, this.audit, actor, "MODULE_CATALOG_CREATED", "ENTITLEMENT", "ModuleCatalog", module.id, null, {
      key: module.key,
      name: module.name,
    });
    return module;
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Module Catalog")
  @ApiOperation({ summary: "Update a module catalog entry", description: "Update a module catalog entry. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String, example: "mod_real_estate" })
  @ApiBody({ type: UpsertModuleDto, description: "Partial update; only supplied fields are changed.", required: true, schema: { example: { name: "Real Estate Pro", isActive: true } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "mod_real_estate", key: "real_estate", name: "Real Estate Pro", isActive: true }, message: "Module updated" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Module not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Put("modules/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update Module (modules/:id)", description: "modules/:id" })
@ApiOperation({ summary: "تعديل update Module (modules/:id)", description: "modules/:id" })

  async updateModule(@Request() req: any, @Param("id") id: string, @Body() body: Partial<UpsertModuleDto>) {
    const actor = actorOf(req);
    const module = await this.prisma.moduleCatalog.findUnique({ where: { id } });
    if (!module) {
      throw new NotFoundException("Module not found");
    }

    const updated = await this.prisma.moduleCatalog.update({
      where: { id },
      data: {
        ...(body.key !== undefined && { key: body.key }),
        ...(body.name !== undefined && { name: body.name }),
        ...(body.nameAr !== undefined && { nameAr: body.nameAr }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.category !== undefined && { category: body.category }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
      },
    });
    await audit(this.prisma, this.audit, actor, "MODULE_CATALOG_UPDATED", "ENTITLEMENT", "ModuleCatalog", id, null, {
      key: module.key,
      changes: body,
    });
    return updated;
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Module Catalog")
  @ApiOperation({ summary: "Delete an unused module catalog entry", description: "Delete an unused module catalog entry. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String, example: "mod_real_estate" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { removed: true, key: "real_estate" }, message: "Module deleted" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Cannot delete a module that is configured for one or more companies" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Module not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Delete("modules/:id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف delete Module (modules/:id)", description: "modules/:id" })
@ApiOperation({ summary: "حذف delete Module (modules/:id)", description: "modules/:id" })

  async deleteModule(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const module = await this.prisma.moduleCatalog.findUnique({
      where: { id },
      include: { companyModules: true, planEntitlements: true, platformOverrides: true },
    });
    if (!module) {
      throw new NotFoundException("Module not found");
    }
    if (module.companyModules && module.companyModules.length > 0) {
      throw new BadRequestException("Cannot delete a module that is configured for one or more companies");
    }
    if (module.planEntitlements && module.planEntitlements.length > 0) {
      throw new BadRequestException("Cannot delete a module that is referenced by plan entitlements");
    }

    await this.prisma.moduleCatalog.delete({ where: { id } });
    await audit(this.prisma, this.audit, actor, "MODULE_CATALOG_DELETED", "ENTITLEMENT", "ModuleCatalog", id, null, { key: module.key });
    return { removed: true, key: module.key };
  }

  // =========================================================================
  // Company Module Activation
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Company Modules")
  @ApiOperation({ summary: "List modules configured for a company", description: "List modules configured for a company. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("company-modules/:companyId")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Company Modules (company-modules/:companyId)", description: "company-modules/:companyId" })
@ApiOperation({ summary: "عرض list Company Modules (company-modules/:companyId)", description: "company-modules/:companyId" })

  async listCompanyModules(@Param("companyId") companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const rows = await this.prisma.companyModule.findMany({
      where: { companyId },
      include: { module: true },
      orderBy: { moduleKey: "asc" },
    });
    // the screen binds `enabled` plus who/when last overrode the module
    const overrides = await this.prisma.platformModuleOverride.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      select: { moduleKey: true, overrideType: true, actorUserId: true, createdAt: true },
    });
    const latest = new Map<string, (typeof overrides)[number]>();
    for (const o of overrides) if (!latest.has(o.moduleKey)) latest.set(o.moduleKey, o);
    return rows.map((row) => {
      const o = latest.get(row.moduleKey);
      return {
        ...row,
        enabled: row.isEnabled,
        overriddenAt: o?.createdAt ?? null,
        overriddenBy: o?.actorUserId ?? null,
        overrideType: o?.overrideType ?? null,
      };
    });
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Company Modules")
  @ApiOperation({ summary: "Enable a module for a company (entitlement-gated)", description: "Enable a module for a company (entitlement-gated). Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String, example: "cmp_abc123def456" })
  @ApiParam({ name: "moduleKey", description: "Module catalog key", type: String, example: "finance" })
  @ApiBody({ type: ToggleCompanyModuleDto, required: false, schema: { example: { isEnabled: true } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "cm_xyz789", companyId: "cmp_abc123def456", moduleKey: "finance", isEnabled: true }, message: "Module enabled" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Company has no subscription; cannot activate modules" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Module \"finance\" is not included in the company's plan entitlement" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Company not found" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("company-modules/:companyId/:moduleKey/enable")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء enable Company Module (company-modules/:companyId/:moduleKey/enable)", description: "company-modules/:companyId/:moduleKey/enable" })
@ApiOperation({ summary: "إنشاء enable Company Module (company-modules/:companyId/:moduleKey/enable)", description: "company-modules/:companyId/:moduleKey/enable" })

  async enableCompanyModule(@Request() req: any, @Param("companyId") companyId: string, @Param("moduleKey") moduleKey: string, @Body() body?: ToggleCompanyModuleDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }

    // Subscription lifecycle gating — a suspended/expired company cannot activate modules.
    const sub = await this.prisma.subscription.findUnique({ where: { companyId }, include: { plan: { include: { entitlements: true } } } });
    if (!sub) {
      throw new BadRequestException("Company has no subscription; cannot activate modules");
    }
    if (sub.status === "SUSPENDED" || sub.status === "EXPIRED") {
      throw new ForbiddenException(`Cannot activate modules: company subscription is ${sub.status}`);
    }
    if (sub.status === "CANCELLED" && sub.currentPeriodEnd <= new Date()) {
      throw new ForbiddenException("Cannot activate modules: company subscription has expired");
    }

    // The switch has to work in both directions: disable writes a DENY override
    // that wins over the plan, so enable has to clear it BEFORE the plan check.
    // Otherwise a module switched off from this console can never be switched
    // back on: enable would answer 403 for a module the plan does not include,
    // and the console would be a one-way door. Restoring a toggle is not a new
    // grant, so a cleared DENY does not need plan entitlement; the tenant still
    // gets 403 afterwards, with reason PLAN_NOT_INCLUDED, which is the truth.
    const existingOverride = await this.prisma.platformModuleOverride.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    const denyIsActive =
      existingOverride?.overrideType === "DENY" &&
      (!existingOverride.startsAt || existingOverride.startsAt <= new Date()) &&
      (!existingOverride.expiresAt || existingOverride.expiresAt > new Date());
    if (denyIsActive) {
      await this.prisma.platformModuleOverride.delete({
        where: { companyId_moduleKey: { companyId, moduleKey } },
      });
    }

    // Plan entitlement check
    const planEnts = (sub.plan as any)?.entitlements ?? [];
    const entitled = planEnts.some((e: any) => e.moduleKey === moduleKey && e.isIncluded);
    if (!entitled && !denyIsActive) {
      // Check for a platform GRANT override
      const activeOverride = existingOverride && (!existingOverride.startsAt || existingOverride.startsAt <= new Date()) && (!existingOverride.expiresAt || existingOverride.expiresAt > new Date());
      if (!activeOverride || existingOverride.overrideType !== "GRANT") {
        throw new ForbiddenException(`Module "${module.name}" is not included in the company's plan entitlement`);
      }
    }

    // Company status gating
    if (company.status === "SUSPENDED" || company.status === "ARCHIVED") {
      throw new ForbiddenException(`Cannot activate modules: company is ${company.status}`);
    }

    // A module that posts money needs its accounts, and the chart was seeded at
    // company creation: an account added later never reached the companies that
    // already existed. Enabling the module brings its accounts with it, in the
    // same transaction as the switch, so a company can never be running a
    // module whose first posting fails on a missing account. Idempotent: an
    // account the company already has is left untouched.
    const cm = await enableModuleRow(this.prisma, {
      companyId,
      moduleKey,
      actorUserId: actor.actorId,
      currency: (company as { currency?: string }).currency ?? null,
    });

    await audit(this.prisma, this.audit, actor, "MODULE_ENABLED", "TENANT_LIFECYCLE", "CompanyModule", cm.id, companyId, {
      moduleKey,
      companyId,
      actor: actor.actorId,
    });
    return cm;
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Company Modules")
  @ApiOperation({ summary: "Disable a module for a company", description: "Disable a module for a company. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String, example: "cmp_abc123def456" })
  @ApiParam({ name: "moduleKey", description: "Module catalog key", type: String, example: "finance" })
  @ApiBody({ type: ToggleCompanyModuleDto, required: false, schema: { example: { isEnabled: false } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "cm_xyz789", companyId: "cmp_abc123def456", moduleKey: "finance", isEnabled: false }, message: "Module disabled" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Module is not active in the global catalog" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Module \"finance\" is platform-denied for this company" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Company module configuration not found" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("company-modules/:companyId/:moduleKey/disable")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء disable Company Module (company-modules/:companyId/:moduleKey/disable)", description: "company-modules/:companyId/:moduleKey/disable" })
@ApiOperation({ summary: "إنشاء disable Company Module (company-modules/:companyId/:moduleKey/disable)", description: "company-modules/:companyId/:moduleKey/disable" })

  async disableCompanyModule(@Request() req: any, @Param("companyId") companyId: string, @Param("moduleKey") moduleKey: string, @Body() body?: ToggleCompanyModuleDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }
    if (module.isActive === false) {
      throw new BadRequestException("Module is not active in the global catalog");
    }

    // Platform DENY overrides take precedence — cannot enable while denied, but can disable.
    const override = await this.prisma.platformModuleOverride.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    const activeOverride = override && (!override.startsAt || override.startsAt <= new Date()) && (!override.expiresAt || override.expiresAt > new Date());
    if (activeOverride && override.overrideType === "DENY") {
      throw new ForbiddenException(`Module "${module.name}" is platform-denied for this company`);
    }

    // A tenant that never had a row for this module can still be denied it: the
    // operator's switch is about the tenant, not about the row's existence.
    const updated = await this.prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      create: { companyId, moduleKey, isEnabled: false, updatedByUserId: actor.actorId },
      update: { isEnabled: false, updatedByUserId: actor.actorId },
    });

    // The row alone is not enough: a core module is allowed on every plan, so
    // explainAccess answers ALLOWED before it ever looks at the company toggle
    // and the module keeps answering 200 after "disabled". A platform DENY
    // override is checked first for every module, core included, so switching a
    // module off here actually switches it off.
    await this.prisma.platformModuleOverride.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      update: {
        overrideType: "DENY",
        reason: "disabled from the platform console",
        actorUserId: actor.actorId,
        startsAt: new Date(),
        expiresAt: null,
      },
      create: {
        companyId,
        moduleKey,
        overrideType: "DENY",
        reason: "disabled from the platform console",
        actorUserId: actor.actorId,
      },
    });

    await audit(this.prisma, this.audit, actor, "MODULE_DISABLED", "TENANT_LIFECYCLE", "CompanyModule", updated.id, companyId, {
      moduleKey,
      companyId,
      actor: actor.actorId,
    });
    return updated;
  }

  // =========================================================================
  // Platform Module Overrides
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Overrides")
  @ApiOperation({ summary: "List platform module overrides", description: "List platform module overrides. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("overrides")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Overrides (overrides)", description: "overrides" })
@ApiOperation({ summary: "عرض list Overrides (overrides)", description: "overrides" })

  async listOverrides(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [items, total] = await Promise.all([
      this.prisma.platformModuleOverride.findMany({
        skip: (p - 1) * l,
        take: l,
        include: { company: true, module: true },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.platformModuleOverride.count(),
    ]);
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("overrides.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Overrides")
  @ApiOperation({ summary: "Create or update a platform module override", description: "Create or update a platform module override. Authentication: Bearer JWT (platform staff only). Required permission: overrides.write." })
  @ApiBody({ type: PlatformOverrideDto, required: true, schema: { example: { companyId: "cmp_abc123def456", moduleKey: "crm", overrideType: "GRANT", reason: "Granted CRM module for enterprise trial", expiresAt: "2027-12-31T23:59:59Z" } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "ovr_abc123", companyId: "cmp_abc123def456", moduleKey: "crm", overrideType: "GRANT", reason: "Granted CRM module for enterprise trial", expiresAt: "2027-12-31T23:59:59Z" }, message: "Override created" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Company not found" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("overrides")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Override (overrides)", description: "overrides" })
@ApiOperation({ summary: "إنشاء create Override (overrides)", description: "overrides" })

  async createOverride(@Request() req: any, @Body() body: PlatformOverrideDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: body.companyId } });
    if (!company) {
      throw new NotFoundException("Company not found");
    }
    const module = await this.prisma.moduleCatalog.findUnique({ where: { key: body.moduleKey } });
    if (!module) {
      throw new NotFoundException("Module not found in catalog");
    }

    const override = await this.prisma.platformModuleOverride.upsert({
      where: { companyId_moduleKey: { companyId: body.companyId, moduleKey: body.moduleKey } },
      create: {
        companyId: body.companyId,
        moduleKey: body.moduleKey,
        overrideType: body.overrideType,
        reason: body.reason ?? "",
        actorUserId: actor.actorId,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      },
      update: {
        overrideType: body.overrideType,
        reason: body.reason ?? "",
        actorUserId: actor.actorId,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        updatedAt: new Date(),
      },
    });
    this.entitlements.invalidateAccessCache(body.companyId);
    await audit(this.prisma, this.audit, actor, "OVERRIDE_CREATE", "ENTITLEMENT", "PlatformModuleOverride", override.id, body.companyId, {
      moduleKey: body.moduleKey,
      overrideType: body.overrideType,
      reason: body.reason,
    });
    return override;
  }

  @PlatformOnly()
  @RequirePlatformPermission("overrides.write")
  @ApiTags("Platform", "Overrides")
  @ApiOperation({
    summary: "Revoke a module override",
    description:
      "Removes the platform's GRANT or DENY for one module on one company, so the plan decides again. " +
      "The row is deleted and the decision is audited with what it was.",
  })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String })
  @ApiParam({ name: "moduleKey", description: "Module catalog key", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @Delete("overrides/:companyId/:moduleKey")
  async revokeOverride(
    @Request() req: any,
    @Param("companyId") companyId: string,
    @Param("moduleKey") moduleKey: string,
  ) {
    const actor = actorOf(req);
    const existing = await this.prisma.platformModuleOverride.findUnique({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    if (!existing) {
      throw new NotFoundException("Override not found");
    }
    await this.prisma.platformModuleOverride.delete({
      where: { companyId_moduleKey: { companyId, moduleKey } },
    });
    this.entitlements.invalidateAccessCache(companyId);
    await audit(
      this.prisma,
      this.audit,
      actor,
      "OVERRIDE_REVOKED",
      "ENTITLEMENT",
      "PlatformModuleOverride",
      existing.id,
      companyId,
      { moduleKey, overrideType: existing.overrideType, reason: existing.reason },
    );
    return { revoked: true, companyId, moduleKey };
  }

  @PlatformOnly()
  @RequirePlatformPermission("overrides.read")
  @ApiTags("Platform", "Entitlements")
  @ApiOperation({
    summary: "The feature registry and limit keys the backend enforces",
    description: "What a plan row may name in features and limits, with the module each key belongs to.",
  })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @Get("features")
  async listFeatures() {
    return { features: FEATURES, limits: LIMIT_LABELS };
  }

  @PlatformOnly()
  @RequirePlatformPermission("subscriptions.read")
  @ApiTags("Platform", "Subscriptions")
  @ApiOperation({
    summary: "Subscription requests from tenants",
    description: "Renewals, plan changes and add-on requests waiting for a decision, newest first.",
  })
  @ApiQuery({ name: "status", required: false, enum: ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @Get("subscription-requests")
  async listSubscriptionRequests(
    @Query("status") status?: string,
    @Query("page") page = "1",
    @Query("limit") limit = "20",
  ) {
    return this.subscriptionRequests.listForPlatform(
      (status as any) || undefined,
      parseInt(page, 10) || 1,
      parseInt(limit, 10) || 20,
    );
  }

  @PlatformOnly()
  @RequirePlatformPermission("subscriptions.write")
  @ApiTags("Platform", "Subscriptions")
  @ApiOperation({
    summary: "Approve a subscription request",
    description:
      "Runs the real lifecycle for what was asked: renewal extends the paid period, a plan change moves the " +
      "plan, an add-on becomes a platform GRANT. Audited.",
  })
  @ApiParam({ name: "id", description: "Subscription request id", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @Post("subscription-requests/:id/approve")
  @HttpCode(HttpStatus.OK)
  async approveSubscriptionRequest(
    @Request() req: any,
    @Param("id") id: string,
    @Body() body?: { note?: string },
  ) {
    const actor = actorOf(req);
    const result = await this.subscriptionRequests.approve(id, {
      actorId: actor.actorId,
      actorEmail: actor.actorEmail,
      note: body?.note,
    });
    await audit(
      this.prisma,
      this.audit,
      actor,
      "SUBSCRIPTION_REQUEST_APPROVED",
      "SUBSCRIPTION",
      "SubscriptionRequest",
      id,
      result.request.companyId,
      { kind: result.request.kind, targetPlanId: result.request.targetPlanId, moduleKey: result.request.moduleKey },
    );
    return result;
  }

  @PlatformOnly()
  @RequirePlatformPermission("subscriptions.write")
  @ApiTags("Platform", "Subscriptions")
  @ApiOperation({ summary: "Reject a subscription request", description: "Closes the request with the platform's reason. Audited." })
  @ApiParam({ name: "id", description: "Subscription request id", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @Post("subscription-requests/:id/reject")
  @HttpCode(HttpStatus.OK)
  async rejectSubscriptionRequest(
    @Request() req: any,
    @Param("id") id: string,
    @Body() body?: { note?: string },
  ) {
    const actor = actorOf(req);
    const request = await this.subscriptionRequests.reject(id, {
      actorId: actor.actorId,
      actorEmail: actor.actorEmail,
      note: body?.note,
    });
    await audit(
      this.prisma,
      this.audit,
      actor,
      "SUBSCRIPTION_REQUEST_REJECTED",
      "SUBSCRIPTION",
      "SubscriptionRequest",
      id,
      request.companyId,
      { kind: request.kind, note: body?.note ?? "" },
    );
    return request;
  }

  @PlatformOnly()
  @RequirePlatformPermission("subscriptions.read")
  @ApiTags("Platform", "Subscriptions")
  @ApiOperation({
    summary: "Who the period-end policy would close, before it is switched on",
    description:
      "Read-only dry run of the subscription period-end rule: every ACTIVE, PAST_DUE or GRACE_PERIOD company " +
      "whose grace has already run out, with the date it ran out. Nothing is written and nothing is blocked " +
      "by reading this; the switch itself is PlatformSetting subscription.enforcePeriodEnd.",
  })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @Get("subscriptions/period-end-dry-run")
  async periodEndDryRun(@Query("limit") limit = "200") {
    return this.entitlements.periodEndDryRun(parseInt(limit, 10) || 200);
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Audit")
  @ApiOperation({ summary: "List platform audit log entries", description: "List platform audit log entries. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("audit")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Audit (audit)", description: "audit" })
@ApiOperation({ summary: "عرض list Audit (audit)", description: "audit" })

  async listAudit(@Query("page") page = "1", @Query("limit") limit = "20") {
    return this.audit.list(parseInt(page, 10) || 1, parseInt(limit, 10) || 20);
  }

  // =========================================================================
  // Global User Directory — privileged mutations (NestJS + Prisma only)
  // =========================================================================

  @PlatformOnly()
  @RequirePlatformPermission("users.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Global Users")
  @ApiOperation({ summary: "Change a tenant user's membership status (self-protected)", description: "Change a tenant user's membership status (self-protected). Authentication: Bearer JWT (platform staff only). Required permission: users.write." })
  @ApiParam({ name: "userId", description: "User identifier", type: String, example: "usr_abc123def456" })
  @ApiBody({ type: ChangeUserStatusDto, required: true, schema: { example: { status: "SUSPENDED" } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "usr_abc123def456", status: "SUSPENDED", companyId: "cmp_abc123def456" }, message: "User status updated" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Platform administrators cannot modify their own tenant identity here" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "User membership not found" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Patch("users/:userId/status")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change User Status (users/:userId/status)", description: "users/:userId/status" })
@ApiOperation({ summary: "تعديل جزئي change User Status (users/:userId/status)", description: "users/:userId/status" })

  async changeUserStatus(
    @Request() req: any,
    @Param("userId") userId: string,
    @Body() body: ChangeUserStatusDto,
  ) {
    const actor = actorOf(req);
    if (userId === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot modify their own tenant identity here");
    }

    const membership = await this.prisma.companyMembership.findUnique({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException("User membership not found");
    }

    const previousStatus = membership.status;
    const updated = await this.memberships.changeByPlatform(membership, { status: body.status });

    await audit(
      this.prisma,
      this.audit,
      actor,
      "USER_STATUS_CHANGED",
      "SECURITY",
      "User",
      userId,
      membership.companyId,
      { previousStatus, newStatus: body.status, membershipId: updated.id },
    );

    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("users.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Global Users")
  @ApiOperation({ summary: "Change a tenant user's role (self-protected)", description: "Change a tenant user's role (self-protected). Authentication: Bearer JWT (platform staff only). Required permission: users.write." })
  @ApiParam({ name: "userId", description: "User identifier", type: String, example: "usr_abc123def456" })
  @ApiBody({ type: ChangeUserRoleDto, required: true, schema: { example: { role: "MANAGER" } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "usr_abc123def456", role: "MANAGER", companyId: "cmp_abc123def456" }, message: "User role updated" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Platform administrators cannot modify their own tenant identity here" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "User membership not found" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Patch("users/:userId/role")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change User Role (users/:userId/role)", description: "users/:userId/role" })
@ApiOperation({ summary: "تعديل جزئي change User Role (users/:userId/role)", description: "users/:userId/role" })

  async changeUserRole(
    @Request() req: any,
    @Param("userId") userId: string,
    @Body() body: ChangeUserRoleDto,
  ) {
    const actor = actorOf(req);
    if (userId === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot modify their own tenant identity here");
    }

    const membership = await this.prisma.companyMembership.findUnique({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException("User membership not found");
    }

    const previousRole = membership.role;
    const updated = await this.memberships.changeByPlatform(membership, { role: body.role });

    await audit(
      this.prisma,
      this.audit,
      actor,
      "USER_ROLE_CHANGED",
      "SECURITY",
      "User",
      userId,
      membership.companyId,
      { previousRole, newRole: body.role, membershipId: updated.id },
    );

    return updated;
  }

  // =========================================================================
  // Platform Staff (users with isPlatformAdmin = true) — NestJS + Prisma only
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Staff")
  @ApiOperation({ summary: "List platform staff", description: "List platform staff. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiQuery({ name: "search", required: false, type: String, description: "Case-insensitive text search" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("staff")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Staff (staff)", description: "staff" })
@ApiOperation({ summary: "عرض list Staff (staff)", description: "staff" })

  async listStaff(
    @Query("page") page = "1",
    @Query("limit") limit = "20",
    @Query("search") search?: string,
  ) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = { isPlatformAdmin: true, deletedAt: null };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        select: { id: true, name: true, nameAr: true, email: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: rows, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("staff.manage")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Staff")
  @ApiOperation({ summary: "Create a platform staff account", description: "Create a platform staff account. Authentication: Bearer JWT (platform staff only). Required permission: staff.manage." })
  @ApiBody({ type: CreatePlatformStaffDto, required: true, schema: { example: { name: "Sara Ahmed", email: "sara@d-arrow.local", role: "PLATFORM_ADMIN", password: "D-Arrow@2026!Secure" } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "usr_staff_456", name: "Sara Ahmed", email: "sara@d-arrow.local", platformRole: "PLATFORM_ADMIN", isPlatformAdmin: true, createdAt: "2026-12-20T12:00:00.000Z" }, message: "Platform staff created" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 409, description: "Email already exists", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Post("staff")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Staff (staff)", description: "staff" })
@ApiOperation({ summary: "إنشاء create Staff (staff)", description: "staff" })

  async createStaff(@Request() req: any, @Body() body: CreatePlatformStaffDto) {
    const actor = actorOf(req);
    const name = body.name.trim();
    const email = body.email.trim().toLowerCase();
    if (!name) throw new BadRequestException("Name is required");

    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException(`A user with email ${email} already exists`);

    const passwordHash = await bcrypt.hash(body.password, 12);
    try {
      const created = await this.prisma.user.create({
        data: {
          id: uuidv4(),
          email,
          name,
          nameAr: body.nameAr?.trim() || "",
          passwordHash,
          isPlatformAdmin: true,
          platformRole: body.role,
          onboardingStatus: "active",
        },
        select: {
          id: true,
          name: true,
          nameAr: true,
          email: true,
          avatar: true,
          isPlatformAdmin: true,
          platformRole: true,
          createdAt: true,
        },
      });
      await audit(this.prisma, this.audit, actor, "STAFF_CREATED", "SECURITY", "User", created.id, null, {
        email,
        platformRole: body.role,
      });
      return created;
    } catch (error: any) {
      if (error?.code === "P2002") throw new ConflictException(`A user with email ${email} already exists`);
      throw error;
    }
  }

  // =========================================================================
  // Platform Sessions (RefreshToken rows for platform staff)
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Sessions")
  @ApiOperation({ summary: "List platform staff sessions", description: "List platform staff sessions. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("sessions")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Sessions (sessions)", description: "sessions" })
@ApiOperation({ summary: "عرض list Sessions (sessions)", description: "sessions" })

  async listSessions(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const now = new Date();
    const [rows, total] = await Promise.all([
      this.prisma.refreshToken.findMany({
        where: { user: { isPlatformAdmin: true } },
        skip: (p - 1) * l,
        take: l,
        select: { id: true, userId: true, expiresAt: true, createdAt: true, user: { select: { email: true, name: true } } },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.refreshToken.count({ where: { user: { isPlatformAdmin: true } } }),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.name,
      userEmail: r.user.email,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      status: r.expiresAt > now ? "ACTIVE" : "EXPIRED",
    }));
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("sessions.revoke")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Sessions")
  @ApiOperation({ summary: "Revoke a platform staff refresh session", description: "Revoke a platform staff refresh session. Authentication: Bearer JWT (platform staff only). Required permission: sessions.revoke." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Delete("sessions/:id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف revoke Session (sessions/:id)", description: "sessions/:id" })
@ApiOperation({ summary: "حذف revoke Session (sessions/:id)", description: "sessions/:id" })

  async revokeSession(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const session = await this.prisma.refreshToken.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!session) throw new NotFoundException("Session not found");
    await this.prisma.refreshToken.delete({ where: { id } });
    await audit(this.prisma, this.audit, actor, "SESSION_REVOKED", "SECURITY", "RefreshToken", id, null, {
      userEmail: session.user.email,
    });
    return { revoked: true };
  }

  // =========================================================================
  // Impersonation / Support Access (controlled, audited, mandatory expiry)
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Impersonation")
  @ApiOperation({ summary: "List impersonation sessions", description: "List impersonation sessions. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("impersonation")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Impersonation (impersonation)", description: "impersonation" })
@ApiOperation({ summary: "عرض list Impersonation (impersonation)", description: "impersonation" })

  async listImpersonation(@Query("page") page = "1", @Query("limit") limit = "20") {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const [rows, total] = await Promise.all([
      this.prisma.impersonationSession.findMany({
        skip: (p - 1) * l,
        take: l,
        include: { targetCompany: { select: { name: true } } },
        orderBy: { startedAt: "desc" },
      }),
      this.prisma.impersonationSession.count(),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      companyId: r.targetCompanyId,
      companyName: r.targetCompany.name,
      targetUserId: r.targetUserId,
      reason: r.reason,
      startedAt: r.startedAt,
      expiresAt: r.expiresAt,
      revokedAt: r.revokedAt,
      status: r.revokedAt ? "REVOKED" : r.expiresAt > new Date() ? "ACTIVE" : "EXPIRED",
    }));
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  @RequirePlatformPermission("impersonation.start")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Impersonation")
  @ApiOperation({ summary: "Start an audited impersonation session", description: "Start an audited impersonation session. Authentication: Bearer JWT (platform staff only). Required permission: impersonation.start." })
  @ApiBody({ type: StartImpersonationDto, required: true, schema: { example: { companyId: "cmp_abc123def456", targetUserId: "usr_target_789", reason: "Support ticket investigation" } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "imp_xyz789", expiresAt: "2026-12-09T17:00:00Z", companyName: "Demo Company" }, message: "Impersonation session started" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "A reason (min 3 chars) is required to start impersonation" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("impersonation")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء start Impersonation (impersonation)", description: "impersonation" })
@ApiOperation({ summary: "إنشاء start Impersonation (impersonation)", description: "impersonation" })

  async startImpersonation(@Request() req: any, @Body() body: StartImpersonationDto) {
    const actor = actorOf(req);
    if (!body.reason || body.reason.trim().length < 3) {
      throw new BadRequestException("A reason (min 3 chars) is required to start impersonation");
    }
    const company = await this.prisma.company.findUnique({ where: { id: body.companyId } });
    if (!company) throw new NotFoundException("Company not found");

    const tokenHash = randomBytes(32).toString("hex");
    const session = await this.prisma.impersonationSession.create({
      data: {
        platformAdminId: actor.actorId,
        targetCompanyId: body.companyId,
        targetUserId: body.targetUserId ?? null,
        reason: body.reason.trim(),
        sessionTokenHash: tokenHash,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        ipAddress: actor.ip,
        userAgent: actor.ua,
      },
    });
    await audit(this.prisma, this.audit, actor, "IMPERSONATION_STARTED", "SECURITY", "ImpersonationSession", session.id, body.companyId, {
      companyName: company.name,
      reason: body.reason,
    });
    return { id: session.id, expiresAt: session.expiresAt, companyName: company.name };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Impersonation")
  @ApiOperation({ summary: "Stop an impersonation session", description: "Stop an impersonation session. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Post("impersonation/:id/stop")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء stop Impersonation (impersonation/:id/stop)", description: "impersonation/:id/stop" })
@ApiOperation({ summary: "إنشاء stop Impersonation (impersonation/:id/stop)", description: "impersonation/:id/stop" })

  async stopImpersonation(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const session = await this.prisma.impersonationSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException("Impersonation session not found");
    if (session.revokedAt) return { stopped: true, alreadyRevoked: true };
    await this.prisma.impersonationSession.update({
      where: { id },
      data: { revokedAt: new Date(), revocationReason: "Stopped by platform admin" },
    });
    await audit(this.prisma, this.audit, actor, "IMPERSONATION_ENDED", "SECURITY", "ImpersonationSession", id, session.targetCompanyId, {});
    return { stopped: true };
  }

  // =========================================================================
  // Onboarding / Usage / Health / Invoices (read-only operational views)
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Onboarding")
  @ApiOperation({ summary: "Get onboarding funnel view", description: "Get onboarding funnel view. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("onboarding")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Onboarding (onboarding)", description: "onboarding" })
@ApiOperation({ summary: "عرض get Onboarding (onboarding)", description: "onboarding" })

  async getOnboarding(@Query("limit") limit = "100") {
    return this.ops.getOnboarding(Math.min(200, Math.max(1, parseInt(limit, 10) || 100)));
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Usage")
  @ApiOperation({ summary: "Get platform usage view", description: "Get platform usage view. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("usage")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Usage (usage)", description: "usage" })
@ApiOperation({ summary: "عرض get Usage (usage)", description: "usage" })

  async getUsage(@Query("limit") limit = "100") {
    return this.ops.getUsage(Math.min(200, Math.max(1, parseInt(limit, 10) || 100)));
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Health")
  @ApiOperation({ summary: "Get platform health view", description: "Get platform health view. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("health")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Health (health)", description: "health" })
@ApiOperation({ summary: "عرض get Health (health)", description: "health" })

  async getHealth() {
    return this.ops.getHealth();
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Invoices")
  @ApiOperation({ summary: "List platform invoices", description: "List platform invoices. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiQuery({ name: "status", required: false, type: String, description: "Filter by status" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("invoices")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Invoices (invoices)", description: "invoices" })
@ApiOperation({ summary: "عرض list Invoices (invoices)", description: "invoices" })

  async listInvoices(@Query("page") page = "1", @Query("limit") limit = "20", @Query("status") status?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = { deletedAt: null };
    if (status) where.status = status as any;
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        include: { company: { select: { name: true } } },
        orderBy: { issueDate: "desc" },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      invoiceNumber: r.invoiceNumber,
      companyId: r.companyId,
      companyName: r.company?.name ?? "",
      status: r.status,
      currency: r.currency,
      grandTotal: r.grandTotal,
      amountPaid: r.amountPaid,
      issueDate: r.issueDate,
      dueDate: r.dueDate,
      // the console reads these names
      amount: r.grandTotal,
      issuedAt: r.issueDate,
      dueAt: r.dueDate,
      items: [],
    }));
    return { items, total, page: p, limit: l };
  }

  // =========================================================================
  // Staff role / status management (staff.manage) + Trials + Notifications
  // =========================================================================

  @PlatformOnly()
  @RequirePlatformPermission("staff.manage")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Staff")
  @ApiOperation({ summary: "Change a platform staff role (self-protected)", description: "Change a platform staff role (self-protected). Authentication: Bearer JWT (platform staff only). Required permission: staff.manage." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String, example: "usr_staff_456" })
  @ApiBody({ type: ChangeStaffRoleDto, required: true, schema: { example: { role: "SUPPORT" } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { id: "usr_staff_456", email: "staff@darrow.local", platformRole: "SUPPORT" }, message: "Staff role changed" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Platform administrators cannot change their own role" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Platform staff not found" } } })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto, schema: { example: { statusCode: 409, message: "Conflict with current state" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Patch("staff/:id/role")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change Staff Role (staff/:id/role)", description: "staff/:id/role" })
@ApiOperation({ summary: "تعديل جزئي change Staff Role (staff/:id/role)", description: "staff/:id/role" })

  async changeStaffRole(@Request() req: any, @Param("id") id: string, @Body() body: ChangeStaffRoleDto) {
    const actor = actorOf(req);
    if (id === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot change their own role");
    }
    // Guardrail: an actor may not hand out a role whose permission set exceeds their own.
    {
      const actorRole = resolvePlatformRole(req.user ?? {});
      const actorPerms: readonly string[] = (ROLE_PERMISSIONS as any)[actorRole ?? ""] ?? [];
      const requested: readonly string[] = (ROLE_PERMISSIONS as any)[body.role as string] ?? [];
      const beyond = requested.filter((perm) => !actorPerms.includes(perm));
      if (beyond.length > 0) {
        throw new ForbiddenException(
          `Cannot assign a role with permissions the acting administrator does not hold: ${beyond.join(", ")}`,
        );
      }
    }
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || !target.isPlatformAdmin) throw new NotFoundException("Platform staff not found");
    const updated = await this.prisma.user.update({
      where: { id },
      data: { platformRole: body.role },
      select: { id: true, email: true, platformRole: true },
    });
    await audit(this.prisma, this.audit, actor, "STAFF_ROLE_CHANGED", "SECURITY", "User", id, null, {
      previousRole: target.platformRole,
      newRole: body.role,
    });
    return updated;
  }

  @PlatformOnly()
  @RequirePlatformPermission("staff.manage")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Staff")
  @ApiOperation({ summary: "Activate/deactivate platform staff (self-protected)", description: "Activate/deactivate platform staff (self-protected). Authentication: Bearer JWT (platform staff only). Required permission: staff.manage." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String })
  @ApiBody({ description: "Request body", schema: { type: "object", properties: { enabled: { type: "boolean", example: true } }, required: ["enabled"] } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 409, description: "Conflict with current state", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Patch("staff/:id/status")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change Staff Status (staff/:id/status)", description: "staff/:id/status" })
@ApiOperation({ summary: "تعديل جزئي change Staff Status (staff/:id/status)", description: "staff/:id/status" })

  async changeStaffStatus(@Request() req: any, @Param("id") id: string, @Body() body: { isActive: boolean }) {
    const actor = actorOf(req);
    if (id === actor.actorId) {
      throw new ForbiddenException("Platform administrators cannot deactivate their own account");
    }
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || !target.isPlatformAdmin) throw new NotFoundException("Platform staff not found");
    await this.prisma.user.update({ where: { id }, data: { isPlatformAdmin: body.isActive } });
    await audit(this.prisma, this.audit, actor, body.isActive ? "STAFF_ACTIVATED" : "STAFF_DEACTIVATED", "SECURITY", "User", id, null, {});
    return { id, isActive: body.isActive };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Roles & Permissions")
  @ApiOperation({ summary: "List platform roles and their permissions", description: "List platform roles and their permissions. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("roles")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Roles (roles)", description: "roles" })
@ApiOperation({ summary: "عرض list Roles (roles)", description: "roles" })

  async listRoles() {
    return {
      roles: PLATFORM_ROLES.map((role) => ({
        id: role,
        name: role,
        description: ROLE_DESCRIPTIONS[role] ?? "",
        role,
        permissions: ROLE_PERMISSIONS[role],
        isSystem: true,
      })),
      permissions: PLATFORM_PERMISSIONS,
    };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Jobs")
  @ApiOperation({ summary: "List platform jobs and status", description: "List platform jobs and status. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("jobs")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Jobs (jobs)", description: "jobs" })
@ApiOperation({ summary: "عرض list Jobs (jobs)", description: "jobs" })

  async listJobs() {
    return { jobs: await this.jobs.listStatuses() };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Jobs")
  @ApiOperation({ summary: "List persisted job runs", description: "List persisted job runs. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "jobKey", required: false, type: String, description: "Filter runs by job key" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("jobs/runs")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Job Runs (jobs/runs)", description: "jobs/runs" })
@ApiOperation({ summary: "عرض list Job Runs (jobs/runs)", description: "jobs/runs" })

  async listJobRuns(@Query("jobKey") jobKey?: string, @Query("limit") limit = "50") {
    return { items: await this.jobs.listRuns(jobKey, parseInt(limit, 10) || 50) };
  }

  @PlatformOnly()
  @RequirePlatformPermission("operations.manage")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Jobs")
  @ApiOperation({ summary: "Run a platform job now (operations.manage)", description: "Run a platform job now (operations.manage). Authentication: Bearer JWT (platform staff only). Required permission: operations.manage." })
  @ApiParam({ name: "key", description: "Platform job key (for example trial_expiration)", type: String, example: "trial_expiration" })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { key: "trial_expiration", processed: 3 }, message: "Job executed" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Job not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("jobs/:key/run")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء run Job (jobs/:key/run)", description: "jobs/:key/run" })
@ApiOperation({ summary: "إنشاء run Job (jobs/:key/run)", description: "jobs/:key/run" })

  async runJob(@Request() req: any, @Param("key") key: string) {
    const actor = actorOf(req);
    const result = await this.jobs.runNow(key, actor.actorId);
    if (!result) throw new NotFoundException("Job not found");
    await audit(this.prisma, this.audit, actor, "JOB_RUN", "OPERATIONS", "PlatformJob", key, null, { processed: result.processed });
    return { key, ...result };
  }

  @PlatformOnly()
  @RequirePlatformPermission("operations.manage")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Jobs")
  @ApiOperation({ summary: "Enable or disable a platform job (operations.manage)", description: "Enable or disable a platform job (operations.manage). Authentication: Bearer JWT (platform staff only). Required permission: operations.manage." })
  @ApiParam({ name: "key", description: "Platform job key (for example trial_expiration)", type: String, example: "trial_expiration" })
  @ApiBody({ description: "Request body", schema: { type: "object", properties: { enabled: { type: "boolean", example: true } }, required: ["enabled"], example: { enabled: true } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { key: "trial_expiration", enabled: true }, message: "Job enabled" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Job not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("jobs/:key/enable")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء enable Job (jobs/:key/enable)", description: "jobs/:key/enable" })
@ApiOperation({ summary: "إنشاء enable Job (jobs/:key/enable)", description: "jobs/:key/enable" })

  async enableJob(@Request() req: any, @Param("key") key: string, @Body() body: { enabled: boolean }) {
    const actor = actorOf(req);
    const ok = this.jobs.setEnabled(key, body.enabled);
    if (!ok) throw new NotFoundException("Job not found");
    await audit(this.prisma, this.audit, actor, body.enabled ? "JOB_ENABLED" : "JOB_DISABLED", "OPERATIONS", "PlatformJob", key, null, {});
    return { key, enabled: body.enabled };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Trials")
  @ApiOperation({ summary: "List trial claims", description: "List trial claims. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiQuery({ name: "status", required: false, type: String, description: "Filter by status" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("trials")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Trials (trials)", description: "trials" })
@ApiOperation({ summary: "عرض list Trials (trials)", description: "trials" })

  async listTrials(@Query("page") page = "1", @Query("limit") limit = "20", @Query("status") status?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const now = new Date();
    const where: any = {};
    if (status === "ACTIVE") where.status = "ACTIVE";
    else if (status === "EXPIRED") where.status = "EXPIRED";
    else if (status === "CONVERTED") where.status = "CONVERTED";
    else if (status === "EXPIRING") {
      where.status = "ACTIVE";
      where.expiresAt = { gte: now, lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) };
    }
    const [rows, total] = await Promise.all([
      this.prisma.trialClaim.findMany({
        where,
        skip: (p - 1) * l,
        take: l,
        include: { company: { select: { name: true } } },
        orderBy: { claimedAt: "desc" },
      }),
      this.prisma.trialClaim.count({ where }),
    ]);
    const items = rows.map((t) => {
      const ms = t.expiresAt.getTime() - now.getTime();
      return {
        id: t.id,
        companyId: t.companyId,
        companyName: t.company.name,
        status: t.status,
        claimedAt: t.claimedAt,
        expiresAt: t.expiresAt,
        daysRemaining: Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000))),
      };
    });
    return { items, total, page: p, limit: l };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Notifications")
  @ApiOperation({ summary: "List platform notifications", description: "List platform notifications. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiQuery({ name: "page", required: false, type: Number, description: "1-based page number (default 1)" })
  @ApiQuery({ name: "limit", required: false, type: Number, description: "Page size, capped at 100 (default 20)" })
  @ApiQuery({ name: "unread", required: false, type: String, description: "Set to true for unread notifications only" })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: PaginatedApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Get("notifications")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Notifications (notifications)", description: "notifications" })
@ApiOperation({ summary: "عرض list Notifications (notifications)", description: "notifications" })

  async listNotifications(@Query("page") page = "1", @Query("limit") limit = "20", @Query("unread") unread?: string) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where: any = unread === "true" ? { read: false } : {};
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.platformNotification.findMany({ where, skip: (p - 1) * l, take: l, orderBy: { createdAt: "desc" } }),
      this.prisma.platformNotification.count({ where }),
      this.prisma.platformNotification.count({ where: { read: false } }),
    ]);
    return { items: rows, total, unread: unreadCount, page: p, limit: l };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Notifications")
  @ApiOperation({ summary: "Mark one platform notification as read", description: "Mark one platform notification as read. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "id", description: "Resource identifier", type: String })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Post("notifications/:id/read")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء mark Notification Read (notifications/:id/read)", description: "notifications/:id/read" })
@ApiOperation({ summary: "إنشاء mark Notification Read (notifications/:id/read)", description: "notifications/:id/read" })

  async markNotificationRead(@Param("id") id: string) {
    // update() on a missing row throws P2025, which surfaced as a 500. A
    // notification that is not there is a 404, and the app can say so.
    const result = await this.prisma.platformNotification.updateMany({ where: { id }, data: { read: true } });
    if (result.count === 0) {
      throw new NotFoundException({ message: "الإشعار ده مش موجود", code: "NOTIFICATION_NOT_FOUND" });
    }
    return { id, read: true };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Notifications")
  @ApiOperation({ summary: "Mark all platform notifications as read", description: "Mark all platform notifications as read. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only. Returns HTTP 201 (NestJS default for POST)." })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto })
  @Post("notifications/read-all")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء mark All Notifications Read (notifications/read-all)", description: "notifications/read-all" })
@ApiOperation({ summary: "إنشاء mark All Notifications Read (notifications/read-all)", description: "notifications/read-all" })

  async markAllNotificationsRead() {
    await this.prisma.platformNotification.updateMany({ where: { read: false }, data: { read: true } });
    return { ok: true };
  }


  @PlatformOnly()
  @RequirePlatformPermission("companies.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Tenants")
  @ApiOperation({ summary: "Change a company's subscription plan", description: "Swaps the company's plan, records subscription history and re-provisions the modules the new plan includes. Refuses (409) when the change would silently drop an enabled module unless disableUnincluded=true. Authentication: Bearer JWT (platform staff only). Required permission: companies.write." })
  @ApiParam({ name: "id", description: "Company (tenant) identifier", type: String })
  @ApiBody({ type: ChangeCompanyPlanDto, required: true, schema: { example: { planCode: "PRO", reason: "Upgrade request", disableUnincluded: true } } })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @ApiResponse({ status: 409, description: "Plan change would drop enabled modules", type: ApiErrorResponseDto })
  @Patch("companies/:id/plan")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي change Company Plan (companies/:id/plan)", description: "companies/:id/plan" })
@ApiOperation({ summary: "تعديل جزئي change Company Plan (companies/:id/plan)", description: "companies/:id/plan" })

  async changeCompanyPlan(@Request() req: any, @Param("id") id: string, @Body() body: ChangeCompanyPlanDto) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) throw new NotFoundException("Company not found");

    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { code: body.planCode } });
    if (!plan) throw new NotFoundException(`Unknown plan code ${body.planCode}`);

    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId: id },
      include: { plan: true },
    });
    if (!subscription) {
      throw new BadRequestException("This company has no subscription to change. Provision a plan first.");
    }
    if (subscription.planId === plan.id) {
      throw new BadRequestException(`Company is already on plan ${plan.code}`);
    }

    const entitlements = await this.prisma.planEntitlement.findMany({
      where: { planId: plan.id, isIncluded: true },
      select: { moduleKey: true },
    });
    const coreModules = await this.prisma.moduleCatalog.findMany({
      where: { category: "CORE", isActive: true },
      select: { key: true },
    });
    const targetModuleKeys = entitlements.length > 0 ? entitlements.map((e) => e.moduleKey) : coreModules.map((m) => m.key);

    const enabledModules = await this.prisma.companyModule.findMany({
      where: { companyId: id, isEnabled: true },
      select: { moduleKey: true },
    });
    const droppedModules = enabledModules
      .map((m) => m.moduleKey)
      .filter((key) => !targetModuleKeys.includes(key));

    if (droppedModules.length > 0 && !body.disableUnincluded) {
      throw new ConflictException(
        `Plan ${plan.code} does not include these enabled modules: ${droppedModules.join(", ")}. Re-send with disableUnincluded=true to disable them explicitly.`,
      );
    }

    const updatedSubscription = await this.prisma.$transaction(async (tx) => {
      if (droppedModules.length > 0) {
        await tx.companyModule.updateMany({
          where: { companyId: id, moduleKey: { in: droppedModules } },
          data: { isEnabled: false, updatedByUserId: actor.actorId },
        });
      }
      for (const moduleKey of targetModuleKeys) {
        await tx.companyModule.upsert({
          where: { companyId_moduleKey: { companyId: id, moduleKey } },
          create: { companyId: id, moduleKey, isEnabled: true, updatedByUserId: actor.actorId },
          update: { isEnabled: true, updatedByUserId: actor.actorId },
        });
      }
      const next = await tx.subscription.update({
        where: { companyId: id },
        data: { planId: plan.id },
        include: { plan: true },
      });
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: subscription.id,
          companyId: id,
          oldPlanId: subscription.planId,
          newPlanId: plan.id,
          oldStatus: subscription.status,
          newStatus: next.status,
          reason: body.reason ?? "",
          actorUserId: actor.actorId,
        },
      });
      return next;
    });

    await audit(this.prisma, this.audit, actor, "COMPANY_PLAN_CHANGED", "TENANT_LIFECYCLE", "Company", id, id, {
      previousPlanId: subscription.planId,
      previousPlanCode: subscription.plan?.code ?? null,
      newPlanId: plan.id,
      newPlanCode: plan.code,
      provisionedModules: targetModuleKeys,
      disabledModules: droppedModules,
    });

    return {
      subscription: updatedSubscription,
      previousPlanCode: subscription.plan?.code ?? subscription.planId,
      planCode: plan.code,
      provisionedModules: targetModuleKeys,
      disabledModules: droppedModules,
    };
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Tenants")
  @ApiOperation({ summary: "Per-company usage against plan limits", description: "Counts for one company with the limits of its current plan. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "id", description: "Company (tenant) identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @Get("companies/:id/usage")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Company Usage (companies/:id/usage)", description: "companies/:id/usage" })
@ApiOperation({ summary: "عرض get Company Usage (companies/:id/usage)", description: "companies/:id/usage" })

  async getCompanyUsage(@Request() req: any, @Param("id") id: string) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({
      where: { id },
      include: { subscription: { include: { plan: true } } },
    });
    if (!company) throw new NotFoundException("Company not found");

    const [users, branches, modulesEnabled] = await Promise.all([
      this.prisma.companyMembership.count({ where: { companyId: id } }),
      this.prisma.branch.count({ where: { companyId: id } }),
      this.prisma.companyModule.count({ where: { companyId: id, isEnabled: true } }),
    ]);

    const plan = company.subscription?.plan ?? null;
    const limits = {
      users: plan?.maxUsers ?? null,
      branches: plan?.maxBranches ?? null,
      storageBytes: plan ? plan.storageQuotaMb * 1024 * 1024 : null,
    };
    // No table records tenant storage usage yet, so it is reported as 0 rather than estimated.
    const used = { users, branches, storageBytes: 0, modulesEnabled };

    await audit(this.prisma, this.audit, actor, "COMPANY_USAGE_VIEW", "ENTITLEMENT", "Company", id, id, {});

    return {
      companyId: id,
      companyName: company.name,
      planCode: plan?.code ?? null,
      planName: plan?.name ?? null,
      subscriptionStatus: company.subscription?.status ?? null,
      used,
      limits,
      overQuota: {
        users: limits.users !== null && users > limits.users,
        branches: limits.branches !== null && branches > limits.branches,
        storage: false,
      },
      notes: { storage: "storage usage is not tracked by any table yet; reported as 0" },
    };
  }

  @PlatformOnly()
  @RequirePlatformPermission("users.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Notifications")
  @ApiOperation({ summary: "Create a platform notification", description: "Creates a platform notification for the staff inbox, or for a company's users when audience=COMPANY. Authentication: Bearer JWT (platform staff only). Required permission: users.write." })
  @ApiBody({ type: CreatePlatformNotificationDto, required: true, schema: { example: { title: "Scheduled maintenance", message: "Read-only between 02:00 and 03:00.", audience: "PLATFORM" } } })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Referenced resource not found", type: ApiErrorResponseDto })
  @Post("notifications")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create Notification (notifications)", description: "notifications" })
@ApiOperation({ summary: "إنشاء create Notification (notifications)", description: "notifications" })

  async createNotification(@Request() req: any, @Body() body: CreatePlatformNotificationDto) {
    const actor = actorOf(req);
    const audience = body.audience ?? "PLATFORM";

    let company: { id: string; name: string; memberships: Array<{ userId: string }> } | null = null;
    if (audience === "COMPANY") {
      if (!body.companyId) throw new BadRequestException("companyId is required when audience is COMPANY");
      company = await this.prisma.company.findUnique({
        where: { id: body.companyId },
        include: { memberships: { select: { userId: true } } },
      });
      if (!company) throw new NotFoundException("Company not found");
    }

    const created = await this.prisma.platformNotification.create({
      data: {
        title: body.title,
        message: body.message,
        severity: body.severity ?? "info",
        category: body.category ?? (audience === "COMPANY" ? "TENANT" : "SYSTEM"),
        link: body.link ?? (company ? `company:${company.id}` : null),
      },
    });

    let deliveredTo = 0;
    if (company && company.memberships.length > 0) {
      const recipients = company.memberships.map((m) => m.userId);
      await this.prisma.appNotification.createMany({
        data: recipients.map((userId) => ({
          companyId: company!.id,
          userId,
          title: body.title,
          message: body.message,
          type: "platform",
          link: body.link ?? null,
        })),
      });
      deliveredTo = recipients.length;
    }

    await audit(this.prisma, this.audit, actor, "PLATFORM_NOTIFICATION_CREATED", "SECURITY", "PlatformNotification", created.id, company?.id ?? null, {
      audience,
      companyId: company?.id ?? null,
      deliveredTo,
    });

    return { ...created, audience, companyId: company?.id ?? null, deliveredTo };
  }

  // =========================================================================
  // Effective access / history / core sync (centralized plan management)
  // =========================================================================

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Entitlements")
  @ApiOperation({ summary: "View effective module access for a company", description: "Returns every active catalog module with allowed=true/false and the deterministic reason. Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff", type: ApiErrorResponseDto })
  @ApiResponse({ status: 404, description: "Company not found", type: ApiErrorResponseDto })
  @Get("companies/:companyId/effective-access")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Company Effective Access (companies/:companyId/effective-access)", description: "companies/:companyId/effective-access" })
@ApiOperation({ summary: "عرض get Company Effective Access (companies/:companyId/effective-access)", description: "companies/:companyId/effective-access" })

  async getCompanyEffectiveAccess(@Param("companyId") companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!company) throw new NotFoundException("Company not found");
    return this.entitlements.getEffectiveAccess(companyId);
  }

  @PlatformOnly()
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Entitlements")
  @ApiOperation({ summary: "View subscription/entitlement history for a company", description: "Returns SubscriptionHistory rows (plan/status transitions). Authentication: Bearer JWT (platform staff only). Base platform-admin gate only." })
  @ApiParam({ name: "companyId", description: "Company (tenant) identifier", type: String })
  @ApiOkResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto })
  @ApiResponse({ status: 403, description: "Not platform staff", type: ApiErrorResponseDto })
  @Get("companies/:companyId/subscription-history")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Company Subscription History (companies/:companyId/subscription-history)", description: "companies/:companyId/subscription-history" })
@ApiOperation({ summary: "عرض get Company Subscription History (companies/:companyId/subscription-history)", description: "companies/:companyId/subscription-history" })

  async getCompanySubscriptionHistory(@Param("companyId") companyId: string) {
    return this.prisma.subscriptionHistory.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }

  @PlatformOnly()
  @RequirePlatformPermission("plans.write")
  /** @swagger-doc-generated */
  @ApiTags("Platform", "Entitlements")
  @ApiOperation({ summary: "Ensure all core modules are entitled on a plan", description: "Idempotently adds/updates PlanEntitlement rows for every core module (crm, tasks, hr_core, finance, projects). Does not remove add-on entitlements. Authentication: Bearer JWT (platform staff only). Required permission: plans.write." })
  @ApiParam({ name: "planId", description: "Subscription plan identifier", type: String, example: "plan_xyz789" })
  @ApiCreatedResponse({ description: "Success (envelope { data, message })", type: ApiSuccessEnvelopeDto, schema: { example: { data: { planId: "plan_xyz789", planCode: "pro", coreModules: ["crm", "tasks", "hr_core", "finance", "projects"] }, message: "Core modules synced" } } })
  @ApiResponse({ status: 400, description: "Validation or business-rule failure", type: ApiErrorResponseDto, schema: { example: { statusCode: 400, message: "Validation failed" } } })
  @ApiResponse({ status: 401, description: "Missing/invalid bearer token", type: ApiErrorResponseDto, schema: { example: { statusCode: 401, message: "Missing/invalid bearer token" } } })
  @ApiResponse({ status: 403, description: "Not platform staff or missing required permission", type: ApiErrorResponseDto, schema: { example: { statusCode: 403, message: "Not platform staff or missing required permission" } } })
  @ApiResponse({ status: 404, description: "Plan not found", type: ApiErrorResponseDto, schema: { example: { statusCode: 404, message: "Plan not found" } } })
  @ApiResponse({ status: 500, description: "Unexpected server error", type: ApiErrorResponseDto, schema: { example: { statusCode: 500, message: "Unexpected server error" } } })
  @Post("plans/:planId/sync-core")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء sync Plan Core (plans/:planId/sync-core)", description: "plans/:planId/sync-core" })
@ApiOperation({ summary: "إنشاء sync Plan Core (plans/:planId/sync-core)", description: "plans/:planId/sync-core" })

  async syncPlanCore(@Request() req: any, @Param("planId") planId: string) {
    const actor = actorOf(req);
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id: planId }, select: { id: true, code: true } });
    if (!plan) throw new NotFoundException("Plan not found");
    for (const moduleKey of CORE_MODULE_KEYS) {
      await this.prisma.planEntitlement.upsert({
        where: { planId_moduleKey: { planId, moduleKey } },
        create: { planId, moduleKey, isIncluded: true },
        update: { isIncluded: true },
      });
    }
    await audit(this.prisma, this.audit, actor, "PLAN_CORE_SYNCED", "ENTITLEMENT", "SubscriptionPlan", planId, null, {
      planCode: plan.code,
      coreModules: [...CORE_MODULE_KEYS],
    });
    return { planId, planCode: plan.code, coreModules: [...CORE_MODULE_KEYS] };
  }

  @Post("companies/:companyId/modules")
  @RequirePlatformPermission("modules.write")
  @HttpCode(HttpStatus.OK)
  @ApiTags("Platform", "Company Modules")
  @ApiOperation({ summary: "Bulk enable/disable company modules" })
  async bulkUpdateCompanyModules(
    @Request() req: any,
    @Param("companyId") companyId: string,
    @Body() body: { modules: Record<string, boolean> },
  ) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("Company not found");
    const entries = Object.entries(body?.modules ?? {});
    for (const [moduleKey, isEnabled] of entries) {
      await this.prisma.companyModule.upsert({
        where: { companyId_moduleKey: { companyId, moduleKey } },
        create: { companyId, moduleKey, isEnabled: Boolean(isEnabled), updatedByUserId: actor.actorId },
        update: { isEnabled: Boolean(isEnabled), updatedByUserId: actor.actorId },
      });
    }
    return { companyId, updated: entries.length };
  }

  @Patch("companies/:companyId/overrides")
  @RequirePlatformPermission("overrides.write")
  @HttpCode(HttpStatus.OK)
  @ApiTags("Platform", "Overrides")
  @ApiOperation({ summary: "Bulk upsert platform module overrides for a company" })
  async bulkUpdateCompanyOverrides(
    @Request() req: any,
    @Param("companyId") companyId: string,
    @Body() body: { overrides: Record<string, unknown> },
  ) {
    const actor = actorOf(req);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException("Company not found");
    const entries = Object.entries(body?.overrides ?? {});
    for (const [moduleKey, val] of entries) {
      const overrideType =
        val === false || val === "DENY" ? "DENY" : "GRANT";
      await this.prisma.platformModuleOverride.upsert({
        where: { companyId_moduleKey: { companyId, moduleKey } },
        create: {
          companyId,
          moduleKey,
          overrideType,
          reason: "Bulk override update",
          actorUserId: actor.actorId,
        },
        update: { overrideType, reason: "Bulk override update" },
      });
    }
    return { companyId, updated: entries.length };
  }
}
