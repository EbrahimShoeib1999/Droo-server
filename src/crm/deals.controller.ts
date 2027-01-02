import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { IsString, IsOptional, IsNumber, IsBoolean } from "class-validator";
import { DealsService } from "./deals.service.js";
import { DealsConversionService } from "./deals-conversion.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateDealBody {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsNumber()
  probability?: number;

  @IsOptional()
  expectedCloseDate?: string | Date | null;

  @IsOptional()
  @IsString()
  contactId?: string | null;

  @IsOptional()
  @IsString()
  leadId?: string | null;

  @IsOptional()
  @IsString()
  assignedToId?: string | null;

  @IsOptional()
  @IsString()
  assignedTo?: string | null;

  @IsOptional()
  ownerId?: string | null;

  @IsOptional()
  tags?: any;
}

export class UpdateDealBody {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsNumber()
  probability?: number;

  @IsOptional()
  expectedCloseDate?: string | Date | null;

  @IsOptional()
  @IsString()
  contactId?: string | null;

  @IsOptional()
  @IsString()
  leadId?: string | null;

  @IsOptional()
  @IsString()
  assignedToId?: string | null;

  @IsOptional()
  @IsString()
  assignedTo?: string | null;

  @IsOptional()
  ownerId?: string | null;

  @IsOptional()
  tags?: any;
}

export class ConvertDealBody {
  @IsOptional()
  @IsBoolean()
  createProject?: boolean;

  @IsOptional()
  @IsBoolean()
  generateTasks?: boolean;

  @IsOptional()
  @IsString()
  projectName?: string;

  @IsOptional()
  @IsString()
  projectDescription?: string;

  @IsOptional()
  @IsString()
  projectOwnerId?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}
@RequireModule("crm")
@ApiTags("CRM")
@ApiBearerAuth("bearer")
@Controller("crm/deals")
export class DealsController {
  constructor(
    private readonly dealsService: DealsService,
    private readonly dealsConversion: DealsConversionService,
  ) {}

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("crm.manage_deals")
  @ResponseMessage("Deal created")
  async create(@Body() body: CreateDealBody, @CurrentUser() user: any) {
    return this.dealsService.create(
      { ...body, companyId: user.companyId },
      user.companyId
    );
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

  @RequirePermission("crm.view")
  @ResponseMessage("Deals listed")
  async findAll(@CurrentUser() user: any, @Access() access?: AccessContext) {
    return this.dealsService.findAll(user.companyId, access);
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("crm.view")
  @ResponseMessage("Deal retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any, @Access() access?: AccessContext) {
    return this.dealsService.findOne(id, user.companyId, access);
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("crm.manage_deals")
  @ResponseMessage("Deal updated")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateDealBody,
    @CurrentUser() user: any
  ) {
    return this.dealsService.update(id, body, user.companyId);
  }

  @Patch(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي patch (id)", description: ":id" })
@ApiOperation({ summary: "تعديل جزئي patch (id)", description: ":id" })

  @RequirePermission("crm.manage_deals")
  @ResponseMessage("Deal updated")
  async patch(
    @Param("id") id: string,
    @Body() body: UpdateDealBody,
    @CurrentUser() user: any
  ) {
    return this.dealsService.update(id, body, user.companyId);
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

  @RequirePermission("crm.delete")
  @ResponseMessage("Deal deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    await this.dealsService.remove(id, user.companyId);
    return { removed: true };
  }

  @Post(":id/convert-to-customer")
  @UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
  @HttpCode(200)
  @ApiResponse({ status: 200, description: "Deal converted to customer and project" })
  @ApiResponse({ status: 400, description: "Validation error - deal not WON or missing closing info" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  @ApiResponse({ status: 403, description: "Forbidden - insufficient permissions or scope" })
  @ApiResponse({ status: 404, description: "Deal not found" })
  @ApiOperation({ summary: "Convert a Won deal to Customer, optionally create Project and generate Tasks" })
  @RequirePermission("crm.manage_deals")
  @ResponseMessage("Deal converted to customer")
  async convertToCustomer(
    @Param("id") id: string,
    @Body() body: ConvertDealBody,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    return this.dealsConversion.convertDeal(
      user.companyId,
      id,
      user.id,
      {
        createProject: body.createProject,
        generateTasks: body.generateTasks,
        projectName: body.projectName,
        projectDescription: body.projectDescription,
        projectOwnerId: body.projectOwnerId,
        idempotencyKey: body.idempotencyKey,
      },
      access,
    );
  }
}
