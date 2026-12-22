import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsEmail, IsOptional, IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { assertKnownParams, parseListQuery } from "./list-query.js";
import { OWNER_SORT_FIELDS, OwnersService } from "./owners.service.js";

class CreateOwnerBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @IsOptional()
  @IsString()
  ownerType?: string;

  @IsString()
  @MaxLength(200)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameAr?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  nationalIdOrCr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  vatNumber?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  bankAccount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  iban?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

class UpdateOwnerBody {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  ownerType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameAr?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  nationalIdOrCr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  vatNumber?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  bankAccount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  iban?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

const LIST_PARAMS = ["page", "limit", "q", "sort", "ownerType"] as const;

@ApiTags("Real Estate — Owners")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate/owners")
@RequireFeature("real_estate.owners")
export class OwnersController {
  constructor(private readonly owners: OwnersService) {}

  @Get()
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List owners with their holdings summary" })
  async list(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, LIST_PARAMS);
    const parsed = parseListQuery(query, OWNER_SORT_FIELDS);
    return this.owners.list(user.companyId, parsed, { ownerType: query.ownerType });
  }

  @Get(":id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "One owner with shares, agreements and recent statements" })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.owners.findOne(user.companyId, id);
  }

  @Post()
  @RequirePermission("real_estate.create")
  @ResponseMessage("Owner created")
  @ApiOperation({ summary: "Create an owner" })
  async create(@Body() body: CreateOwnerBody, @CurrentUser() user: any) {
    return this.owners.create(user.companyId, user.userId ?? user.id, body);
  }

  @Patch(":id")
  @RequirePermission("real_estate.create")
  @ResponseMessage("Owner updated")
  @ApiOperation({ summary: "Update an owner" })
  async update(@Param("id") id: string, @Body() body: UpdateOwnerBody, @CurrentUser() user: any) {
    return this.owners.update(user.companyId, user.userId ?? user.id, id, body);
  }

  @Delete(":id")
  @RequirePermission("real_estate.delete")
  @ResponseMessage("Owner archived")
  @ApiOperation({ summary: "Archive an owner (refused while agreements or statements exist)" })
  async archive(@Param("id") id: string, @CurrentUser() user: any) {
    return this.owners.archive(user.companyId, user.userId ?? user.id, id);
  }
}
