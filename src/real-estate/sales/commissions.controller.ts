import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { SalesCommissionsService } from "./commissions.service.js";
import { CommissionDecisionBody, CommissionListQuery } from "./dto/sales.dto.js";

const actor = (user: any) => user.userId || user.id;

@ApiTags("Real Estate - Sales commissions")
@ApiBearerAuth("bearer")
@Controller("real-estate/commissions")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class SalesCommissionsController {
  constructor(private readonly commissions: SalesCommissionsService) {}

  @Get()
  @RequirePermission("real_estate.view")
  list(@CurrentUser() user: any, @Query() query: CommissionListQuery) {
    return this.commissions.list(user.companyId, query);
  }

  @Post(":id/approve")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Approve a pending commission" })
  approve(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CommissionDecisionBody) {
    return this.commissions.approve(user.companyId, actor(user), id, body.note);
  }
}
