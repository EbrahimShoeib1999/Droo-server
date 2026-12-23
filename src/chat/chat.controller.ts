import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ChatService } from "./chat.service.js";

class CreateDmDto {
  @IsString()
  targetUserId!: string;

  @IsOptional()
  @IsString()
  participantId?: string;
}

class CreateChannelDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  topic?: string;

  @IsOptional()
  @IsIn(["public", "private"])
  visibility?: "public" | "private";

  @IsOptional()
  @IsBoolean()
  readOnly?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  memberIds?: string[];
}

class SendMessageDto {
  @IsOptional()
  @IsString()
  body?: string;

  @IsOptional()
  @IsIn(["text", "file", "image", "audio"])
  messageType?: "text" | "file" | "image" | "audio";

  @IsOptional()
  @IsArray()
  attachments?: Array<{ url: string; name: string; mimeType: string; sizeBytes: number; durationMs?: number }>;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mentionedUserIds?: string[];

  @IsOptional()
  @IsBoolean()
  mentionsEveryone?: boolean;

  @IsOptional()
  @IsString()
  parentMessageId?: string;
}

class EditMessageDto {
  @IsString()
  @MinLength(1)
  body!: string;
}

class UpdatePresenceDto {
  @IsIn(["online", "away", "busy", "offline"])
  status!: "online" | "away" | "busy" | "offline";
}

@ApiTags("Chat")
@ApiBearerAuth("bearer")
@RequireModule("chat")
@Controller("chat")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get("conversations")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "List DM conversations and channels for the authenticated user" })
  async listConversations(@CurrentUser() user: any) {
    return this.chat.listConversations(user.companyId, user.userId || user.id);
  }

  @Get("channels/public")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "List discoverable public channels in the company" })
  async listPublicChannels(@CurrentUser() user: any) {
    return this.chat.listPublicChannels(user.companyId);
  }

  @Post("conversations/dm")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Create or retrieve a direct message conversation" })
  async createDm(@CurrentUser() user: any, @Body() dto: CreateDmDto) {
    const targetUserId = dto.targetUserId ?? dto.participantId;
    return this.chat.createDm(user.companyId, user.userId || user.id, targetUserId);
  }

  @Post("channels")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Create a public or private channel" })
  async createChannel(@CurrentUser() user: any, @Body() dto: CreateChannelDto) {
    return this.chat.createChannel(user.companyId, user.userId || user.id, dto);
  }

  @Post("channels/:id/join")
  @RequirePermission("portals.chat")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Join a public channel" })
  async joinChannel(@CurrentUser() user: any, @Param("id") id: string) {
    return this.chat.joinChannel(user.companyId, user.userId || user.id, id);
  }

  @Post("channels/:id/leave")
  @RequirePermission("portals.chat")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Leave a channel" })
  async leaveChannel(@CurrentUser() user: any, @Param("id") id: string) {
    return this.chat.leaveChannel(user.companyId, user.userId || user.id, id);
  }

  @Get("conversations/:id/messages")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "List messages in a conversation or thread" })
  async listMessages(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("parentMessageId") parentMessageId?: string,
  ) {
    return this.chat.listMessages(user.companyId, user.userId || user.id, id, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      parentMessageId: parentMessageId || undefined,
    });
  }

  @Post("conversations/:id/messages")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Send a message to a conversation (broadcasts via WebSocket)" })
  async sendMessage(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chat.sendMessage(user.companyId, user.userId || user.id, user.role, id, dto);
  }

  @Patch("messages/:messageId")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Edit own chat message" })
  async editMessage(
    @CurrentUser() user: any,
    @Param("messageId") messageId: string,
    @Body() dto: EditMessageDto,
  ) {
    return this.chat.editMessage(user.companyId, user.userId || user.id, messageId, dto.body);
  }

  @Delete("messages/:messageId")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Soft-delete a chat message" })
  async deleteMessage(@CurrentUser() user: any, @Param("messageId") messageId: string) {
    return this.chat.deleteMessage(user.companyId, user.userId || user.id, user.role, messageId);
  }

  @Post("conversations/:id/read")
  @RequirePermission("portals.chat")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Mark conversation as read" })
  async markRead(@CurrentUser() user: any, @Param("id") id: string) {
    return this.chat.markRead(user.companyId, user.userId || user.id, id);
  }

  @Get("presence")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Get presence statuses for company users" })
  async getPresence(@CurrentUser() user: any) {
    return this.chat.getCompanyPresence(user.companyId);
  }

  @Patch("presence")
  @RequirePermission("portals.chat")
  @ApiOperation({ summary: "Update authenticated user presence status" })
  async updatePresence(@CurrentUser() user: any, @Body() dto: UpdatePresenceDto) {
    return this.chat.updatePresence(user.companyId, user.userId || user.id, dto.status);
  }
}
