import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { IsString, IsOptional, IsBoolean } from "class-validator";
import { ContactClassificationsService } from "./contact-classifications.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateClassificationBody {
  @IsOptional()
  @IsString()
  key?: string;

  @IsString()
  nameAr!: string;

  @IsString()
  nameEn!: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  emoji?: string;
}

export class UpdateClassificationBody {
  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  nameEn?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  emoji?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}

@Controller("crm/contact-classifications")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class ContactClassificationsController {
  constructor(
    private readonly classificationsService: ContactClassificationsService
  ) {}

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Classifications loaded successfully")
  async findAll(@CurrentUser() user: { companyId: string }) {
    return this.classificationsService.findAll(user.companyId);
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Classification loaded successfully")
  async findById(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    return this.classificationsService.findById(user.companyId, id);
  }

  @Post()
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Classification created successfully")
  async create(
    @CurrentUser() user: { companyId: string },
    @Body() body: CreateClassificationBody
  ) {
    return this.classificationsService.create(user.companyId, body);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Classification updated successfully")
  async update(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateClassificationBody
  ) {
    return this.classificationsService.update(user.companyId, id, body);
  }

  @Patch(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Classification updated successfully")
  async patch(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateClassificationBody
  ) {
    return this.classificationsService.update(user.companyId, id, body);
  }

  @Delete(":id")
  @RequirePermission("crm.delete")
  @ResponseMessage("Classification deleted successfully")
  async remove(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    await this.classificationsService.remove(user.companyId, id);
    return { success: true };
  }
}
