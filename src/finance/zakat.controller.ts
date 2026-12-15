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
@Controller("finance/zakat")
export class ZakatController {
  constructor(private readonly zakatService: ZakatService) {}

  @Get()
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
  @RequirePermission("finance.zakat.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.zakatService.findOne(id, user.companyId);
  }

  @Post()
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
  @RequirePermission("finance.zakat.manage")
  @ResponseMessage("Zakat record deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.zakatService.remove(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/calculate")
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