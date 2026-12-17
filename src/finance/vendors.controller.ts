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
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { CreateVendorDto, UpdateVendorDto, VendorsService } from "./vendors.service.js";

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("finance/vendors")
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Get()
  @RequirePermission("finance.bills.manage")
  @ResponseMessage("Vendors listed")
  async list(
    @CurrentUser() user: any,
    @Query("search") search?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("active") active?: string,
  ) {
    return this.vendors.list(user.companyId, {
      search: search ?? q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      active: active === undefined ? undefined : active === "true",
    });
  }

  @Get(":id")
  @RequirePermission("finance.bills.manage")
  @ResponseMessage("Vendor retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.vendors.findOne(user.companyId, id);
  }

  @Post()
  @RequirePermission("finance.bills.manage")
  @ResponseMessage("Vendor created")
  async create(@Body() dto: CreateVendorDto, @CurrentUser() user: any) {
    return this.vendors.create(user.companyId, dto, user.id ?? user.userId);
  }

  @Patch(":id")
  @RequirePermission("finance.bills.manage")
  @ResponseMessage("Vendor updated")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateVendorDto,
    @CurrentUser() user: any,
  ) {
    return this.vendors.update(user.companyId, id, dto, user.id ?? user.userId);
  }

  @Delete(":id")
  @RequirePermission("finance.bills.manage")
  @ResponseMessage("Vendor removed")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.vendors.remove(user.companyId, id, user.id ?? user.userId);
  }
}
