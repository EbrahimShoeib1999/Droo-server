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
import { IsArray, IsDateString, IsNumber, IsOptional, IsString, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { AgencyService } from "./agency.service.js";

class CreateCampaignBody {
  @IsString()
  name!: string;

  @IsString()
  clientId!: string;

  @IsOptional()
  @IsString()
  contractId?: string;

  @IsOptional()
  @IsString()
  objective?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  channels?: string[];

  @IsOptional()
  @IsString()
  ownerUserId?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  budgetAmount?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

class TransitionCampaignBody {
  @IsString()
  status!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class BudgetRevisionBody {
  @IsNumber()
  @Min(0)
  newAmount!: number;

  @IsString()
  reason!: string;
}

class CreateCampaignExpenseBody {
  @IsString()
  description!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  currency?: string;
}

class CreateDeliverableBody {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

@ApiTags("Agency")
@ApiBearerAuth("bearer")
@Controller("agency")
@RequireModule("agency")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class AgencyController {
  constructor(private readonly agency: AgencyService) {}

  @Get("campaigns")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "List marketing campaigns" })
  async listCampaigns(@CurrentUser() user: any, @Query("status") status?: string) {
    return this.agency.listCampaigns(user.companyId, status);
  }

  @Post("campaigns")
  @RequirePermission("marketing.manage")
  async createCampaign(@CurrentUser() user: any, @Body() dto: CreateCampaignBody) {
    return this.agency.createCampaign(user.companyId, user.userId || user.id, dto);
  }

  @Post("campaigns/:id/transition")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  async transitionCampaign(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: TransitionCampaignBody,
  ) {
    return this.agency.transitionCampaign(
      user.companyId,
      user.userId || user.id,
      id,
      dto.status,
      dto.note,
    );
  }

  @Post("campaigns/:id/budget-revisions")
  @RequirePermission("marketing.manage")
  async reviseBudget(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: BudgetRevisionBody,
  ) {
    return this.agency.proposeBudgetRevision(
      user.companyId,
      user.userId || user.id,
      id,
      dto.newAmount,
      dto.reason,
    );
  }

  @Post("campaigns/:id/expenses")
  @RequirePermission("marketing.manage")
  async addExpense(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateCampaignExpenseBody,
  ) {
    return this.agency.addExpense(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("campaigns/:id/deliverables")
  @RequirePermission("marketing.manage")
  async addDeliverable(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateDeliverableBody,
  ) {
    return this.agency.addDeliverable(user.companyId, id, dto);
  }
}
