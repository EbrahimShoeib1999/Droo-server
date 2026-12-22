import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsDateString, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { IsDecimalInput } from "./decimal-input.decorator.js";
import {
  AGREEMENT_SORT_FIELDS,
  ManagementAgreementsService,
} from "./management-agreements.service.js";
import { assertKnownParams, parseListQuery } from "./list-query.js";

class CreateAgreementBody {
  @IsString()
  ownerId!: string;

  @IsOptional()
  @IsString()
  propertyId?: string | null;

  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  unitId?: string | null;

  @IsOptional()
  @IsDecimalInput()
  feePercent?: string | number;

  @IsOptional()
  @IsDecimalInput()
  feeFixed?: string | number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsDateString()
  startsAt!: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  terms?: string;
}

class UpdateAgreementBody {
  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  @IsString()
  propertyId?: string | null;

  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  unitId?: string | null;

  @IsOptional()
  @IsDecimalInput()
  feePercent?: string | number;

  @IsOptional()
  @IsDecimalInput()
  feeFixed?: string | number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  terms?: string;
}

class TerminateAgreementBody {
  @IsOptional()
  @IsDateString()
  endsAt?: string;
}

const LIST_PARAMS = ["page", "limit", "q", "sort", "ownerId", "propertyId", "unitId", "status"] as const;

@ApiTags("Real Estate — Management agreements")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate/management-agreements")
@RequireFeature("real_estate.owners")
export class ManagementAgreementsController {
  constructor(private readonly agreements: ManagementAgreementsService) {}

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List management agreements (the fee the statements apply)" })
  async list(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, LIST_PARAMS);
    const parsed = parseListQuery(query, AGREEMENT_SORT_FIELDS, "startsAt");
    return this.agreements.list(user.companyId, parsed, {
      ownerId: query.ownerId,
      propertyId: query.propertyId,
      unitId: query.unitId,
      status: query.status,
    });
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "One management agreement" })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.agreements.findOne(user.companyId, id);
  }

  @Post()
  @RequirePermission("real_estate.create")
  @ResponseMessage("Management agreement created")
  @ApiOperation({ summary: "Create a management agreement" })
  async create(@Body() body: CreateAgreementBody, @CurrentUser() user: any) {
    return this.agreements.create(user.companyId, user.userId ?? user.id, body);
  }

  @Patch(":id")
  @RequirePermission("real_estate.create")
  @ResponseMessage("Management agreement updated")
  @ApiOperation({ summary: "Update a management agreement" })
  async update(@Param("id") id: string, @Body() body: UpdateAgreementBody, @CurrentUser() user: any) {
    return this.agreements.update(user.companyId, user.userId ?? user.id, id, body);
  }

  @Post(":id/terminate")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Management agreement terminated")
  @ApiOperation({ summary: "Terminate an agreement (the row stays for past statements)" })
  async terminate(
    @Param("id") id: string,
    @Body() body: TerminateAgreementBody,
    @CurrentUser() user: any,
  ) {
    return this.agreements.terminate(user.companyId, user.userId ?? user.id, id, body.endsAt);
  }
}
