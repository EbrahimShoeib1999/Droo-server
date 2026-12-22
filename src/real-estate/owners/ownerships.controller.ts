import { Body, Controller, Get, Param, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsArray, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { IsDecimalInput } from "./decimal-input.decorator.js";
import { OwnershipsService } from "./ownerships.service.js";

class UnitShareBody {
  @IsString()
  ownerId!: string;

  @IsDecimalInput()
  sharePercent!: string | number;
}

class ReplaceUnitSharesBody {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UnitShareBody)
  ownerships!: UnitShareBody[];
}

class PropertyShareBody {
  @IsString()
  @MaxLength(200)
  ownerName!: string;

  @IsOptional()
  @IsString()
  ownerType?: string;

  @IsDecimalInput()
  sharePercent!: string | number;

  @IsOptional()
  @IsString()
  nationalIdOrCr?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  bankAccount?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

class ReplacePropertySharesBody {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PropertyShareBody)
  ownerships!: PropertyShareBody[];
}

@ApiTags("Real Estate — Ownership")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate")
@RequireFeature("real_estate.owners")
export class OwnershipsController {
  constructor(private readonly ownerships: OwnershipsService) {}

  @Get("units/:unitId/ownerships")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "The owner shares of one unit (the allocation statements use)" })
  async listUnitShares(@Param("unitId") unitId: string, @CurrentUser() user: any) {
    return this.ownerships.listUnitShares(user.companyId, unitId);
  }

  @Put("units/:unitId/ownerships")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Unit ownership replaced")
  @ApiOperation({ summary: "Replace a unit's owner shares; the set must total exactly 100" })
  async replaceUnitShares(
    @Param("unitId") unitId: string,
    @Body() body: ReplaceUnitSharesBody,
    @CurrentUser() user: any,
  ) {
    return this.ownerships.replaceUnitShares(
      user.companyId,
      user.userId ?? user.id,
      unitId,
      body.ownerships,
    );
  }

  @Get("properties/:propertyId/ownerships")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "The property-level ownership register" })
  async listPropertyShares(@Param("propertyId") propertyId: string, @CurrentUser() user: any) {
    return this.ownerships.listPropertyShares(user.companyId, propertyId);
  }

  @Put("properties/:propertyId/ownerships")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Property ownership replaced")
  @ApiOperation({ summary: "Replace a property's ownership register; the set must total exactly 100" })
  async replacePropertyShares(
    @Param("propertyId") propertyId: string,
    @Body() body: ReplacePropertySharesBody,
    @CurrentUser() user: any,
  ) {
    return this.ownerships.replacePropertyShares(
      user.companyId,
      user.userId ?? user.id,
      propertyId,
      body.ownerships,
    );
  }
}
