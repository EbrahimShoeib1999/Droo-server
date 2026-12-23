import {
  Body,
  Controller,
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
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { FacilitiesService } from "./facilities.service.js";

export class CreateFacilityBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  kind?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsNumber()
  area?: number;

  @IsOptional()
  @IsIn(["operational", "under_maintenance", "closed"])
  status?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateFacilityBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsIn(["operational", "under_maintenance", "closed"])
  status?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

class CreateAssetBody {
  @IsString()
  tag!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  facilityId?: string;
}

class CreateVendorBody {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;
}

class CreatePmScheduleBody {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  assetId?: string;

  @IsOptional()
  @IsString()
  facilityId?: string;

  @IsInt()
  @Min(1)
  intervalDays!: number;
}

class CreateWorkOrderBody {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  facilityId?: string;

  @IsOptional()
  @IsString()
  assetId?: string;

  @IsOptional()
  @IsString()
  vendorId?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  scheduleId?: string;

  @IsOptional()
  @IsString()
  priority?: string;
}

class TransitionWorkOrderBody {
  @IsString()
  status!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

@ApiTags("Facilities")
@ApiBearerAuth("bearer")
@RequireModule("facilities")
@Controller("facilities")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class FacilitiesController {
  constructor(private readonly fm: FacilitiesService) {}

  @Get()
  @RequirePermission("facilities.view")
  @ApiOperation({ summary: "List facilities" })
  async listFacilities(@CurrentUser() user: any) {
    return this.fm.listFacilities(user.companyId);
  }

  @Post()
  @RequirePermission("facilities.manage")
  async createFacility(@CurrentUser() user: any, @Body() dto: CreateFacilityBody) {
    return this.fm.createFacility(user.companyId, user.userId || user.id, dto);
  }

  @Get(":id")
  @RequirePermission("facilities.view")
  @ApiOperation({ summary: "Get facility by ID" })
  async getFacility(@CurrentUser() user: any, @Param("id") id: string) {
    return this.fm.getFacility(user.companyId, id);
  }

  @Patch(":id")
  @RequirePermission("facilities.manage")
  async updateFacility(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateFacilityBody,
  ) {
    return this.fm.updateFacility(user.companyId, user.userId || user.id, id, dto);
  }

  @Get("assets")
  @RequirePermission("facilities.view")
  async listAssets(@CurrentUser() user: any, @Query("facilityId") facilityId?: string) {
    return this.fm.listAssets(user.companyId, facilityId);
  }

  @Post("assets")
  @RequirePermission("facilities.manage")
  async createAsset(@CurrentUser() user: any, @Body() dto: CreateAssetBody) {
    return this.fm.createAsset(user.companyId, user.userId || user.id, dto);
  }

  @Get("vendors")
  @RequirePermission("facilities.view")
  async listVendors(@CurrentUser() user: any) {
    return this.fm.listVendors(user.companyId);
  }

  @Post("vendors")
  @RequirePermission("facilities.manage")
  async createVendor(@CurrentUser() user: any, @Body() dto: CreateVendorBody) {
    return this.fm.createVendor(user.companyId, dto);
  }

  @Get("schedules")
  @RequirePermission("facilities.view")
  async listSchedulesAlias(@CurrentUser() user: any) {
    return this.fm.listPmSchedules(user.companyId);
  }

  @Post("schedules")
  @RequirePermission("facilities.manage")
  async createScheduleAlias(@CurrentUser() user: any, @Body() dto: CreatePmScheduleBody) {
    return this.fm.createPmSchedule(user.companyId, dto);
  }

  @Get("pm-schedules")
  @RequirePermission("facilities.view")
  async listPmSchedules(@CurrentUser() user: any) {
    return this.fm.listPmSchedules(user.companyId);
  }

  @Post("pm-schedules")
  @RequirePermission("facilities.manage")
  async createPmSchedule(@CurrentUser() user: any, @Body() dto: CreatePmScheduleBody) {
    return this.fm.createPmSchedule(user.companyId, dto);
  }

  @Get("work-orders")
  @RequirePermission("facilities.view")
  async listWorkOrders(@CurrentUser() user: any, @Query("status") status?: string) {
    return this.fm.listWorkOrders(user.companyId, status);
  }

  @Post("work-orders")
  @RequirePermission("facilities.manage")
  async createWorkOrder(@CurrentUser() user: any, @Body() dto: CreateWorkOrderBody) {
    return this.fm.createWorkOrder(user.companyId, user.userId || user.id, dto);
  }

  @Post("work-orders/:id/transition")
  @RequirePermission("facilities.manage")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Transition a work order status with history tracking" })
  async transitionWorkOrder(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: TransitionWorkOrderBody,
  ) {
    return this.fm.transitionWorkOrder(
      user.companyId,
      user.userId || user.id,
      id,
      dto.status,
      dto.note,
    );
  }
}
