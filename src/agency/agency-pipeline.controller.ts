import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ListQueryDto } from "../common/dto/list-query.dto.js";
import { AgencyPipelineService } from "./agency-pipeline.service.js";

class BoardQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

class ClientListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;
}

class AcceptQuotationBody {
  @IsOptional()
  @IsString()
  clientId?: string;
}

class LaunchTaskBody {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  estimatedHours?: number;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

class LaunchProjectBody {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  priority?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  ownerUserId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  memberIds?: string[];

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  budget?: number;

  @IsOptional()
  @IsArray()
  tasks?: LaunchTaskBody[];
}

/**
 * The funnel the agency runs: leads and quotations from CRM, then the client,
 * the contract, the delivery project and its tasks. The two conversions here
 * are the joins the CRM does not have: an accepted quotation becomes a contract
 * draft, and an approved contract becomes a project with one task per line.
 */
@ApiTags("Agency")
@ApiBearerAuth("bearer")
@Controller("agency")
@RequireModule("agency")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class AgencyPipelineController {
  constructor(private readonly pipeline: AgencyPipelineService) {}

  @Get("pipeline/board")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "The funnel: leads, quotations, contracts, delivery, billing" })
  async board(@CurrentUser() user: any, @Query() query: BoardQueryDto) {
    return this.pipeline.board(user.companyId, query);
  }

  @Get("clients")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Clients carrying agency work" })
  async listClients(@CurrentUser() user: any, @Query() query: ClientListQueryDto) {
    return this.pipeline.listClients(user.companyId, query);
  }

  @Get("clients/:customerId/overview")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "One client: contracts, delivery, billing" })
  async clientOverview(@CurrentUser() user: any, @Param("customerId") customerId: string) {
    return this.pipeline.clientOverview(user.companyId, customerId);
  }

  @Post("quotations/:id/accept")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Quotation accepted and contract drafted")
  async acceptQuotation(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: AcceptQuotationBody,
  ) {
    return this.pipeline.acceptQuotation(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("contracts/:id/launch-project")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Project launched from the contract")
  async launchProject(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: LaunchProjectBody,
  ) {
    return this.pipeline.launchProject(user.companyId, user.userId || user.id, id, dto);
  }
}
