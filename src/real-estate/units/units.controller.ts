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
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { UnitsService } from "./units.service.js";
import {
  AvailabilityQueryDto,
  BulkCreateUnitsBody,
  CreateUnitBody,
  UnitHoldBody,
  UnitListQueryDto,
  UnitStatusBody,
  UpdateUnitBody,
} from "./units.dto.js";

@ApiTags("Real Estate — Units")
@ApiBearerAuth("bearer")
@Controller("real-estate/units")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class UnitsController {
  constructor(private readonly units: UnitsService) {}

  private actor(user: any): string {
    return user.userId ?? user.id;
  }

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List units with filters, sorting, pagination, and status counters" })
  list(@CurrentUser() user: any, @Query() query: UnitListQueryDto) {
    return this.units.listUnits(user.companyId, query);
  }

  @Post("bulk")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a batch of units in one transaction" })
  bulkCreate(@CurrentUser() user: any, @Body() dto: BulkCreateUnitsBody) {
    return this.units.bulkCreateUnits(user.companyId, this.actor(user), dto);
  }

  @Post()
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a unit under a building, project, or property" })
  create(@CurrentUser() user: any, @Body() dto: CreateUnitBody) {
    return this.units.createUnit(user.companyId, this.actor(user), dto);
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Unit detail with its live lease/reservation/contract and allowed moves" })
  get(@CurrentUser() user: any, @Param("id") id: string) {
    return this.units.getUnit(user.companyId, id);
  }

  @Patch(":id")
  @RequirePermission("real_estate.create")
  update(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateUnitBody) {
    return this.units.updateUnit(user.companyId, this.actor(user), id, dto);
  }

  @Delete(":id")
  @RequirePermission("real_estate.delete")
  @ApiOperation({ summary: "Archive a unit (409 while a lease, reservation, or sale contract is live)" })
  archive(@CurrentUser() user: any, @Param("id") id: string) {
    return this.units.archiveUnit(user.companyId, this.actor(user), id);
  }

  @Post(":id/status")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.approve")
  @ApiOperation({ summary: "Move a unit between lifecycle states (the only way to change it)" })
  changeStatus(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UnitStatusBody) {
    return this.units.changeStatus(user.companyId, this.actor(user), id, dto);
  }

  @Post(":id/hold")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Put a unit on a maintenance hold" })
  hold(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UnitHoldBody) {
    return this.units.holdUnit(user.companyId, this.actor(user), id, dto);
  }

  @Post(":id/release-hold")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Release the maintenance hold and restore the state the contracts say" })
  releaseHold(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UnitHoldBody) {
    return this.units.releaseHold(user.companyId, this.actor(user), id, dto);
  }
}

@ApiTags("Real Estate — Availability")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class AvailabilityController {
  constructor(private readonly units: UnitsService) {}

  @Get("availability")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Availability grid aggregated on the server: buildings > floors > units" })
  availability(@CurrentUser() user: any, @Query() query: AvailabilityQueryDto) {
    return this.units.availability(user.companyId, query);
  }
}
