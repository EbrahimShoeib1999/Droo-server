import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  UseGuards,
} from "@nestjs/common";
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { UsersService } from "./users.service.js";

class UpdateRoleBody {
  @IsString()
  @IsIn([
    "SUPER_ADMIN",
    "ADMIN",
    "MANAGER",
    "GLOBAL_HR_MANAGER",
    "EMPLOYEE",
    "VIEWER",
  ])
  role!: string;
}

class UpdateStatusBody {
  @IsString()
  @IsIn(["ACTIVE", "SUSPENDED", "REMOVED"])
  status!: string;
}

class UpdatePortalAccessBody {
  @IsOptional()
  portalAccess?: string[] | null;

  @IsOptional()
  portalSubRoles?: Record<string, unknown> | null;
}

class UpdateCustomPermissionsBody {
  @IsArray()
  @IsString({ each: true })
  customPermissions!: string[];
}

@Controller("users")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermission("company.view")
  @ResponseMessage("Company users listed")
  async list(@CurrentUser() user: any) {
    return this.usersService.listCompanyUsers(user.companyId);
  }

  @Get(":id")
  @RequirePermission("company.view")
  @ResponseMessage("User retrieved")
  async getOne(@CurrentUser() user: any, @Param("id") id: string) {
    return this.usersService.getCompanyUser(user.companyId, id);
  }

  @Patch(":id/role")
  @RequirePermission("company.manage")
  @ResponseMessage("User role updated")
  async updateRole(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: UpdateRoleBody,
  ) {
    return this.usersService.updateRole(user.companyId, user.id, id, body.role);
  }

  @Patch(":id/status")
  @RequirePermission("company.manage")
  @ResponseMessage("User status updated")
  async updateStatus(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: UpdateStatusBody,
  ) {
    return this.usersService.updateStatus(user.companyId, user.id, id, body.status);
  }

  @Patch(":id/portal-access")
  @RequirePermission("company.manage")
  @ResponseMessage("User portal access updated")
  async updatePortalAccess(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: UpdatePortalAccessBody,
  ) {
    return this.usersService.updatePortalAccess(
      user.companyId,
      user.id,
      id,
      body.portalAccess ?? null,
      body.portalSubRoles ?? null,
    );
  }

  @Patch(":id/custom-permissions")
  @RequirePermission("company.manage")
  @ResponseMessage("User custom permissions updated")
  async updateCustomPermissions(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: UpdateCustomPermissionsBody,
  ) {
    return this.usersService.updateCustomPermissions(
      user.companyId,
      user.id,
      id,
      body.customPermissions,
    );
  }

  @Delete("by-email/:email")
  @RequirePermission("company.manage")
  @ResponseMessage("User removed by email")
  async removeByEmail(
    @CurrentUser() user: any,
    @Param("email") email: string,
  ) {
    return this.usersService.removeByEmail(user.companyId, user.id, email);
  }

  @Delete(":id")
  @RequirePermission("company.manage")
  @ResponseMessage("User removed")
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    return this.usersService.remove(user.companyId, user.id, id);
  }
}