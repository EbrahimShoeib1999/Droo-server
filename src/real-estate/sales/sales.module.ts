import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { SalesLeadsService } from "./leads.service.js";
import { SalesViewingsService } from "./viewings.service.js";
import { SalesOffersService } from "./offers.service.js";
import { SalesReservationsService } from "./reservations.service.js";
import { SaleContractsService } from "./sale-contracts.service.js";
import { SalePaymentsService } from "./sale-payments.service.js";
import { SalesCommissionsService } from "./commissions.service.js";
import { ReservationExpiryJob } from "./reservation-expiry.job.js";
import { SalesLeadsController } from "./leads.controller.js";
import { SalesReservationsController } from "./reservations.controller.js";
import { SaleContractsController } from "./sale-contracts.controller.js";
import { SalesCommissionsController } from "./commissions.controller.js";

/**
 * Real-estate sales: leads → viewings → offers → reservation → sale contract
 * → installment plan → collections → commission.
 *
 * Registered by the module-platform owner in `app.module.ts`; every route is
 * under `/api/v1/real-estate/*` and gated by the `real_estate` entitlement plus
 * the `real_estate.*` permission atoms.
 */
@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [
    SalesLeadsController,
    SalesReservationsController,
    SaleContractsController,
    SalesCommissionsController,
  ],
  providers: [
    PrismaService,
    SalesLeadsService,
    SalesViewingsService,
    SalesOffersService,
    SalesReservationsService,
    SaleContractsService,
    SalePaymentsService,
    SalesCommissionsService,
    ReservationExpiryJob,
  ],
  exports: [SalesReservationsService, SaleContractsService, SalePaymentsService],
})
export class SalesModule {}
