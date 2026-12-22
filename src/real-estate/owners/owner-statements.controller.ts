import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsDateString, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequireFeature } from "../../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../../common/decorators/response-message.decorator.js";
import { assertKnownParams, parseListQuery } from "./list-query.js";
import { OwnerStatementsService, STATEMENT_SORT_FIELDS } from "./owner-statements.service.js";

class GenerateStatementBody {
  @IsString()
  ownerId!: string;

  @IsDateString()
  periodStart!: string;

  @IsDateString()
  periodEnd!: string;

  @IsOptional()
  @IsString()
  currency?: string;
}

class PayStatementBody {
  @IsOptional()
  @IsDateString()
  paidAt?: string;
}

const LIST_PARAMS = ["page", "limit", "q", "sort", "ownerId", "status", "from", "to"] as const;
const PAYOUT_PARAMS = ["page", "limit", "sort", "ownerId", "from", "to"] as const;

@ApiTags("Real Estate — Owner statements & payouts")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("real_estate")
@Controller("real-estate")
@RequireFeature("real_estate.owners")
export class OwnerStatementsController {
  constructor(private readonly statements: OwnerStatementsService) {}

  @Get("owner-statements")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List owner statements" })
  async list(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, LIST_PARAMS);
    const parsed = parseListQuery(query, STATEMENT_SORT_FIELDS, "periodStart");
    return this.statements.list(user.companyId, parsed, {
      ownerId: query.ownerId,
      status: query.status,
      from: query.from,
      to: query.to,
    });
  }

  @Get("owner-statements/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "One statement with its lines and a balance check" })
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.statements.findOne(user.companyId, id);
  }

  @Post("owner-statements")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Owner statement generated")
  @ApiOperation({ summary: "Generate a statement for one owner and one period from its movements" })
  async generate(@Body() body: GenerateStatementBody, @CurrentUser() user: any) {
    return this.statements.generate(user.companyId, user.userId ?? user.id, body);
  }

  @Post("owner-statements/:id/approve")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Owner statement approved")
  @ApiOperation({ summary: "Approve a draft statement" })
  async approve(@Param("id") id: string, @CurrentUser() user: any) {
    return this.statements.approve(user.companyId, user.userId ?? user.id, id);
  }

  @Post("owner-statements/:id/pay")
  @RequirePermission("real_estate.approve")
  @ResponseMessage("Owner statement paid")
  @ApiOperation({ summary: "Record the payout of an approved statement" })
  async pay(@Param("id") id: string, @Body() body: PayStatementBody, @CurrentUser() user: any) {
    return this.statements.pay(user.companyId, user.userId ?? user.id, id, body.paidAt);
  }

  @Get("owner-payouts")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "The payout register: paid statements with server-side totals" })
  async payouts(@Query() query: Record<string, string>, @CurrentUser() user: any) {
    assertKnownParams(query, PAYOUT_PARAMS);
    const parsed = parseListQuery(query, ["paidAt"] as const, "paidAt");
    return this.statements.payouts(user.companyId, parsed, {
      ownerId: query.ownerId,
      from: query.from,
      to: query.to,
    });
  }
}
