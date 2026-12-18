import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsDateString, IsIn, IsNumber, IsOptional, Min } from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { AgencyReportsService } from "./agency-reports.service.js";

class ProfitabilityQueryDto {
  @IsOptional()
  @IsIn(["client", "project"])
  groupBy?: "client" | "project";

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

class TeamLoadQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(1)
  capacityHoursPerWeek?: number;
}

/**
 * The two numbers an agency owner asks for: what each client and project makes
 * after the time and the spend, and how loaded the team is.
 */
@ApiTags("Agency")
@ApiBearerAuth("bearer")
@Controller("agency")
@RequireModule("agency")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class AgencyReportsController {
  constructor(private readonly reports: AgencyReportsService) {}

  @Get("reports/profitability")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Client or project profitability from time, spend and invoices" })
  async profitability(@CurrentUser() user: any, @Query() query: ProfitabilityQueryDto) {
    return this.reports.profitability(user.companyId, query);
  }

  @Get("reports/team-load")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Open work and logged hours per person" })
  async teamLoad(@CurrentUser() user: any, @Query() query: TeamLoadQueryDto) {
    return this.reports.teamLoad(user.companyId, query);
  }
}
