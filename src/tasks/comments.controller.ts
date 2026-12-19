import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { TasksService } from "./tasks.service.js";
import { CreateCommentDto, UpdateCommentDto } from "./dto/create-comment.dto.js";

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller("tasks")
export class CommentsController {
  constructor(private readonly tasksService: TasksService) {}

  @Get(":taskId/comments")
  @RequirePermission("tasks.view")
  @ResponseMessage("Comments listed")
  async getComments(
    @CurrentUser() user: any,
    @Param("taskId") taskId: string
  ) {
    return this.tasksService.findComments(user.companyId, taskId);
  }

  @Post(":taskId/comments")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Comment created successfully")
  async createComment(
    @CurrentUser() user: any,
    @Param("taskId") taskId: string,
    @Body() dto: CreateCommentDto
  ) {
    return this.tasksService.createComment(
      user.companyId,
      user.id,
      taskId,
      dto
    );
  }

  @Put("comments/:commentId")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Comment updated successfully")
  async updateComment(
    @CurrentUser() user: any,
    @Param("commentId") commentId: string,
    @Body() dto: UpdateCommentDto
  ) {
    return this.tasksService.updateComment(
      user.companyId,
      user.id,
      commentId,
      dto
    );
  }

  @Delete("comments/:commentId")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Comment deleted successfully")
  async deleteComment(
    @CurrentUser() user: any,
    @Param("commentId") commentId: string
  ) {
    await this.tasksService.removeComment(user.companyId, user.id, commentId);
    return null;
  }
}
