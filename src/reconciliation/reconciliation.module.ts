import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { ReconciliationService } from "./reconciliation.service";

@Module({
  providers: [PrismaService, ReconciliationService],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
