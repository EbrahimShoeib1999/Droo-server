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
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RealEstateService } from "./real-estate.service.js";

class CreatePropertyBody {
  @IsString()
  nameEn!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  propertyType?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsNumber()
  totalArea?: number;

  @IsOptional()
  @IsArray()
  floors?: unknown[];

  @IsOptional()
  @IsString()
  currency?: string;
}

class UpdatePropertyBody {
  @IsOptional()
  @IsString()
  nameEn?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}

class CreateBuildingBody {
  @IsString()
  propertyId!: string;

  @IsString()
  nameEn!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;
}

class CreateUnitBody {
  @IsString()
  propertyId!: string;

  @IsOptional()
  @IsString()
  buildingId?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  unitType?: string;

  @IsOptional()
  @IsNumber()
  askingRent?: number;
}

class CreateOwnershipBody {
  @IsString()
  propertyId!: string;

  @IsString()
  ownerName!: string;

  @IsOptional()
  @IsString()
  ownerType?: string;

  @IsOptional()
  @IsNumber()
  sharePercent?: number;
}

class CreateLeaseBody {
  @IsString()
  unitId!: string;

  @IsString()
  tenantName!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  @IsNumber()
  @Min(1)
  annualRent!: number;

  @IsOptional()
  @IsString()
  paymentFrequency?: string;

  @IsOptional()
  @IsNumber()
  depositAmount?: number;

  @IsOptional()
  @IsString()
  tenantPhone?: string;
}

class RecordPaymentBody {
  @IsString()
  leaseId!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsString()
  method?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

class CreateExpenseBody {
  @IsString()
  propertyId!: string;

  @IsString()
  description!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsString()
  category?: string;
}

class CreateInspectionBody {
  @IsString()
  unitId!: string;

  @IsOptional()
  @IsString()
  inspectionType?: string;

  @IsOptional()
  @IsArray()
  checklist?: unknown[];

  @IsOptional()
  @IsString()
  notes?: string;
}

@ApiTags("Real Estate")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class RealEstateController {
  constructor(private readonly rem: RealEstateService) {}

  @Get("properties")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List real estate properties" })
  async listProperties(@CurrentUser() user: any, @Query("status") status?: string) {
    return this.rem.listProperties(user.companyId, { status });
  }

  @Get("properties/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Get property details with buildings, units, and ownerships" })
  async getProperty(@CurrentUser() user: any, @Param("id") id: string) {
    return this.rem.getProperty(user.companyId, id);
  }

  @Post("properties")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a property" })
  async createProperty(@CurrentUser() user: any, @Body() dto: CreatePropertyBody) {
    return this.rem.createProperty(user.companyId, user.userId || user.id, dto);
  }

  @Patch("properties/:id")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Update a property" })
  async updateProperty(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdatePropertyBody,
  ) {
    return this.rem.updateProperty(user.companyId, user.userId || user.id, id, dto);
  }

  @Get("buildings")
  @RequirePermission("real_estate.view")
  async listBuildings(@CurrentUser() user: any, @Query("propertyId") propertyId?: string) {
    return this.rem.listBuildings(user.companyId, propertyId);
  }

  @Post("buildings")
  @RequirePermission("real_estate.create")
  async createBuilding(@CurrentUser() user: any, @Body() dto: CreateBuildingBody) {
    return this.rem.createBuilding(user.companyId, user.userId || user.id, dto);
  }

  @Get("units")
  @RequirePermission("real_estate.view")
  async listUnits(
    @CurrentUser() user: any,
    @Query("propertyId") propertyId?: string,
    @Query("occupancyStatus") occupancyStatus?: string,
  ) {
    return this.rem.listUnits(user.companyId, { propertyId, occupancyStatus });
  }

  @Post("units")
  @RequirePermission("real_estate.create")
  async createUnit(@CurrentUser() user: any, @Body() dto: CreateUnitBody) {
    return this.rem.createUnit(user.companyId, user.userId || user.id, dto);
  }

  @Get("ownerships")
  @RequirePermission("real_estate.view")
  async listOwnerships(@CurrentUser() user: any, @Query("propertyId") propertyId?: string) {
    return this.rem.listOwnerships(user.companyId, propertyId);
  }

  @Post("ownerships")
  @RequirePermission("real_estate.create")
  async createOwnership(@CurrentUser() user: any, @Body() dto: CreateOwnershipBody) {
    return this.rem.createOwnership(user.companyId, user.userId || user.id, dto);
  }

  @Get("leases")
  @RequirePermission("real_estate.view")
  async listLeases(
    @CurrentUser() user: any,
    @Query("unitId") unitId?: string,
    @Query("status") status?: string,
  ) {
    return this.rem.listLeases(user.companyId, { unitId, status });
  }

  @Post("leases")
  @RequirePermission("real_estate.create")
  async createLease(@CurrentUser() user: any, @Body() dto: CreateLeaseBody) {
    return this.rem.createLease(user.companyId, user.userId || user.id, dto);
  }

  @Post("leases/:id/activate")
  @RequirePermission("real_estate.approve")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Activate a draft lease, generate installments, and mark unit occupied" })
  async activateLease(@CurrentUser() user: any, @Param("id") id: string) {
    return this.rem.activateLease(user.companyId, user.userId || user.id, id);
  }

  @Post("payments")
  @RequirePermission("real_estate.collect")
  @ApiOperation({ summary: "Record an idempotent rent payment allocated across lease installments" })
  async recordPayment(@CurrentUser() user: any, @Body() dto: RecordPaymentBody) {
    return this.rem.recordPayment(user.companyId, user.userId || user.id, dto);
  }

  @Get("deposits")
  @RequirePermission("real_estate.deposits")
  async listDeposits(@CurrentUser() user: any, @Query("leaseId") leaseId?: string) {
    return this.rem.listDeposits(user.companyId, leaseId);
  }

  @Get("expenses")
  @RequirePermission("real_estate.view")
  async listExpenses(@CurrentUser() user: any, @Query("propertyId") propertyId?: string) {
    return this.rem.listExpenses(user.companyId, propertyId);
  }

  @Post("expenses")
  @RequirePermission("real_estate.create")
  async createExpense(@CurrentUser() user: any, @Body() dto: CreateExpenseBody) {
    return this.rem.createExpense(user.companyId, user.userId || user.id, dto);
  }

  @Post("expenses/:id/approve")
  @RequirePermission("real_estate.approve")
  @HttpCode(HttpStatus.OK)
  async approveExpense(@CurrentUser() user: any, @Param("id") id: string) {
    return this.rem.approveExpense(user.companyId, user.userId || user.id, id);
  }

  @Get("inspections")
  @RequirePermission("real_estate.view")
  async listInspections(@CurrentUser() user: any, @Query("unitId") unitId?: string) {
    return this.rem.listInspections(user.companyId, unitId);
  }

  @Post("inspections")
  @RequirePermission("real_estate.create")
  async createInspection(@CurrentUser() user: any, @Body() dto: CreateInspectionBody) {
    return this.rem.createInspection(user.companyId, user.userId || user.id, dto);
  }
}
