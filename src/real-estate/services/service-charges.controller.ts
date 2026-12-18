import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsDateString, IsOptional, IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { IsDecimalInput } from "../owners/decimal-input.decorator.js";
import { assertKnownParams, parseListQuery } from "../owners/list-query.js";
import { CHARGE_SORT_FIELDS, ServiceChargesService } from "./service-charges.service.js";

class CreateServiceChargeBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @IsOptional()
  @IsString()
  propertyId?: string | null;

  @IsOptional()
  @IsString()
  unitId?: string | null;

  @IsString()
  @MaxLength(200)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameAr?: string;

  @IsDecimalInput()
  amount!: string | number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  frequency?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsDateString()
  periodStart?: string | null;

  @IsOptional()
  @IsDateString()
  periodEnd?: string | null;

  @IsOptional()
  @IsString()
  notes?: string;
}

class PayServiceChargeBody {
  @IsOptional()
  @IsDecimalInput()
  amount?: string | number;
}

class WaiveServiceChargeBody {
  @IsOptional()
  @IsString()
  reason?: string;
}

const LIST_PARAMS = [
  "page",
  "limit",
  "q",
  "sort",
  "propertyId",
  "unitId",
  "status",
  "period",
  "from",
  "to",
] as const;

@ApiTags("Real Estate — Service charges")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate/service-charges")
export class ServiceChargesController {
  constructor(private readonly charges: ServiceChargesService) {}

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List service charges (property, unit, period, status)" })
  async list(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, LIST_PARAMS);
    const parsed = parseListQuery(query, CHARGE_SORT_FIELDS, "dueDate");
    return this.charges.list(user.companyId, parsed, {
      propertyId: query.propertyId,
      unitId: query.unitId,
      status: query.status,
      period: query.period,
      from: query.from,
      to: query.to,
    });
  }

  @Get("summary")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Service-charge totals per status, computed on the server" })
  async summary(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, ["propertyId", "unitId"] as const);
    return this.charges.summary(user.companyId, {
      propertyId: query.propertyId,
      unitId: query.unitId,
    });
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "One service charge" })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.charges.findOne(user.companyId, id);
  }

  @Post()
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Service charge created")
  @ApiOperation({ summary: "Raise a service charge on a unit or a property" })
  async create(@Body() body: CreateServiceChargeBody, @CurrentUser() user: any) {
    return this.charges.create(user.companyId, user.userId ?? user.id, body);
  }

  @Post(":id/approve")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Service charge approved")
  @ApiOperation({ summary: "Approve a pending charge for collection" })
  async approve(@Param("id") id: string, @CurrentUser() user: any) {
    return this.charges.approve(user.companyId, user.userId ?? user.id, id);
  }

  @Post(":id/pay")
  @RequirePermission("real_estate.collect")
  @ResponseMessage("Service charge payment recorded")
  @ApiOperation({ summary: "Record a (possibly partial) payment against a charge" })
  async pay(
    @Param("id") id: string,
    @Body() body: PayServiceChargeBody,
    @CurrentUser() user: any,
  ) {
    return this.charges.pay(user.companyId, user.userId ?? user.id, id, body.amount);
  }

  @Post(":id/waive")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Service charge waived")
  @ApiOperation({ summary: "Write a charge off, keeping the row" })
  async waive(
    @Param("id") id: string,
    @Body() body: WaiveServiceChargeBody,
    @CurrentUser() user: any,
  ) {
    return this.charges.waive(user.companyId, user.userId ?? user.id, id, body.reason);
  }
}
