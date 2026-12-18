import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { IsDecimalInput } from "../owners/decimal-input.decorator.js";
import { assertKnownParams, parseListQuery } from "../owners/list-query.js";
import { METER_SORT_FIELDS, MetersService } from "./meters.service.js";

class CreateMeterBody {
  @IsString()
  unitId!: string;

  @IsOptional()
  @IsString()
  meterType?: string;

  @IsString()
  @MaxLength(60)
  serialNumber!: string;

  @IsOptional()
  @IsDecimalInput()
  unitPrice?: string | number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsDecimalInput()
  lastReading?: string | number;
}

class UpdateMeterBody {
  @IsOptional()
  @IsString()
  meterType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  serialNumber?: string;

  @IsOptional()
  @IsDecimalInput()
  unitPrice?: string | number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

const LIST_PARAMS = ["page", "limit", "q", "sort", "unitId", "meterType", "active"] as const;

@ApiTags("Real Estate — Meters")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate/meters")
export class MetersController {
  constructor(private readonly meters: MetersService) {}

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List meters (unit, type, active)" })
  async list(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, LIST_PARAMS);
    const parsed = parseListQuery(query, METER_SORT_FIELDS, "createdAt");
    return this.meters.list(user.companyId, parsed, {
      unitId: query.unitId,
      meterType: query.meterType,
      active: query.active,
    });
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "One meter with its latest readings" })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.meters.findOne(user.companyId, id);
  }

  @Post()
  @RequirePermission("real_estate.create")
  @ResponseMessage("Meter created")
  @ApiOperation({ summary: "Register a meter on a unit" })
  async create(@Body() body: CreateMeterBody, @CurrentUser() user: any) {
    return this.meters.create(user.companyId, user.userId ?? user.id, body);
  }

  @Patch(":id")
  @RequirePermission("real_estate.create")
  @ResponseMessage("Meter updated")
  @ApiOperation({ summary: "Update a meter's tariff, serial or type" })
  async update(@Param("id") id: string, @Body() body: UpdateMeterBody, @CurrentUser() user: any) {
    return this.meters.update(user.companyId, user.userId ?? user.id, id, body);
  }

  @Delete(":id")
  @RequirePermission("real_estate.delete")
  @ResponseMessage("Meter deactivated")
  @ApiOperation({ summary: "Deactivate a meter (readings stay readable)" })
  async deactivate(@Param("id") id: string, @CurrentUser() user: any) {
    return this.meters.deactivate(user.companyId, user.userId ?? user.id, id);
  }
}
