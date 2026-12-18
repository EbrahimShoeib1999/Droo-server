import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { ReconciliationService } from "./reconciliation.service.js";

@Module({
  providers: [ReconciliationService],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
