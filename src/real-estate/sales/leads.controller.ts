import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { SalesLeadsService } from "./leads.service.js";
import { SalesViewingsService } from "./viewings.service.js";
import { SalesOffersService } from "./offers.service.js";
import {
  CompleteViewingBody,
  CreateLeadBody,
  CreateOfferBody,
  CreateViewingBody,
  LeadListQuery,
  LeadStatusBody,
  OfferDecisionBody,
  OfferListQuery,
  UpdateLeadBody,
  ViewingListQuery,
} from "./dto/sales.dto.js";

const actor = (user: any) => user.userId || user.id;

@ApiTags("Real Estate - Sales pipeline")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireFeature("real_estate.sales")
export class SalesLeadsController {
  constructor(
    private readonly leads: SalesLeadsService,
    private readonly viewings: SalesViewingsService,
    private readonly offers: SalesOffersService,
  ) {}

  /* ---------------------------------------------------------------- leads */

  @Get("leads")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List sales leads (q, stage, source, assignee, date range, sort)" })
  listLeads(@CurrentUser() user: any, @Query() query: LeadListQuery) {
    return this.leads.list(user.companyId, query);
  }

  @Post("leads")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a sales lead" })
  createLead(@CurrentUser() user: any, @Body() body: CreateLeadBody) {
    return this.leads.create(user.companyId, actor(user), body);
  }

  @Get("leads/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Lead detail with viewings, offers and reservations" })
  getLead(@CurrentUser() user: any, @Param("id") id: string) {
    return this.leads.get(user.companyId, id);
  }

  @Patch("leads/:id")
  @RequirePermission("real_estate.create")
  updateLead(@CurrentUser() user: any, @Param("id") id: string, @Body() body: UpdateLeadBody) {
    return this.leads.update(user.companyId, actor(user), id, body);
  }

  @Post("leads/:id/status")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Move a lead through the pipeline (server-side transitions)" })
  changeLeadStatus(@CurrentUser() user: any, @Param("id") id: string, @Body() body: LeadStatusBody) {
    return this.leads.changeStage(user.companyId, actor(user), id, body);
  }

  @Delete("leads/:id")
  @RequirePermission("real_estate.delete")
  @ApiOperation({ summary: "Archive a lead" })
  archiveLead(@CurrentUser() user: any, @Param("id") id: string) {
    return this.leads.archive(user.companyId, actor(user), id);
  }

  /* ------------------------------------------------------------- viewings */

  @Get("viewings")
  @RequirePermission("real_estate.view")
  listViewings(@CurrentUser() user: any, @Query() query: ViewingListQuery) {
    return this.viewings.list(user.companyId, query);
  }

  @Post("viewings")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Schedule a unit viewing for a lead" })
  createViewing(@CurrentUser() user: any, @Body() body: CreateViewingBody) {
    return this.viewings.create(user.companyId, actor(user), body);
  }

  @Post("viewings/:id/complete")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Record the outcome of a viewing" })
  completeViewing(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CompleteViewingBody) {
    return this.viewings.complete(user.companyId, actor(user), id, body);
  }

  /* --------------------------------------------------------------- offers */

  @Get("offers")
  @RequirePermission("real_estate.view")
  listOffers(@CurrentUser() user: any, @Query() query: OfferListQuery) {
    return this.offers.list(user.companyId, query);
  }

  @Post("offers")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Record a buyer offer on a unit" })
  createOffer(@CurrentUser() user: any, @Body() body: CreateOfferBody) {
    return this.offers.create(user.companyId, actor(user), body);
  }

  @Post("offers/:id/accept")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  acceptOffer(@CurrentUser() user: any, @Param("id") id: string, @Body() body: OfferDecisionBody) {
    return this.offers.accept(user.companyId, actor(user), id, body.note);
  }

  @Post("offers/:id/reject")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  rejectOffer(@CurrentUser() user: any, @Param("id") id: string, @Body() body: OfferDecisionBody) {
    return this.offers.reject(user.companyId, actor(user), id, body.note);
  }

  @Post("offers/:id/withdraw")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  withdrawOffer(@CurrentUser() user: any, @Param("id") id: string, @Body() body: OfferDecisionBody) {
    return this.offers.withdraw(user.companyId, actor(user), id, body.note);
  }
}
