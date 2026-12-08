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
} from "@nestjs/common";
import { IsString, IsOptional, IsIn } from "class-validator";
import { EmployeesService } from "./employees.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class CreateEmployeeBody {
  @IsString()
  userId!: string;

  @IsString()
  companyId!: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsString()
  employeeNumber!: string;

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
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  address?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/employees")
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Post()
  @RequirePermission("people.manage_employees")
  async create(@Body() body: CreateEmployeeBody, @CurrentUser() user: any) {
    return this.employeesService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user.userId || user.id,
    );
  }

  @Get()
  @RequirePermission("people.view")
  async findAll(@CurrentUser() user: any) {
    const canManage = user?.permissions?.includes("people.manage_employees");
    const employees = await this.employeesService.findAll(user.companyId);
    const currentUserId = user.userId || user.id;
    if (canManage) {
      return employees;
    }
    return employees.map((emp) => {
      if (emp.userId !== currentUserId) {
        return { ...emp, salary: null };
      }
      return emp;
    });
  }

  @Get(":id")
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    const canManage = user?.permissions?.includes("people.manage_employees");
    const employee = await this.employeesService.findOne(id, user.companyId);
    const currentUserId = user.userId || user.id;
    if (!canManage && employee.userId !== currentUserId) {
      return { ...employee, salary: null };
    }
    return employee;
  }

  @Put(":id")
  @RequirePermission("people.manage_employees")
  async update(@Param("id") id: string, @Body() body: UpdateEmployeeBody, @CurrentUser() user: any) {
    return this.employeesService.update(id, body, user.companyId, user.userId || user.id);
  }

  @Delete(":id")
  @RequirePermission("people.manage_employees")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    await this.employeesService.remove(id, user.companyId, user.userId || user.id);
    return { removed: true };
  }

  @Get("check-email")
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
}
