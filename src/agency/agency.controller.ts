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
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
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
import { AgencyService } from "./agency.service.js";

class CampaignListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  clientId?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  includeArchived?: boolean;
}

class CreateCampaignBody {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  clientId!: string;

  @IsOptional()
  @IsString()
  contractId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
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
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  budgetAmount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class UpdateCampaignBody {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  objective?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  contractId?: string;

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
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class TransitionCampaignBody {
  @IsString()
  @MaxLength(40)
  status!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

class BudgetRevisionBody {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  newAmount!: number;

  @IsString()
  @MaxLength(500)
  reason!: string;
}

class BudgetDecisionBody {
  @IsIn(["approved", "rejected"])
  decision!: "approved" | "rejected";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

class CreateExpenseBody {
  @IsString()
  @MaxLength(200)
  description!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsIn(["media_spend", "production", "tools", "travel", "other"])
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsDateString()
  expenseDate?: string;
}

class VoidExpenseBody {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class CreateDeliverableBody {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  channel?: string;

  @IsOptional()
  @IsIn(["pending", "in_progress", "in_review", "approved", "delivered", "archived"])
  status?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class UpdateDeliverableBody {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  channel?: string;

  @IsOptional()
  @IsIn(["pending", "in_progress", "in_review", "approved", "delivered", "archived"])
  status?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class RecordResultBody {
  @IsIn(["impressions", "clicks", "leads", "conversions", "spend", "revenue"])
  metric!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  value!: number;

  @IsDateString()
  periodStart!: string;

  @IsDateString()
  periodEnd!: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

class ResultListQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

class ItemListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;
}

/**
 * Campaigns, their spend and their deliverables. Every route is inside the
 * agency module's entitlement, so a tenant without the add-on cannot reach the
 * data even with the right permission atom.
 */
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
  async listCampaigns(@CurrentUser() user: any, @Query() query: CampaignListQueryDto) {
    return this.agency.listCampaigns(user.companyId, query);
  }

  @Post("campaigns")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Campaign created")
  async createCampaign(@CurrentUser() user: any, @Body() dto: CreateCampaignBody) {
    return this.agency.createCampaign(user.companyId, user.userId || user.id, dto);
  }

  @Get("campaigns/:id")
  @RequirePermission("marketing.view")
  async getCampaign(@CurrentUser() user: any, @Param("id") id: string) {
    return this.agency.getCampaign(user.companyId, id);
  }

  @Patch("campaigns/:id")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Campaign updated")
  async updateCampaign(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateCampaignBody,
  ) {
    return this.agency.updateCampaign(user.companyId, user.userId || user.id, id, dto);
  }

  @Delete("campaigns/:id")
  @RequirePermission("marketing.delete")
  @ResponseMessage("Campaign archived")
  async archiveCampaign(@CurrentUser() user: any, @Param("id") id: string) {
    return this.agency.archiveCampaign(user.companyId, user.userId || user.id, id);
  }

  @Post("campaigns/:id/transition")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Campaign status changed")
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
  @ResponseMessage("Budget revision proposed")
  async proposeBudgetRevision(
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

  @Post("campaigns/:id/budget-revisions/:revisionId/decision")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Budget revision decided")
  async decideBudgetRevision(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("revisionId") revisionId: string,
    @Body() dto: BudgetDecisionBody,
  ) {
    return this.agency.decideBudgetRevision(
      user.companyId,
      user.userId || user.id,
      id,
      revisionId,
      dto.decision,
      dto.note,
    );
  }

  @Get("campaigns/:id/expenses")
  @RequirePermission("marketing.view")
  async listExpenses(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Query() query: ItemListQueryDto,
  ) {
    return this.agency.listExpenses(user.companyId, id, query);
  }

  @Post("campaigns/:id/expenses")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Expense recorded")
  async addExpense(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateExpenseBody,
  ) {
    return this.agency.addExpense(user.companyId, user.userId || user.id, id, dto);
  }

  @Delete("campaigns/:id/expenses/:expenseId")
  @RequirePermission("marketing.delete")
  @ResponseMessage("Expense voided")
  async voidExpense(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("expenseId") expenseId: string,
    @Body() dto: VoidExpenseBody,
  ) {
    return this.agency.voidExpense(
      user.companyId,
      user.userId || user.id,
      id,
      expenseId,
      dto?.reason,
    );
  }

  @Get("campaigns/:id/deliverables")
  @RequirePermission("marketing.view")
  async listDeliverables(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Query() query: ItemListQueryDto,
  ) {
    return this.agency.listDeliverables(user.companyId, id, query);
  }

  @Post("campaigns/:id/deliverables")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Deliverable added")
  async addDeliverable(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateDeliverableBody,
  ) {
    return this.agency.addDeliverable(user.companyId, id, dto);
  }

  @Patch("campaigns/:id/deliverables/:deliverableId")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Deliverable updated")
  async updateDeliverable(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("deliverableId") deliverableId: string,
    @Body() dto: UpdateDeliverableBody,
  ) {
    return this.agency.updateDeliverable(user.companyId, id, deliverableId, dto);
  }

  @Delete("campaigns/:id/deliverables/:deliverableId")
  @RequirePermission("marketing.delete")
  @ResponseMessage("Deliverable archived")
  async archiveDeliverable(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("deliverableId") deliverableId: string,
  ) {
    return this.agency.archiveDeliverable(user.companyId, id, deliverableId);
  }

  @Get("campaigns/:id/results")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Manually entered campaign results" })
  async listResults(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Query() query: ResultListQueryDto,
  ) {
    return this.agency.listResults(user.companyId, id, query);
  }

  @Post("campaigns/:id/results")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Campaign result recorded")
  async recordResult(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: RecordResultBody,
  ) {
    return this.agency.recordResult(user.companyId, user.userId || user.id, id, dto);
  }
}
