import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsOptional, IsString, MinLength } from "class-validator";
import { v4 as uuidv4 } from "uuid";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";

class EscalateSupportDto {
  @IsString()
  @MinLength(1)
  subject!: string;

  @IsString()
  @MinLength(1)
  description!: string;

  @IsOptional()
  @IsString()
  priority?: string;
}

@ApiTags("Support")
@ApiBearerAuth("bearer")
@Controller("support")
@UseGuards(JwtAuthGuard)
export class SupportController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Post("escalate")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Escalate a support request to platform staff" })
  async escalate(@CurrentUser() user: any, @Body() dto: EscalateSupportDto) {
    const id = uuidv4();
    const userId = user.userId || user.id;
    const priority = dto.priority || "medium";
    const createdAt = new Date().toISOString();

    await this.prisma.platformNotification.create({
      data: {
        category: "SUPPORT",
        title: `Support Escalation: ${dto.subject}`,
        message: dto.description.slice(0, 500),
        severity: priority === "urgent" || priority === "high" ? "warning" : "info",
      },
    });

    if (user.companyId) {
      await this.audit.log({
        companyId: user.companyId,
        actorUserId: userId,
        action: "SUPPORT_ESCALATED",
        resourceType: "SupportEscalation",
        resourceId: id,
        after: { subject: dto.subject, priority },
      });
    }

    return {
      id,
      userId,
      subject: dto.subject,
      description: dto.description,
      priority,
      status: "open",
      createdAt,
    };
  }
}
