import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { WhatsAppAdminService, requireCompany } from "./whatsapp-admin.service.js";

interface RequestUser {
  userId: string;
  companyId?: string;
}

class ReplyBody {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

class AssignBody {
  @IsString()
  userId!: string;
}

@ApiTags("WhatsApp")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, EntitlementGuard)
@RequireModule("whatsapp")
@Controller("whatsapp/conversations")
export class WhatsAppInboxController {
  constructor(private readonly admin: WhatsAppAdminService) {}

  @Get()
  @RequirePermission("whatsapp.view")
  @ApiOperation({ summary: "Conversations for this company (newest activity first)" })
  async list(
    @CurrentUser() user: RequestUser,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
  ) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : undefined;
    return this.admin.listConversations(
      requireCompany(user.companyId),
      status,
      Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    );
  }

  @Get(":id/messages")
  @RequirePermission("whatsapp.view")
  @ApiOperation({ summary: "Message history of one conversation" })
  async messages(@CurrentUser() user: RequestUser, @Param("id") id: string, @Query("limit") limit?: string) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : undefined;
    return this.admin.getMessages(
      requireCompany(user.companyId),
      id,
      Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    );
  }

  @Post(":id/reply")
  @RequirePermission("whatsapp.send")
  @ApiOperation({ summary: "Send a free-form reply inside an open conversation" })
  async reply(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() body: ReplyBody) {
    return this.admin.reply(requireCompany(user.companyId), user.userId, id, body.body);
  }

  @Post(":id/assign")
  @RequirePermission("whatsapp.manage")
  @ApiOperation({ summary: "Assign a conversation to a team member" })
  async assign(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() body: AssignBody) {
    return this.admin.assign(requireCompany(user.companyId), id, body.userId);
  }

  @Post(":id/close")
  @RequirePermission("whatsapp.manage")
  @ApiOperation({ summary: "Close a conversation" })
  async close(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.admin.close(requireCompany(user.companyId), id);
  }
}
