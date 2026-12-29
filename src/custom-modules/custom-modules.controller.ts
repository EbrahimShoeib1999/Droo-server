import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsObject, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequireFeature } from "../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { CustomModulesService } from "./custom-modules.service.js";

class UpsertModuleDefinitionBody {
  @IsString()
  key!: string;

  @IsString()
  nameEn!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  activity?: string;

  @IsOptional()
  fields?: unknown[];

  @IsOptional()
  stages?: unknown[];

  @IsOptional()
  roleGrants?: Record<string, unknown>;

  @IsOptional()
  listConfig?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

class CreateCustomRecordBody {
  @IsOptional()
  @IsString()
  stage?: string;

  @IsObject()
  data!: Record<string, unknown>;
}

class UpdateCustomRecordBody {
  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

@ApiTags("Custom Modules")
@ApiBearerAuth("bearer")
@Controller("custom-modules")
@RequireModule("custom_modules")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class CustomModulesController {
  constructor(private readonly customModules: CustomModulesService) {}

  @Get("definitions")
  @RequirePermission("custom_modules.view")
  @ApiOperation({ summary: "List custom module definitions for the company" })
  async listDefinitions(@CurrentUser() user: any) {
    return this.customModules.listDefinitions(user.companyId);
  }

  @Put("definitions")
  @RequirePermission("custom_modules.manage_config")
  @ApiOperation({ summary: "Create or update a custom module definition" })
  async upsertDefinition(@CurrentUser() user: any, @Body() dto: UpsertModuleDefinitionBody) {
    return this.customModules.upsertDefinition(user.companyId, user.userId || user.id, dto);
  }

  @RequireFeature("custom_modules.records")
  @Get(":moduleKey/records")
  @RequirePermission("custom_modules.view")
  @ApiOperation({ summary: "List records for a custom module" })
  async listRecords(
    @CurrentUser() user: any,
    @Param("moduleKey") moduleKey: string,
    @Query("includeArchived") includeArchived?: string,
    @Access() access?: AccessContext,
  ) {
    return this.customModules.listRecords(user.companyId, moduleKey, includeArchived === "true", access);
  }

  @RequireFeature("custom_modules.records")
  @Post(":moduleKey/records")
  @RequirePermission("custom_modules.create")
  @ApiOperation({ summary: "Create a record in a custom module" })
  async createRecord(
    @CurrentUser() user: any,
    @Param("moduleKey") moduleKey: string,
    @Body() dto: CreateCustomRecordBody,
  ) {
    return this.customModules.createRecord(user.companyId, user.userId || user.id, moduleKey, dto);
  }

  @RequireFeature("custom_modules.records")
  @Patch(":moduleKey/records/:id")
  @RequirePermission("custom_modules.update")
  @ApiOperation({ summary: "Update or archive a custom module record" })
  async updateRecord(
    @CurrentUser() user: any,
    @Param("moduleKey") moduleKey: string,
    @Param("id") id: string,
    @Body() dto: UpdateCustomRecordBody,
  ) {
    return this.customModules.updateRecord(
      user.companyId,
      user.userId || user.id,
      moduleKey,
      id,
      dto,
    );
  }
}
