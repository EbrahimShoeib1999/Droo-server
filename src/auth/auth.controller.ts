import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
  Request,
  UnauthorizedException,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
} from "@nestjs/common";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiBody,
  ApiResponse,
} from "@nestjs/swagger";
import { IsEmail, IsString, MinLength, IsOptional } from "class-validator";
import { PrismaService } from "../common/prisma.service.js";
import {
  clearRefreshCookie,
  readRefreshCookie,
  refreshTokenInBody,
  setRefreshCookie,
} from "./refresh-cookie.js";
import { loadEnv } from "../config/env.js";
import { AuthService } from "./auth.service.js";
import { JwtAuthGuard } from "./guards/jwt-auth.guard.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";
import { RateLimit } from "../common/guards/rate-limit.guard.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  commercialRegister?: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  password!: string;
}

export class RefreshDto {
  /**
   * Optional on purpose: the token arrives in the httpOnly cookie. The body field
   * stays only for a client that cannot hold a cookie, and is read second.
   */
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class LogoutDto {
  /** Optional: the cookie is the source of truth, the body only a fallback. */
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class AcceptInvitationDto {
  @IsString()
  token!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  nameAr?: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsOptional()
  @IsString()
  avatar?: string;

  @IsOptional()
  @IsString()
  locale?: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  token!: string;

  @IsString()
  @MinLength(6)
  newPassword!: string;
}

export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  @MinLength(6)
  newPassword!: string;
}

export class RejectInvitationDto {
  @IsString()
  token!: string;

  @IsEmail()
  email!: string;
}

export class LogoutCurrentSessionDto {
  /** Optional: read from the cookie first, like logout. */
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class RevokeAllSessionsDto {
  @IsOptional()
  @IsString()
  currentSessionId?: string;

  @IsOptional()
  @IsString()
  currentRefreshToken?: string;
}
@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    private readonly entitlements: EntitlementService,
    private readonly prisma: PrismaService,
  ) {}


  /**
   * One place that turns a token pair into a response: the refresh token goes
   * into an httpOnly cookie, and the body carries it only when a deployment has
   * explicitly opted into the old shape for a client that cannot hold a cookie.
   */
  private withRefreshCookie(res: ExpressResponse, req: ExpressRequest, result: any) {
    const ttlMs = loadEnv().JWT_REFRESH_TTL_SECONDS * 1000;
    if (result?.refreshToken) {
      setRefreshCookie(res, result.refreshToken, ttlMs, req);
    }
    if (refreshTokenInBody()) return result;
    const { refreshToken, ...rest } = result ?? {};
    return rest;
  }

  @Get("my-entitlements")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async myEntitlements(@Request() req: any) {
    const companyId = req.user?.companyId;
    if (!companyId) return { plan: null, subscriptionStatus: null, modules: {}, quotas: {} };
    return this.entitlements.getMyEntitlements(companyId);
  }

  @Post("register")
  @RateLimit({ max: 5, windowSeconds: 300 }) // 5 registrations per 5 minutes
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post("login")
  @ApiOperation({ summary: "Login and obtain a JWT access token (use for Swagger Authorize)" })
  @ApiBody({
    type: LoginDto,
    examples: {
      standard: {
        summary: "Test account login",
        value: {
          email: "company-admin@testco.example.com",
          password: "TestPass123!",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Login successful. Returns accessToken and sets refresh token in httpOnly cookie.",
    schema: {
      example: {
        accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
        user: {
          id: "usr_12345678",
          email: "company-admin@testco.example.com",
          name: "مدير الشركة التجريبي",
          companyId: "comp_12345678",
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: "Invalid email or password",
  })
  @ApiResponse({
    status: 429,
    description: "Rate limit exceeded",
  })
  // Per address + account: a shared office address no longer spends one bucket
  // for everybody, and one account still cannot be brute-forced. The wider
  // per-address bucket catches spraying across many accounts.
  @RateLimit({
    max: 20,
    windowSeconds: 300,
    ipMax: 200,
    keyGenerator: (req: any) =>
      `${req.ip ?? "ip"}:${String(req.body?.email ?? "").trim().toLowerCase()}`,
  })
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: ExpressResponse, @Req() req: ExpressRequest) {
    const result = await this.authService.login(dto);
    return this.withRefreshCookie(res, req, result);
  }

  @Post("refresh")
  // refreshing a session is not a login attempt: its own bucket, its own key
  @RateLimit({
    max: 60,
    windowSeconds: 60,
    keyGenerator: (req: any) =>
      `${req.ip ?? "ip"}:${String(req.body?.refreshToken ?? "").slice(0, 24)}`,
  })
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshDto,
    @Res({ passthrough: true }) res: ExpressResponse,
    @Req() req: ExpressRequest,
  ) {
    const token = readRefreshCookie(req) ?? dto?.refreshToken;
    if (!token) {
      throw new UnauthorizedException("No refresh token");
    }
    const result = await this.authService.refresh(token);
    return this.withRefreshCookie(res, req, result);
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body() dto: LogoutDto,
    @Res({ passthrough: true }) res: ExpressResponse,
    @Req() req: ExpressRequest,
  ) {
    const token = readRefreshCookie(req) ?? dto?.refreshToken;
    if (token) await this.authService.logout(token);
    clearRefreshCookie(res, req);
    return { message: "Logged out" };
  }

  @Get("invitation/:token")
  @HttpCode(HttpStatus.OK)
  async getInvitation(@Param("token") token: string) {
    return this.authService.getInvitation(token);
  }

  @Post("invitation/accept")
  @RateLimit({ max: 5, windowSeconds: 300 }) // 5 invitation acceptances per 5 minutes
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(@Body() dto: AcceptInvitationDto) {
    return this.authService.acceptInvitation(dto);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async getMe(@Request() req: any) {
    const user = req.user ?? {};
    const id = user.userId || user.id;
    const row = id
      ? await this.prisma.user.findUnique({
          where: { id },
          select: { avatar: true, name: true, nameAr: true, email: true },
        })
      : null;
    return {
      id,
      userId: id,
      ...user,
      name: row?.name ?? user.name,
      nameAr: row?.nameAr ?? user.nameAr,
      email: row?.email ?? user.email,
      avatar: row?.avatar ?? "",
      avatarUrl: row?.avatar ?? "",
      role: user.role,
      isPlatformAdmin: user.isPlatformAdmin === true,
    };
  }

  @Patch("profile")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async updateProfile(@Request() req: any, @Body() dto: UpdateProfileDto) {
    return this.authService.updateProfile(req.user.userId || req.user.id, dto);
  }

  @Post("forgot-password")
  @ApiOperation({ summary: "Request a password reset token" })
  @RateLimit({ max: 5, windowSeconds: 300 })
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post("reset-password")
  @ApiOperation({ summary: "Reset password using a valid reset token" })
  @RateLimit({ max: 5, windowSeconds: 300 })
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.newPassword);
  }

  @Post("change-password")
  @ApiOperation({ summary: "Change password for the authenticated user" })
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async changePassword(@Request() req: any, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(
      req.user.userId || req.user.id,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  @Post("invitation/reject")
  @RateLimit({ max: 5, windowSeconds: 300 })
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Invitation rejected")
  async rejectInvitation(@Body() dto: RejectInvitationDto) {
    return this.authService.rejectInvitation(dto.token, dto.email);
  }

  @Get("validate")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Access token is valid")
  async validateToken(@Request() req: any) {
    return this.authService.validateAccessToken(req.user);
  }

  // Session management: sessions are the caller's RefreshToken rows.
  // JwtAuthGuard only (no tenant PermissionsGuard) so platform admins without
  // a company membership can manage their own sessions as well. Token values
  // are never returned; sessions are addressed by their row id.

  @Get("sessions/impersonation")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Impersonation sessions listed")
  async listImpersonationSessions(@Request() req: any) {
    return this.authService.listOwnImpersonationSessions(req.user.userId || req.user.id);
  }

  @Get("sessions")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Sessions listed")
  async listSessions(@Request() req: any) {
    return this.authService.listSessions(req.user.userId || req.user.id);
  }

  @Get("sessions/:id")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Session retrieved")
  async getSession(@Request() req: any, @Param("id") id: string) {
    return this.authService.getSession(req.user.userId || req.user.id, id);
  }

  @Delete("sessions/:id")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Session revoked")
  async revokeSession(@Request() req: any, @Param("id") id: string) {
    return this.authService.revokeSession(req.user.userId || req.user.id, id);
  }

  @Post("sessions/revoke-all")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Other sessions revoked")
  async revokeAllSessions(@Request() req: any, @Body() dto?: RevokeAllSessionsDto) {
    return this.authService.revokeAllSessions(req.user.userId || req.user.id, dto ?? {});
  }

  @Post("sessions/logout-current")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Logged out of current session")
  async logoutCurrentSession(@Request() req: any, @Body() dto: LogoutCurrentSessionDto) {
    const token = readRefreshCookie(req) ?? dto?.refreshToken;
    return this.authService.logoutCurrentSession(req.user.userId || req.user.id, token ?? "");
  }
}
