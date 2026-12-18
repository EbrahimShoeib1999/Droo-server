import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service.js";

/**
 * One database client for the whole process.
 *
 * Every feature module used to list `PrismaService` in its own providers, which
 * builds a new client per module — a request touching several modules opened
 * several connection pools, and a handful of concurrent users exhausted
 * Postgres with "too many clients already". A global module exports the one
 * client, so `providers: [PrismaService]` anywhere else is a bug.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
