import {
  BadRequestException,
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
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsEnum, IsNumber, IsOptional, IsString, IsDateString, Min } from "class-validator";
import { ZakatStatus } from "@prisma/client";
import { ZakatService } from "./zakat.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateZakatRecordBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  fiscalYear!: string;

  @IsOptional()
  @IsEnum(ZakatStatus)
  status?: ZakatStatus;

  @IsOptional()
  @IsDateString()
  calculationDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  zakatBase?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  zakatAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  paidAmount?: number;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @IsOptional()
  @IsString()
  paidById?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  calculationDetails?: any;
}

export class UpdateZakatRecordBody {
  @IsOptional()
  @IsEnum(ZakatStatus)
  status?: ZakatStatus;

  @IsOptional()
  @IsDateString()
  calculationDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  zakatBase?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  zakatAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  paidAmount?: number;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @IsOptional()
  @IsString()
  paidById?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  calculationDetails?: any;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@ApiTags("Finance")
@ApiBearerAuth("bearer")
@Controller("finance/zakat")
export class ZakatController {
  constructor(private readonly zakatService: ZakatService) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("finance.zakat.view")
  async list(
    @CurrentUser() user: any,
    @Query("status") status?: ZakatStatus,
    @Query("fiscalYear") fiscalYear?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.zakatService.list(user.companyId, {
      status,
      fiscalYear,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("finance.zakat.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.zakatService.findOne(id, user.companyId);
  }

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat record created")
  async create(@Body() body: CreateZakatRecordBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      calculationDate: body.calculationDate ? new Date(body.calculationDate) : new Date(),
      dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
      paidAt: body.paidAt ? new Date(body.paidAt) : undefined,
    };
    return this.zakatService.create(
      createData,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat record updated")
  async update(@Param("id") id: string, @Body() body: UpdateZakatRecordBody, @CurrentUser() user: any) {
    const updateData = {
      ...body,
      calculationDate: body.calculationDate ? new Date(body.calculationDate) : undefined,
      dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
      paidAt: body.paidAt ? new Date(body.paidAt) : undefined,
    };
    return this.zakatService.update(id, updateData, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat record deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.zakatService.remove(id, user.companyId, user.id ?? user.userId);
  }

  @Post("calculate")
  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat calculated")
  async calculateByYear(
    @Body("fiscalYear") fiscalYear: string,
    @CurrentUser() user: any,
  ) {
    if (!fiscalYear) {
      throw new BadRequestException("fiscalYear is required");
    }
    return this.zakatService.calculateZakat(user.companyId, fiscalYear, user.id ?? user.userId);
  }

  @Post(":id/pay")
  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat marked as paid")
  async pay(
    @Param("id") id: string,
    @Body("paidAmount") paidAmount: number | undefined,
    @CurrentUser() user: any,
  ) {
    const existing = await this.zakatService.findOne(id, user.companyId);
    const amount = paidAmount ?? Number(existing.zakatAmount ?? 0);
    return this.zakatService.markPaid(id, user.companyId, amount, user.id ?? user.userId);
  }

  @Post(":id/calculate")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء calculate (id/calculate)", description: ":id/calculate" })
@ApiOperation({ summary: "إنشاء calculate (id/calculate)", description: ":id/calculate" })

  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat calculated")
  async calculate(
    @Param("id") id: string,
    @CurrentUser() user: any,
  ) {
    // This endpoint calculates zakat for a specific fiscal year
    // The fiscal year is extracted from the record
    const record = await this.zakatService.findOne(id, user.companyId);
    return this.zakatService.calculateZakat(user.companyId, record.fiscalYear, user.id ?? user.userId);
  }

  @Post(":id/mark-paid")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء mark Paid (id/mark-paid)", description: ":id/mark-paid" })
@ApiOperation({ summary: "إنشاء mark Paid (id/mark-paid)", description: ":id/mark-paid" })

  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat marked as paid")
  async markPaid(
    @Param("id") id: string,
    @Body("paidAmount") paidAmount: number,
    @CurrentUser() user: any,
  ) {
    return this.zakatService.markPaid(id, user.companyId, paidAmount, user.id ?? user.userId);
  }
}