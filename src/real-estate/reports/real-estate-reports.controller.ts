import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import {
  ArrearsReportQueryDto,
  CollectionReportQueryDto,
  OccupancyQueryDto,
  OwnerStatementReportQueryDto,
  ProjectProfitabilityQueryDto,
  SalesReportQueryDto,
} from "./dto.js";
import { RealEstateReportsService } from "./real-estate-reports.service.js";

/**
 * The six real-estate reports. Every number is computed here, from the same
 * filters the list endpoints take - a screen never sums a page it happens to
 * have loaded.
 */
@ApiTags("Real Estate Reports")
@ApiBearerAuth("bearer")
@Controller("real-estate/reports")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class RealEstateReportsController {
  constructor(private readonly reports: RealEstateReportsService) {}

  @Get("occupancy")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Occupancy grid grouped by project, property or building" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async occupancy(@CurrentUser() user: any, @Query() query: OccupancyQueryDto) {
    return this.reports.occupancy(user.companyId, query);
  }

  @Get("sales")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Sales per period: contracted, collected and outstanding value" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async sales(@CurrentUser() user: any, @Query() query: SalesReportQueryDto) {
    return this.reports.sales(user.companyId, query);
  }

  @Get("collection")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Collection per period: what fell due against what was collected" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async collection(@CurrentUser() user: any, @Query() query: CollectionReportQueryDto) {
    return this.reports.collection(user.companyId, query);
  }

  @Get("arrears")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Rent arrears aged 0-30 / 31-60 / 61-90 / 90+ grouped by project or property" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async arrears(@CurrentUser() user: any, @Query() query: ArrearsReportQueryDto) {
    return this.reports.arrears(user.companyId, query);
  }

  @Get("project-profitability")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Project profitability: collected revenue against approved expenses and maintenance" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async projectProfitability(
    @CurrentUser() user: any,
    @Query() query: ProjectProfitabilityQueryDto,
  ) {
    return this.reports.projectProfitability(user.companyId, query);
  }

  @Get("owner-statement/:ownerId")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "An owner's statement for a period, computed on the fly" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async ownerStatement(
    @CurrentUser() user: any,
    @Param("ownerId") ownerId: string,
    @Query() query: OwnerStatementReportQueryDto,
  ) {
    return this.reports.ownerStatement(user.companyId, ownerId, query);
  }
}
