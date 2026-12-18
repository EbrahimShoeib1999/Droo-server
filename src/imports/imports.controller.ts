import { Body, Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { IsIn, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ImportsService } from "./imports.service.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";

export class PreviewImportBody {
  @IsIn(["products", "customers", "opening_balances"])
  entity!: "products" | "customers" | "opening_balances";

  @IsOptional()
  @IsString()
  fileName?: string;

  // the sheet itself: CSV/TSV text, or the .xlsx file as base64
  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  base64?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("finance")
@Controller("imports")
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post("preview")
  // Imports write data in bulk: an administrator action, not a member one.
  @RequirePermission("company.manage")
  @ResponseMessage("Sheet previewed")
  async preview(@CurrentUser() user: any, @Body() body: PreviewImportBody) {
    return this.imports.preview(user.companyId, user.id ?? user.userId, body);
  }

  @Post(":id/commit")
  @RequirePermission("company.manage")
  @ResponseMessage("Import committed")
  async commit(@CurrentUser() user: any, @Param("id") id: string) {
    return this.imports.confirm(user.companyId, user.id ?? user.userId, id);
  }

  @Get()
  // The import log names customers and balances: reading it is an
  // administrator action like writing it.
  @RequirePermission("company.manage")
  async list(@CurrentUser() user: any) {
    return this.imports.list(user.companyId);
  }
}
