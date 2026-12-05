import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log("Database connected");
    } catch (error) {
      // Database unavailable at boot — do not crash the serverless function.
      // Endpoints that need the database will fail gracefully per-request.
      this.logger.warn(`Database connection failed at boot: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
