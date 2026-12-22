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
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { parseListQuery } from "../leasing/support/query.js";
import { MaintenanceService } from "./maintenance.service.js";
import {
  CreateMaintenanceRequestDto,
  MaintenanceStatusDto,
  UpdateMaintenanceRequestDto,
} from "./dto/maintenance.dto.js";

@ApiTags("Real Estate — Maintenance")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireFeature("real_estate.maintenance")
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get("maintenance-requests")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List maintenance requests (q, status, priority, property/unit/assignee, sort, pagination)" })
  async list(@CurrentUser() user: any, @Query() query: Record<string, any>) {
    return this.maintenance.list(
      user.companyId,
      parseListQuery(
        query,
        { createdAt: ["createdAt"], scheduledAt: ["scheduledAt"], completedAt: ["completedAt"], priority: ["priority"], status: ["status"], code: ["code"] },
        "createdAt:desc",
      ),
    );
  }

  @Get("maintenance-requests/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Maintenance request detail" })
  async get(@CurrentUser() user: any, @Param("id") id: string) {
    return this.maintenance.get(user.companyId, id);
  }

  @Post("maintenance-requests")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Raise a maintenance request (assignee, cost and payer optional)" })
  async create(@CurrentUser() user: any, @Body() dto: CreateMaintenanceRequestDto) {
    return this.maintenance.create(user.companyId, user.userId || user.id, dto);
  }

  @Patch("maintenance-requests/:id")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Update or assign a maintenance request" })
  async update(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateMaintenanceRequestDto) {
    return this.maintenance.update(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("maintenance-requests/:id/status")
  @RequirePermission("real_estate.create")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Move a request through its allowed statuses; completing with a cost books the expense" })
  async status(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: MaintenanceStatusDto) {
    return this.maintenance.setStatus(user.companyId, user.userId || user.id, id, dto);
  }

  @Delete("maintenance-requests/:id")
  @RequirePermission("real_estate.delete")
  @ApiOperation({ summary: "Delete a new or cancelled maintenance request" })
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    return this.maintenance.remove(user.companyId, user.userId || user.id, id);
  }
}
