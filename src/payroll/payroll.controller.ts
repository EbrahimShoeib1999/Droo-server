import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PayrollService } from "./payroll.service.js";

export class CreatePayrollPeriodBody {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;
}

export class CreateSalaryComponentBody {
  @IsString()
  @MaxLength(60)
  code!: string;

  @IsString()
  @MaxLength(160)
  name!: string;

  @IsIn(["EARNING", "DEDUCTION"])
  kind!: "EARNING" | "DEDUCTION";

  @IsOptional()
  @IsIn(["FIXED", "PERCENT_OF_BASIC"])
  type?: "FIXED" | "PERCENT_OF_BASIC";

  @IsOptional()
  @IsInt()
  @Min(0)
  amountMinor?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  percentBasisPoints?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  countryKey?: string | null;
}

export class UpdateSalaryComponentBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsIn(["EARNING", "DEDUCTION"])
  kind?: "EARNING" | "DEDUCTION";

  @IsOptional()
  @IsIn(["FIXED", "PERCENT_OF_BASIC"])
  type?: "FIXED" | "PERCENT_OF_BASIC";

  @IsOptional()
  @IsInt()
  @Min(0)
  amountMinor?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  percentBasisPoints?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  countryKey?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class GeneratePayrollRunBody {
  @IsString()
  periodId!: string;

  @IsString()
  @MaxLength(60)
  code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @IsOptional()
  @IsObject()
  overtimeByEmployeeId?: Record<string, number>;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class PayPayrollRunBody {
  @IsOptional()
  @IsString()
  paymentAccountId?: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export class PostPayrollRunBody {
  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @IsOptional()
  @IsString()
  expenseAccountId?: string;

  @IsOptional()
  @IsString()
  payableAccountId?: string;

  @IsOptional()
  @IsString()
  journalCode?: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export class ListPayrollRunsQuery {
  @IsOptional()
  @IsIn(["DRAFT", "PENDING_APPROVAL", "APPROVED", "POSTED", "CANCELLED"])
  status?: string;
}

@ApiTags("Payroll")
@ApiBearerAuth("bearer")
@RequireModule("payroll")
@Controller("payroll")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get("payslips/mine")
  @ApiOperation({ summary: "List the current employee's own payslips (self-scoped)" })
  async myPayslips(@CurrentUser() user: any) {
    return this.payroll.listMyPayslips(user.companyId, user.userId || user.id);
  }

  @Get("periods")
  @RequirePermission("payroll.view")
  async listPeriods(@CurrentUser() user: any) {
    return this.payroll.listPeriods(user.companyId);
  }

  @Post("periods")
  @RequirePermission("payroll.manage")
  @ResponseMessage("Payroll period created")
  async createPeriod(@CurrentUser() user: any, @Body() body: CreatePayrollPeriodBody) {
    return this.payroll.createPeriod(user.companyId, user.id, body);
  }

  @Post("periods/:id/close")
  @RequirePermission("payroll.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Payroll period closed")
  async closePeriod(@CurrentUser() user: any, @Param("id") id: string) {
    return this.payroll.closePeriod(user.companyId, id);
  }

  @Get("salary-components")
  @RequirePermission("payroll.view")
  async listComponents(@CurrentUser() user: any) {
    return this.payroll.listComponents(user.companyId);
  }

  @Post("salary-components")
  @RequirePermission("payroll.manage")
  @ResponseMessage("Salary component created")
  async createComponent(@CurrentUser() user: any, @Body() body: CreateSalaryComponentBody) {
    return this.payroll.createComponent(user.companyId, body);
  }

  @Patch("salary-components/:id")
  @RequirePermission("payroll.manage")
  @ResponseMessage("Salary component updated")
  async updateComponent(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: UpdateSalaryComponentBody,
  ) {
    return this.payroll.updateComponent(user.companyId, id, body);
  }

  @Get("runs")
  @RequirePermission("payroll.view")
  async listRuns(@CurrentUser() user: any, @Query() query: ListPayrollRunsQuery) {
    return this.payroll.listRuns(user.companyId, query.status);
  }

  @Get("runs/:id")
  @RequirePermission("payroll.view")
  async getRun(@CurrentUser() user: any, @Param("id") id: string) {
    return this.payroll.getRun(user.companyId, id);
  }

  @Get("runs/:id/payslips")
  @RequirePermission("payroll.view")
  async listPayslips(@CurrentUser() user: any, @Param("id") id: string) {
    return this.payroll.listPayslips(user.companyId, id);
  }

  @Post("runs")
  @RequirePermission("payroll.manage")
  @ResponseMessage("Payroll run generated")
  async generateRun(@CurrentUser() user: any, @Body() body: GeneratePayrollRunBody) {
    if (body.overtimeByEmployeeId !== undefined) {
      throw new BadRequestException(
        "Manual overtime amounts are disabled; only approved overtime requests are included",
      );
    }
    return this.payroll.generateRun(user.companyId, user.id, body);
  }

  @Post("runs/:id/approve")
  @RequirePermission("payroll.approve")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Payroll run approved")
  async approveRun(@CurrentUser() user: any, @Param("id") id: string) {
    return this.payroll.approveRun(user.companyId, user.id, id);
  }

  @Post("runs/:id/post")
  @RequirePermission("payroll.post")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Payroll run posted")
  async postRun(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: PostPayrollRunBody,
  ) {
    return this.payroll.postRun(user.companyId, user.id, id, body);
  }

  @Post("runs/:id/pay")
  @RequirePermission("payroll.post")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Payroll run paid")
  async payRun(@CurrentUser() user: any, @Param("id") id: string, @Body() body: PayPayrollRunBody) {
    return this.payroll.payRun(user.companyId, user.id, id, body);
  }

  @Post("runs/:id/cancel")
  @RequirePermission("payroll.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Payroll run cancelled")
  async cancelRun(@CurrentUser() user: any, @Param("id") id: string) {
    return this.payroll.cancelRun(user.companyId, user.id, id);
  }
}
