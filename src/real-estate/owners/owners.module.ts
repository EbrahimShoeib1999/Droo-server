import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { ManagementAgreementsController } from "./management-agreements.controller.js";
import { ManagementAgreementsService } from "./management-agreements.service.js";
import { OwnerStatementsController } from "./owner-statements.controller.js";
import { OwnerStatementsService } from "./owner-statements.service.js";
import { OwnersController } from "./owners.controller.js";
import { OwnersService } from "./owners.service.js";
import { OwnershipsController } from "./ownerships.controller.js";
import { OwnershipsService } from "./ownerships.service.js";

/**
 * Slice S2 — owners: the owner register, the ownership shares that decide who is paid, the
 * management agreements that decide the fee, and the statements and payouts built from both.
 */
@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [
    OwnersController,
    OwnershipsController,
    ManagementAgreementsController,
    OwnerStatementsController,
  ],
  providers: [
    PrismaService,
    OwnersService,
    OwnershipsService,
    ManagementAgreementsService,
    OwnerStatementsService,
  ],
  exports: [OwnersService, OwnershipsService, OwnerStatementsService],
})
export class OwnersModule {}
