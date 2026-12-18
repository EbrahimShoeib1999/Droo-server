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
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { IsString, IsOptional } from "class-validator";
import { NotesService } from "./notes.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateNoteBody {
  @IsString()
  content!: string;

  @IsString()
  entityType!: string;

  @IsString()
  entityId!: string;

  @IsOptional()
  @IsString()
  authorId?: string; // Accepted for backward compatibility with legacy frontend callers, but ignored by NotesService in favor of authenticated userId
}

export class UpdateNoteBody {
  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  entityId?: string;
}

@Controller("crm/notes")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Notes fetched successfully")
  async findAll(
    @CurrentUser() user: { companyId: string },
    @Query("entityType") entityType?: string,
    @Query("entityId") entityId?: string,
    @Query("authorId") authorId?: string
  ) {
    return this.notesService.findAll(user.companyId, {
      entityType,
      entityId,
      authorId,
    });
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Note fetched successfully")
  async findById(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    return this.notesService.findById(user.companyId, id);
  }

  @Post()
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Note created successfully")
  async create(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Body() body: CreateNoteBody
  ) {
    const userId = user.id || user.sub;
    if (!userId) {
      throw new UnauthorizedException("User identity not available");
    }
    return this.notesService.create(user.companyId, userId, body);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Note updated successfully")
  async update(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateNoteBody
  ) {
    return this.notesService.update(user.companyId, id, body);
  }

  @Patch(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Note updated successfully")
  async patch(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string,
    @Body() body: UpdateNoteBody
  ) {
    return this.notesService.update(user.companyId, id, body);
  }

  @Delete(":id")
  // Deleting a CRM note is a delete, not a read: a viewer could remove records.
  @RequirePermission("crm.delete")
  @ResponseMessage("Note deleted successfully")
  async remove(
    @CurrentUser() user: { companyId: string },
    @Param("id") id: string
  ) {
    await this.notesService.remove(user.companyId, id);
    return { success: true };
  }
}
