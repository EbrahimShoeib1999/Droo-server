import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { PrismaService } from "../common/prisma.service.js";
import { loadEnv } from "../config/env.js";
import { AuthService } from "./auth.service.js";
import { AuthController } from "./auth.controller.js";
import { JwtStrategy } from "./strategies/jwt.strategy.js";
import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";

const env = loadEnv();

import { EntitlementsModule } from "../entitlements/entitlements.module.js";

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: "jwt" }),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: env.JWT_SECRET,
        signOptions: { expiresIn: `${env.JWT_ACCESS_TTL_SECONDS}s` },
      }),
    }),
    EntitlementsModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, PrismaService, JwtStrategy, RateLimitGuard],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
