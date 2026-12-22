import { Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { AutomationService } from "./automation.service.js";

@ApiTags("Automation")
@ApiBearerAuth("bearer")
@Controller("automation")
@RequireModule("automation")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}

  @Get("events")
  @RequirePermission("company.view")
  @ApiOperation({ summary: "List recent automation execution events for the company" })
  async listEvents(@CurrentUser() user: any, @Query("ruleId") ruleId?: string) {
    return this.automation.listEvents(user.companyId, ruleId);
  }

  @Post("scan/overdue-invoices")
  @RequirePermission("company.manage")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Run idempotent overdue-invoice automation scan" })
  async scanOverdueInvoices(@CurrentUser() user: any) {
    return this.automation.scanOverdueInvoices(user.companyId);
  }
}
