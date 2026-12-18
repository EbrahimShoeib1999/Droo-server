import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsDateString, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { IsDecimalInput } from "../owners/decimal-input.decorator.js";
import { assertKnownParams, parseListQuery } from "../owners/list-query.js";
import { MeterReadingsService, READING_SORT_FIELDS } from "./meter-readings.service.js";

class CreateReadingBody {
  @IsString()
  meterId!: string;

  @IsDateString()
  readingDate!: string;

  @IsDecimalInput()
  reading!: string | number;

  @IsOptional()
  @IsDecimalInput()
  unitPrice?: string | number;

  @IsOptional()
  @IsString()
  recordedById?: string;
}

class CorrectReadingBody {
  @IsOptional()
  @IsDateString()
  readingDate?: string;

  @IsOptional()
  @IsDecimalInput()
  reading?: string | number;

  @IsOptional()
  @IsDecimalInput()
  unitPrice?: string | number;
}

const LIST_PARAMS = [
  "page",
  "limit",
  "q",
  "sort",
  "meterId",
  "unitId",
  "meterType",
  "from",
  "to",
  "billed",
] as const;

@ApiTags("Real Estate — Meter readings")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate/meter-readings")
export class MeterReadingsController {
  constructor(private readonly readings: MeterReadingsService) {}

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List meter readings (meter, unit, period, billed)" })
  async list(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, LIST_PARAMS);
    const parsed = parseListQuery(query, READING_SORT_FIELDS, "readingDate");
    return this.readings.list(user.companyId, parsed, {
      meterId: query.meterId,
      unitId: query.unitId,
      meterType: query.meterType,
      from: query.from,
      to: query.to,
      billed: query.billed,
    });
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "One reading with its consumption and amount" })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.readings.findOne(user.companyId, id);
  }

  @Post()
  @RequirePermission("real_estate.create")
  @ResponseMessage("Meter reading recorded")
  @ApiOperation({ summary: "Record a reading and compute its consumption and amount" })
  async create(@Body() body: CreateReadingBody, @CurrentUser() user: any) {
    return this.readings.create(user.companyId, user.userId ?? user.id, body);
  }

  @Patch(":id")
  @RequirePermission("real_estate.create")
  @ResponseMessage("Meter reading corrected")
  @ApiOperation({ summary: "Correct the newest reading of a meter" })
  async correct(@Param("id") id: string, @Body() body: CorrectReadingBody, @CurrentUser() user: any) {
    return this.readings.correct(user.companyId, user.userId ?? user.id, id, body);
  }

  @Post(":id/bill")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Meter reading billed")
  @ApiOperation({ summary: "Raise the unit's service charge from this reading" })
  async bill(@Param("id") id: string, @CurrentUser() user: any) {
    return this.readings.bill(user.companyId, user.userId ?? user.id, id);
  }
}
