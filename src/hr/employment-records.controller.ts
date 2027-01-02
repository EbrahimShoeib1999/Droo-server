import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from "class-validator";
import { EmploymentContractType, SalaryBasis, PaymentMethod } from "@prisma/client";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { EmploymentRecordsService } from "./employment-records.service.js";

export class CreateEmploymentContractBody {
  @IsIn(Object.values(EmploymentContractType))
  type!: EmploymentContractType;

  @IsDateString()
  startDate!: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  /** Minor units. */
  @IsInt()
  @Min(0)
  salary!: number;

  @IsOptional()
  @IsIn(Object.values(SalaryBasis))
  salaryBasis?: SalaryBasis;

  @IsOptional()
  @IsIn(Object.values(PaymentMethod))
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class EndEmploymentContractBody {
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

@ApiTags("HR")
@ApiBearerAuth("bearer")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/employees/:employeeId")
export class EmploymentRecordsController {
  constructor(private readonly records: EmploymentRecordsService) {}

  @Get("salary-history")
  @RequirePermission("people.view")
  @ApiOperation({ summary: "Salary changes of an employee (HR, or the employee)" })
  salaryHistory(@CurrentUser() user: any, @Param("employeeId") employeeId: string) {
    return this.records.salaryHistory(user.companyId, employeeId, user);
  }

  @Get("contracts")
  @RequirePermission("people.view")
  @ApiOperation({ summary: "Contracts of an employee (HR, or the employee)" })
  contracts(@CurrentUser() user: any, @Param("employeeId") employeeId: string) {
    return this.records.listContracts(user.companyId, employeeId, user);
  }

  @Post("contracts")
  @RequirePermission("people.manage_employees")
  @ApiOperation({ summary: "Register a contract; replaces the one in force" })
  createContract(
    @CurrentUser() user: any,
    @Param("employeeId") employeeId: string,
    @Body() body: CreateEmploymentContractBody,
    @Access() access?: AccessContext,
  ) {
    return this.records.createContract(user.companyId, user.userId || user.id, employeeId, body, access);
  }

  @Post("contracts/:contractId/end")
  @HttpCode(200)
  @RequirePermission("people.manage_employees")
  @ApiOperation({ summary: "End the contract in force" })
  endContract(
    @CurrentUser() user: any,
    @Param("employeeId") employeeId: string,
    @Param("contractId") contractId: string,
    @Body() body: EndEmploymentContractBody,
    @Access() access?: AccessContext,
  ) {
    return this.records.endContract(user.companyId, user.userId || user.id, employeeId, contractId, body, access);
  }
}
