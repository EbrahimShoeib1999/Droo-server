import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { FinanceModule } from "../finance/finance.module.js";
import { RetailCatalogController } from "./retail-catalog.controller.js";
import { RetailCatalogService } from "./retail-catalog.service.js";
import { RetailStockController } from "./retail-stock.controller.js";
import { RetailStockService } from "./retail-stock.service.js";
import { RetailPosController } from "./retail-pos.controller.js";
import { RetailPosService } from "./retail-pos.service.js";
import { RetailAccountingService } from "./retail-accounting.service.js";

/**
 * Retail: a tenant's own stock and till.
 *
 * It owns its tables (Retail*) and borrows only what every module borrows —
 * the ledger engine, the chart mapping and the document numbering from Finance,
 * the audit trail, and the module gate from Entitlements. Nothing here is
 * shared with another product; the module stands on its own tables.
 */
@Module({
  imports: [AuditModule, EntitlementsModule, FinanceModule],
  controllers: [RetailCatalogController, RetailStockController, RetailPosController],
  providers: [RetailCatalogService, RetailStockService, RetailPosService, RetailAccountingService],
  exports: [RetailCatalogService, RetailStockService, RetailPosService],
})
export class RetailModule {}
