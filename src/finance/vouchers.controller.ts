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
import { IsEnum, IsNumber, IsOptional, IsString, IsDateString, ValidateNested, IsArray, Min } from "class-validator";
import { Type } from "class-transformer";
import { VoucherType } from "@prisma/client";
import { VouchersService } from "./vouchers.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { dayBound } from "../common/date-bounds.js";

export class CreateVoucherItemBody {
  @IsString()
  accountId!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(0)
  debit!: number;

  @IsNumber()
  @Min(0)
  credit!: number;

  @IsOptional()
  @IsString()
  partyId?: string;

  @IsOptional()
  @IsString()
  partyType?: string;
}

export class CreateVoucherBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  voucherNumber!: string;

  @IsEnum(VoucherType)
  type!: VoucherType;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  memo?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateVoucherItemBody)
  items!: CreateVoucherItemBody[];
}

export class UpdateVoucherBody {
  @IsOptional()
  @IsString()
  voucherNumber?: string;

  @IsOptional()
  @IsEnum(VoucherType)
  type?: VoucherType;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  memo?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/vouchers")
export class VouchersController {
  constructor(private readonly vouchersService: VouchersService) {}

  @Post()
  @RequirePermission("finance.vouchers.manage")
  @ResponseMessage("Voucher created")
  async create(@Body() body: CreateVoucherBody, @CurrentUser() user: any) {
    const createData = {
      ...body,
      companyId: user.companyId,
      date: body.date ? new Date(body.date) : new Date(),
    };
    return this.vouchersService.create(
      createData,
      body.items,
      user.companyId,
      user.id ?? user.userId,
    );
  }

  @Get()
  @RequirePermission("finance.vouchers.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("type") type?: string,
    @Query("status") status?: string,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.vouchersService.findAll(user.companyId, {
      type,
      status,
      fromDate: dayBound(fromDate, "start"),
      toDate: dayBound(toDate, "end"),
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("finance.vouchers.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.vouchersService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("finance.vouchers.manage")
  @ResponseMessage("Voucher updated")
  async update(@Param("id") id: string, @Body() body: UpdateVoucherBody, @CurrentUser() user: any) {
    const updateData = {
      ...body,
      date: body.date ? new Date(body.date) : undefined,
    };
    return this.vouchersService.update(id, updateData, user.companyId, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.vouchers.manage")
  @ResponseMessage("Voucher deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.vouchersService.remove(id, user.companyId, user.id ?? user.userId);
  }

  @Post(":id/post")
  @RequirePermission("finance.vouchers.manage")
  @ResponseMessage("Voucher posted to journal")
  async post(@Param("id") id: string, @CurrentUser() user: any) {
    return this.vouchersService.postVoucher(id, user.companyId, user.id ?? user.userId);
  }
}