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
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { parseListQuery } from "./support/query.js";
import { LeasesService } from "./leases.service.js";
import {
  CreateLeaseDto,
  CreateLeaseInspectionDto,
  RenewLeaseDto,
  TerminateLeaseDto,
  UpdateLeaseDto,
} from "./dto/leasing.dto.js";

@ApiTags("Real Estate — Leasing")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class LeasesController {
  constructor(private readonly leases: LeasesService) {}

  @Get("leases")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List leases (q, status, property/unit/building, date range, sort, pagination)" })
  async list(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.leases.list(
      user.companyId,
      parseListQuery(
        query,
        { startDate: ["startDate"], endDate: ["endDate"], annualRent: ["annualRent"], createdAt: ["createdAt"], code: ["code"], tenantName: ["tenantName"], status: ["status"] },
        "createdAt:desc",
      ),
    );
  }

  @Get("tenants")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Tenants aggregated from their leases, with outstanding and overdue exposure" })
  async tenants(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.leases.tenants(
      user.companyId,
      parseListQuery(
        query,
        { tenantName: ["tenantName"], outstandingAmount: ["outstandingAmount"], overdueAmount: ["overdueAmount"], oldestDueDate: ["oldestDueDate"], totalLeases: ["totalLeases"] },
        "tenantName:asc",
      ),
    );
  }

  @Get("leases/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Lease detail with installments, deposits, payments and inspections" })
  async get(@CurrentUser() user: any, @Param("id") id: string) {
    return this.leases.get(user.companyId, id);
  }

  @Post("leases")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a draft lease" })
  async create(@CurrentUser() user: any, @Body() dto: CreateLeaseDto) {
    return this.leases.create(user.companyId, user.userId || user.id, dto);
  }

  @Patch("leases/:id")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Edit a draft lease" })
  async update(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateLeaseDto) {
    return this.leases.update(user.companyId, user.userId || user.id, id, dto);
  }

  @Delete("leases/:id")
  @RequirePermission("real_estate.delete")
  @ApiOperation({ summary: "Delete a draft lease (active leases must be terminated)" })
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    return this.leases.remove(user.companyId, user.userId || user.id, id);
  }

  @Post("leases/:id/activate")
  @RequirePermission("real_estate.approve")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Activate a lease: one active lease per unit, generate the schedule and the deposit" })
  async activate(@CurrentUser() user: any, @Param("id") id: string) {
    return this.leases.activate(user.companyId, user.userId || user.id, id);
  }

  @Post("leases/:id/terminate")
  @RequirePermission("real_estate.approve")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Terminate an active lease and void the unpaid future installments" })
  async terminate(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: TerminateLeaseDto) {
    return this.leases.terminate(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("leases/:id/renew")
  @RequirePermission("real_estate.approve")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Create the successor draft lease, with an optional yearly increase" })
  async renew(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: RenewLeaseDto) {
    return this.leases.renew(user.companyId, user.userId || user.id, id, dto);
  }

  @Get("inspections")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List move-in / move-out inspections" })
  async inspections(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.leases.listInspections(
      user.companyId,
      parseListQuery(query, { inspectedAt: ["inspectedAt"], createdAt: ["createdAt"] }, "inspectedAt:desc"),
    );
  }

  @Post("inspections")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Record a move-in or move-out inspection for a unit/lease" })
  async createInspection(@CurrentUser() user: any, @Body() dto: CreateLeaseInspectionDto) {
    return this.leases.createInspection(user.companyId, user.userId || user.id, dto);
  }
}
