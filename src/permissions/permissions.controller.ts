import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { IsArray, IsNotEmpty, IsOptional, IsString } from "class-validator";
import { PermissionsService, ALL_ROLE_SLUGS } from "./permissions.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

const ASSIGNABLE_ROLE_SLUGS: string[] = ALL_ROLE_SLUGS.map((r) => String(r));

export class AssignRolePermissionsBody {
  @IsArray()
  @IsString({ each: true })
  atoms!: string[];
}

export class ChangeMemberRoleBody {
  @IsString()
  role!: string;
}

export class ValidateScopeBody {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  permissionAtom?: string;
}

export class CreateCustomRoleBody {
  @IsString()
  @IsNotEmpty()
  nameAr!: string;

  @IsString()
  @IsNotEmpty()
  nameEn!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];

  @IsOptional()
  @IsArray()
  scopes?: Array<{ resource: string; level: string }>;
}

export class UpdateCustomRoleBody {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  nameAr?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  nameEn?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];

  @IsOptional()
  @IsArray()
  scopes?: Array<{ resource: string; level: string }>;
}

export class AssignCustomRoleBody {
  @IsOptional()
  @IsString()
  customRoleId?: string | null;
}

export class UpdateMemberPermissionsBody {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  grants?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  denials?: string[];
}

@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller("permissions")
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  // C1 — list all permission atoms
  @Get()
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Permissions listed")
  async listPermissions() {
    return this.permissionsService.listPermissions();
  }

  @Get("custom-roles")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Company roles retrieved")
  async listCustomRoles(@CurrentUser() user: any) {
    return this.permissionsService.listCustomRoles(user.companyId);
  }

  @Post("custom-roles")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Company role created")
  async createCustomRole(@Body() body: CreateCustomRoleBody, @CurrentUser() user: any) {
    return this.permissionsService.createCustomRole(user.companyId, user.id, body);
  }

  @Get("custom-roles/:roleId")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Company role retrieved")
  async getCustomRole(@Param("roleId") roleId: string, @CurrentUser() user: any) {
    return this.permissionsService.getCustomRole(user.companyId, roleId);
  }

  @Patch("custom-roles/:roleId")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Company role updated")
  async updateCustomRole(
    @Param("roleId") roleId: string,
    @Body() body: UpdateCustomRoleBody,
    @CurrentUser() user: any,
  ) {
    return this.permissionsService.updateCustomRole(user.companyId, user.id, roleId, body);
  }

  @Delete("custom-roles/:roleId")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Company role deleted")
  async deleteCustomRole(@Param("roleId") roleId: string, @CurrentUser() user: any) {
    return this.permissionsService.deleteCustomRole(user.companyId, user.id, roleId);
  }

  @Patch("members/:userId/custom-role")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Member company role updated")
  async assignCustomRole(
    @Param("userId") userId: string,
    @Body() body: AssignCustomRoleBody,
    @CurrentUser() user: any,
  ) {
    return this.permissionsService.assignCustomRole(
      user.companyId,
      user.id,
      userId,
      body.customRoleId ?? null,
    );
  }

  @Patch("members/:userId/permissions")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Member permissions updated")
  async updateMemberPermissions(
    @Param("userId") userId: string,
    @Body() body: UpdateMemberPermissionsBody,
    @CurrentUser() user: any,
  ) {
    return this.permissionsService.updateMemberPermissions(user.companyId, user.id, userId, body);
  }

  // C2 — permissions granted to a role
  @Get("roles/:role")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Role permissions retrieved")
  async getRole(@Param("role") role: string) {
    if (!ASSIGNABLE_ROLE_SLUGS.includes(role)) {
      throw new NotFoundException(`Unknown role: ${role}`);
    }
    return this.permissionsService.rolePermissions(role as any);
  }

  // C4 — update role (protected: system-managed roles are immutable)
  @Patch("roles/:role")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Role update rejected")
  async updateRole(@Param("role") role: string, @CurrentUser() user: any) {
    if (!ASSIGNABLE_ROLE_SLUGS.includes(role)) {
      throw new NotFoundException(`Unknown role: ${role}`);
    }
    return this.permissionsService.updateRole(user.companyId, user.id, role as any);
  }

  // C6 — assign permissions to a role (protected: system-managed roles are immutable)
  @Post("roles/:role/permissions")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Role permissions assigned")
  async assignRolePermissions(
    @Param("role") role: string,
    @Body() body: AssignRolePermissionsBody,
    @CurrentUser() user: any,
  ) {
    if (!ASSIGNABLE_ROLE_SLUGS.includes(role)) {
      throw new NotFoundException(`Unknown role: ${role}`);
    }
    return this.permissionsService.assignRolePermissions(
      user.companyId,
      user.id,
      role as any,
      body.atoms,
    );
  }

  // C6 — remove a permission from a role (protected: system-managed roles are immutable)
  @Delete("roles/:role/permissions/:atom")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Role permission removed")
  async removeRolePermission(
    @Param("role") role: string,
    @Param("atom") atom: string,
    @CurrentUser() user: any,
  ) {
    if (!ASSIGNABLE_ROLE_SLUGS.includes(role)) {
      throw new NotFoundException(`Unknown role: ${role}`);
    }
    return this.permissionsService.removeRolePermission(
      user.companyId,
      user.id,
      role as any,
      atom,
    );
  }

  // C7 — assign/change a member's role (tenant-scoped, anti-escalation, audited)
  @Patch("members/:userId/role")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Member role updated")
  async changeMemberRole(
    @Param("userId") userId: string,
    @Body() body: ChangeMemberRoleBody,
    @CurrentUser() user: any,
  ) {
    return this.permissionsService.changeMemberRole(
      user.companyId,
      user.id,
      userId,
      body.role,
    );
  }

  // C8 — effective permissions for a user
  @Get("users/:userId/effective")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Effective permissions retrieved")
  async effectivePermissions(@Param("userId") userId: string, @CurrentUser() user: any) {
    return this.permissionsService.effectivePermissions(user.companyId, user.id, userId);
  }

  // C9 — validate company scope of a role/permission
  @Post("validate-scope")
  @RequirePermission("users.manage_roles")
  @ResponseMessage("Permission scope validated")
  async validateScope(@Body() body: ValidateScopeBody, @CurrentUser() user: any) {
    return this.permissionsService.validateScope(
      user.companyId,
      user.id,
      body.userId,
      body.permissionAtom,
    );
  }
}
