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
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequireFeature } from "../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ListQueryDto } from "../common/dto/list-query.dto.js";
import { AgencyContentService } from "./agency-content.service.js";

class ContentListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  campaignId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  includeArchived?: boolean;
}

class CalendarQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

class CreateContentBody {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  titleAr?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  campaignId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsIn(["post", "reel", "story", "article", "video", "email"])
  kind?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  channel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  brief?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;
}

class UpdateContentBody {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  titleAr?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  campaignId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsIn(["post", "reel", "story", "article", "video", "email"])
  kind?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  channel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  brief?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsDateString()
  publishedAt?: string;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

class TransitionContentBody {
  @IsIn(["idea", "drafting", "review", "approved", "scheduled", "published", "rejected"])
  status!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

class CreateVersionBody {
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  body?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mediaUrls?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

class RequestApprovalBody {
  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

class ApprovalListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @IsOptional()
  @IsString()
  contentItemId?: string;

  @IsOptional()
  @IsDateString()
  dueBefore?: string;
}

class ApprovalDecisionBody {
  @IsIn(["approved", "changes_requested", "rejected"])
  decision!: "approved" | "changes_requested" | "rejected";

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

class ApprovalCommentBody {
  @IsString()
  @MaxLength(4000)
  body!: string;

  @IsOptional()
  @IsString()
  authorId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  authorName?: string;
}

/**
 * The content calendar, its versions, and the client approval round on top of
 * them. Nothing here talks to a social platform: the calendar records what the
 * team is making and what the client said about it.
 */
@ApiTags("Agency")
@ApiBearerAuth("bearer")
@Controller("agency")
@RequireModule("agency")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireFeature("agency.content")
export class AgencyContentController {
  constructor(private readonly content: AgencyContentService) {}

  @Get("content")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "List content calendar items" })
  async list(@CurrentUser() user: any, @Query() query: ContentListQueryDto) {
    return this.content.listContent(user.companyId, query);
  }

  @Get("content/calendar")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "The calendar grouped by day" })
  async calendar(@CurrentUser() user: any, @Query() query: CalendarQueryDto) {
    return this.content.calendar(user.companyId, query.from, query.to);
  }

  @Post("content")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Content item created")
  async create(@CurrentUser() user: any, @Body() dto: CreateContentBody) {
    return this.content.createContentItem(user.companyId, user.userId || user.id, dto);
  }

  @Get("content/:id")
  @RequirePermission("marketing.view")
  async findOne(@CurrentUser() user: any, @Param("id") id: string) {
    return this.content.getContentItem(user.companyId, id);
  }

  @Patch("content/:id")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Content item updated")
  async update(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateContentBody,
  ) {
    return this.content.updateContentItem(user.companyId, user.userId || user.id, id, dto);
  }

  @Delete("content/:id")
  @RequirePermission("marketing.delete")
  @ResponseMessage("Content item archived")
  async archive(@CurrentUser() user: any, @Param("id") id: string) {
    return this.content.archiveContent(user.companyId, user.userId || user.id, id);
  }

  @Post("content/:id/transition")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Content status changed")
  async transition(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: TransitionContentBody,
  ) {
    return this.content.transitionContent(
      user.companyId,
      user.userId || user.id,
      id,
      dto.status,
      dto.note,
    );
  }

  @Get("content/:id/versions")
  @RequirePermission("marketing.view")
  async listVersions(@CurrentUser() user: any, @Param("id") id: string) {
    return this.content.listVersions(user.companyId, id);
  }

  @Post("content/:id/versions")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Version saved")
  async addVersion(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateVersionBody,
  ) {
    return this.content.addVersion(user.companyId, user.userId || user.id, id, dto);
  }

  @Post("content/:id/approvals")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Approval requested")
  async requestApproval(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: RequestApprovalBody,
  ) {
    return this.content.requestApproval(user.companyId, user.userId || user.id, id, dto);
  }

  @Get("approvals")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Client approvals waiting for a decision" })
  async listApprovals(@CurrentUser() user: any, @Query() query: ApprovalListQueryDto) {
    return this.content.listApprovals(user.companyId, query);
  }

  @Get("approvals/:id")
  @RequirePermission("marketing.view")
  async getApproval(@CurrentUser() user: any, @Param("id") id: string) {
    return this.content.getApproval(user.companyId, id);
  }

  @Post("approvals/:id/decision")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Approval decided")
  async decideApproval(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: ApprovalDecisionBody,
  ) {
    return this.content.decideApproval(
      user.companyId,
      user.userId || user.id,
      id,
      dto.decision,
      dto.note,
    );
  }

  @Post("approvals/:id/comments")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Comment added")
  async addComment(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: ApprovalCommentBody,
  ) {
    return this.content.addApprovalComment(user.companyId, user.userId || user.id, id, dto);
  }
}
