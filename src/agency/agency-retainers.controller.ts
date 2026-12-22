import {
  Body,
  Controller,
  Delete,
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
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequireFeature } from "../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ListQueryDto } from "../common/dto/list-query.dto.js";
import { AgencyRetainersService } from "./agency-retainers.service.js";

class RetainerListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @IsOptional()
  @IsString()
  clientId?: string;
}

class CreateRetainerBody {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  clientId!: string;

  @IsOptional()
  @IsString()
  contractId?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  monthlyAmount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  billingDay?: number;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  autoInvoice?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class UpdateRetainerBody {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  contractId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  monthlyAmount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  billingDay?: number;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsIn(["active", "paused", "ended"])
  status?: string;

  @IsOptional()
  @IsBoolean()
  autoInvoice?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class GenerateRunBody {
  @IsOptional()
  @IsDateString()
  periodStart?: string;
}

/**
 * Retainers are the predictable half of agency revenue: a monthly amount per
 * client, invoiced period by period, with the run row proving which period was
 * already billed.
 */
@ApiTags("Agency")
@ApiBearerAuth("bearer")
@Controller("agency")
@RequireModule("agency")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireFeature("agency.retainers")
export class AgencyRetainersController {
  constructor(private readonly retainers: AgencyRetainersService) {}

  @Get("retainers")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "List retainers" })
  async list(@CurrentUser() user: any, @Query() query: RetainerListQueryDto) {
    return this.retainers.list(user.companyId, query);
  }

  @Get("retainers/forecast")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Monthly value of the active retainers" })
  async forecast(@CurrentUser() user: any) {
    return this.retainers.forecast(user.companyId);
  }

  @Post("retainers")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Retainer created")
  async create(@CurrentUser() user: any, @Body() dto: CreateRetainerBody) {
    return this.retainers.create(user.companyId, user.userId || user.id, dto);
  }

  @Get("retainers/:id")
  @RequirePermission("marketing.view")
  async get(@CurrentUser() user: any, @Param("id") id: string) {
    return this.retainers.get(user.companyId, id);
  }

  @Patch("retainers/:id")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Retainer updated")
  async update(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateRetainerBody,
  ) {
    return this.retainers.update(user.companyId, user.userId || user.id, id, dto);
  }

  @Get("retainers/:id/runs")
  @RequirePermission("marketing.view")
  async listRuns(@CurrentUser() user: any, @Param("id") id: string) {
    return this.retainers.listRuns(user.companyId, id);
  }

  @Post("retainers/:id/generate")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Retainer period invoiced")
  async generate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: GenerateRunBody,
  ) {
    return this.retainers.generate(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("retainers/runs/:runId/paid")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Retainer run marked paid")
  async markPaid(@CurrentUser() user: any, @Param("runId") runId: string) {
    return this.retainers.markRunPaid(user.companyId, user.userId || user.id, runId);
  }

  @Delete("retainers/runs/:runId")
  @RequirePermission("marketing.delete")
  @ResponseMessage("Retainer run voided")
  async voidRun(@CurrentUser() user: any, @Param("runId") runId: string) {
    return this.retainers.voidRun(user.companyId, user.userId || user.id, runId);
  }
}
