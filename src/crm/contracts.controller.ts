import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsString, IsOptional, IsBoolean, IsDefined, Allow, IsArray } from "class-validator";
import { ContractsService } from "./contracts.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateContractBody {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsDefined()
  @Allow()
  form!: any;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsBoolean()
  convertedToTasks?: boolean;

  @IsOptional()
  @IsArray()
  createdTaskIds?: string[];
}

export class UpdateContractBody {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @Allow()
  form?: any;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsBoolean()
  convertedToTasks?: boolean;

  @IsOptional()
  @IsArray()
  createdTaskIds?: string[];
}

@Controller("crm/contracts")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class ContractsController {
  constructor(private readonly contractsService: ContractsService) {}

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Contracts fetched successfully")
  async findAll(
    @CurrentUser() user: { companyId: string },
    @Query("contactId") contactId?: string,
    @Query("dealId") dealId?: string,
    @Query("status") status?: string
  ) {
    return this.contractsService.findAll(user.companyId, {
      contactId,
      dealId,
      status,
    });
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Contract fetched successfully")
  async findOne(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    return this.contractsService.findOne(id, user.companyId);
  }

  @Post()
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Contract created successfully")
  async create(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Body() body: CreateContractBody
  ) {
    const userId = user.id || user.sub || "system";
    return this.contractsService.create(body, user.companyId, userId);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Contract updated successfully")
  async update(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateContractBody
  ) {
    return this.contractsService.update(id, body, user.companyId);
  }

  @Patch(":id")
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Contract updated successfully")
  async patch(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateContractBody
  ) {
    return this.contractsService.update(id, body, user.companyId);
  }

  @Post(":id/approve")
  @RequirePermission("crm.manage_contracts")
  @ResponseMessage("Contract approved successfully")
  async approve(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Param("id") id: string
  ) {
    const userId = user.id || user.sub || "system";
    return this.contractsService.approve(id, user.companyId, userId);
  }

  @Delete(":id")
  @RequirePermission("crm.delete")
  @ResponseMessage("Contract deleted successfully")
  async remove(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    return this.contractsService.remove(id, user.companyId);
  }
}
