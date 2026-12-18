import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { SalesReservationsService } from "./reservations.service.js";
import { SaleContractsService } from "./sale-contracts.service.js";
import {
  CancelReservationBody,
  ConvertReservationBody,
  CreateReservationBody,
  ReservationListQuery,
} from "./dto/sales.dto.js";

const actor = (user: any) => user.userId || user.id;

@ApiTags("Real Estate - Reservations")
@ApiBearerAuth("bearer")
@Controller("real-estate/reservations")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class SalesReservationsController {
  constructor(
    private readonly reservations: SalesReservationsService,
    private readonly contracts: SaleContractsService,
  ) {}

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List unit holds; expired holds are released before the read" })
  list(@CurrentUser() user: any, @Query() query: ReservationListQuery) {
    return this.reservations.list(user.companyId, query);
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  get(@CurrentUser() user: any, @Param("id") id: string) {
    return this.reservations.get(user.companyId, id);
  }

  @Post()
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Reserve a unit against a deposit with an expiry" })
  create(@CurrentUser() user: any, @Body() body: CreateReservationBody) {
    return this.reservations.create(user.companyId, actor(user), body);
  }

  @Post(":id/convert")
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Convert an active hold into a draft sale contract" })
  convert(@CurrentUser() user: any, @Param("id") id: string, @Body() body: ConvertReservationBody) {
    return this.contracts.convertReservation(user.companyId, actor(user), id, body);
  }

  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Cancel a hold and release the unit" })
  cancel(@CurrentUser() user: any, @Param("id") id: string, @Body() body: CancelReservationBody) {
    return this.reservations.cancel(user.companyId, actor(user), id, body);
  }
}
