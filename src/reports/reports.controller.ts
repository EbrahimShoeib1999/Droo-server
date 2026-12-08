import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiOkResponse } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { DailyReportQueryDto, PerformanceQueryDto } from "./dto.js";
import { ReportsService } from "./reports.service.js";

@ApiTags("Reports")
@ApiBearerAuth("bearer")
@Controller("reports")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission("company.view")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("daily")
  @ApiOperation({ summary: "Company-scoped daily report (real persisted data)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async daily(@CurrentUser() user: any, @Query() dto: DailyReportQueryDto) {
    return this.reports.daily(user.companyId, dto.date);
  }

  @Get("performance")
  @ApiOperation({ summary: "Company-scoped performance metrics (documented formulas)" })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async performance(@CurrentUser() user: any, @Query() dto: PerformanceQueryDto) {
    return this.reports.performance(user.companyId, dto.from, dto.to, dto.departmentId, dto.branchId);
  }
}