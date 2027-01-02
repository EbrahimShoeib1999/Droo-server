import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  Query,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsDateString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import { COMPANY_ROLES } from "../authorization/role-assignment.policy.js";
import { EmployeesService } from "./employees.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";

/**
 * Both shapes the product uses, on purpose:
 *
 * - the internal/admin shape names an existing account (userId) and the employee
 *   number;
 * - the hire dialog sends an invitation: an email with no account yet, plus the
 *   fields the dialog collects. Those requests create the account (no password),
 *   generate the employee number and link the two.
 */
export class CreateEmployeeBody {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsString()
  companyId!: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];

  @IsOptional()
  @IsString()
  attendanceCheckMode?: string;

  @IsOptional()
  allowRemoteTimer?: boolean;

  @IsOptional()
  @IsString()
  workType?: string;

  @IsOptional()
  @IsString()
  employmentStatus?: string;

  @IsOptional()
  @IsString()
  status?: string;

  // The hire dialog sends lowercase slugs ("employee").
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase() || undefined : value))
  @IsIn(COMPANY_ROLES)
  role?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  employeeNumber?: string;

  @IsString()
  jobTitle!: string;

  @IsOptional()
  @IsString()
  jobTitleAr?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  managerId?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsIn(["OFFICE", "REMOTE", "HYBRID"])
  workMode?: string;

  @IsOptional()
  joiningDate?: Date;

  @IsOptional()
  salary?: number;

  @IsOptional()
  @IsIn(["MONTHLY", "DAILY", "HOURLY"])
  salaryBasis?: "MONTHLY" | "DAILY" | "HOURLY";

  @IsOptional()
  @IsIn(["CASH", "BANK_TRANSFER", "CHEQUE", "CARD", "ONLINE", "OTHER"])
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "CARD" | "ONLINE" | "OTHER";

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  workLocationId?: string;

  @IsOptional()
  requireGps?: boolean;

  @IsOptional()
  mandatoryGps?: boolean;
}

export class EmployeeSkillBody {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsInt()
  @Min(0)
  @Max(100)
  level!: number;
}

export class UpdateEmployeeBody {
  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsString()
  jobTitleAr?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  managerId?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsIn(["OFFICE", "REMOTE", "HYBRID"])
  workMode?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  employmentStatus?: string;

  @IsOptional()
  salary?: number;

  @IsOptional()
  @IsIn(["MONTHLY", "DAILY", "HOURLY"])
  salaryBasis?: "MONTHLY" | "DAILY" | "HOURLY";

  @IsOptional()
  @IsIn(["CASH", "BANK_TRANSFER", "CHEQUE", "CARD", "ONLINE", "OTHER"])
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "CARD" | "ONLINE" | "OTHER";

  @IsOptional()
  @IsDateString()
  salaryEffectiveFrom?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  salaryChangeReason?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsString()
  workType?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.toUpperCase() : value))
  @IsIn(["GEOFENCE", "FLEXIBLE"])
  attendanceCheckMode?: string;

  @IsOptional()
  @IsBoolean()
  allowRemoteTimer?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EmployeeSkillBody)
  skills?: EmployeeSkillBody[];
}

/**
 * The people table reads email, name, nameAr and departmentName off each row.
 * They live on the linked user and department, so project them here instead of
 * making every screen join.
 */
function withDisplayFields(emp: any) {
  if (!emp || typeof emp !== "object") return emp;
  const first = emp.firstName ?? "";
  const last = emp.lastName ?? "";
  return {
    ...emp,
    email: emp.user?.email ?? emp.email ?? "",
    name: `${first} ${last}`.trim() || emp.user?.name || "",
    nameAr: emp.user?.nameAr || `${first} ${last}`.trim() || "",
    departmentName: emp.department?.name ?? emp.departmentName ?? "",
    role: emp.user?.memberships?.role ?? emp.user?.platformRole ?? "",
    status: emp.employmentStatus ?? emp.status ?? "",
    phoneNumber: emp.phone ?? emp.phoneNumber ?? "",
    officeLocation: emp.workLocations?.[0]?.workLocation?.name ?? emp.officeLocation ?? "",
    workLocation: emp.workLocations?.[0]?.workLocation ?? null,
  };
}

/**
 * Return a display shape with salary, salaryBasis and paymentMethod removed
 * entirely (keys absent, not merely set to undefined) so colleagues without
 * the salary permission cannot detect the values.
 */
function stripSalaryFields(emp: any) {
  const { salary, salaryBasis, paymentMethod, ...rest } = emp ?? {};
  return { ...rest, salary: null };
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")

@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/employees")
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("people.manage_employees")
  async create(@Body() body: CreateEmployeeBody, @CurrentUser() user: any, @Access() access?: AccessContext) {
    if (!body.userId) {
      // the hire dialog: an email with no account yet
      return this.employeesService.invite(user.companyId, user.userId || user.id, body, access);
    }
    return this.employeesService.create(
      { ...body, companyId: user.companyId, userId: body.userId, employeeNumber: body.employeeNumber as string },
      user.companyId,
      user.userId || user.id,
      undefined,
      access,
    );
  }

  @Get("check-email")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض check Email (check-email)", description: "check-email" })
@ApiOperation({ summary: "عرض check Email (check-email)", description: "check-email" })

  @RequirePermission("people.view")
  async checkEmail(
    @Query("email") email: string,
    @Query("companyId") companyId: string,
    @CurrentUser() user: any,
  ) {
    const targetCompanyId = companyId || user.companyId;
    if (targetCompanyId !== user.companyId) {
      throw new ForbiddenException("Cannot check emails for another company");
    }
    return this.employeesService.checkEmail(email, targetCompanyId);
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

  @RequirePermission("people.view")
  async findAll(@CurrentUser() user: any, @Access() access?: AccessContext) {
    const canViewSalary = user?.permissions?.includes("people.manage_employees") || user?.permissions?.includes("people.view_salary");
    const employees = await this.employeesService.findAll(user.companyId, access);
    const currentUserId = user.userId || user.id;
    if (canViewSalary) {
      return employees.map(withDisplayFields);
    }
    return employees.map((emp) => {
      if (emp.userId !== currentUserId) {
        return stripSalaryFields(withDisplayFields(emp));
      }
      return withDisplayFields(emp);
    });
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any, @Access() access?: AccessContext) {
    const canViewSalary = user?.permissions?.includes("people.manage_employees") || user?.permissions?.includes("people.view_salary");
    const employee = await this.employeesService.findOne(id, user.companyId, access);
    const currentUserId = user.userId || user.id;
    if (!canViewSalary && employee.userId !== currentUserId) {
      return stripSalaryFields(withDisplayFields(employee));
    }
    return withDisplayFields(employee);
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("people.manage_employees")
  async update(@Param("id") id: string, @Body() body: UpdateEmployeeBody, @CurrentUser() user: any, @Access() access?: AccessContext) {
    if (body.salaryEffectiveFrom && new Date(body.salaryEffectiveFrom).getTime() > Date.now()) {
      throw new BadRequestException("Salary effective date cannot be in the future");
    }
    return this.employeesService.update(id, {
      ...body,
      salaryEffectiveFrom: body.salaryEffectiveFrom ? new Date(body.salaryEffectiveFrom) : undefined,
    } as import("./employees.service.js").UpdateEmployeeDto, user.companyId, user.userId || user.id, access);
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

  @RequirePermission("people.manage_employees")
  async remove(@Param("id") id: string, @CurrentUser() user: any, @Access() access?: AccessContext) {
    await this.employeesService.remove(id, user.companyId, user.userId || user.id, access);
    return { removed: true };
  }
}
