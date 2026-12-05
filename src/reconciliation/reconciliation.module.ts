import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { ReconciliationService } from "./reconciliation.service.js";

@Module({
  providers: [PrismaService, ReconciliationService],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
