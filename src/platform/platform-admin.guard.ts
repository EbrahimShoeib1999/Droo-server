import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
  Inject,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

/**
 * PlatformAdminGuard — WP-SaaS-08A hardened platform-admin authorization boundary.
 *
 * Verifies the authenticated user is a Platform Owner / Super Admin directly
 * against the database (not trusting the JWT claim alone), and that the account
 * is not deactivated. Platform administration is strictly separate from normal
 * Tenant Admin access: a normal company administrator with broad tenant
 * permissions does NOT automatically gain Platform Owner capabilities.
 *
 * Fail-closed: any uncertainty (missing user, missing DB record, deleted account,
 * isPlatformAdmin !== true) results in denial.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user;

    if (!user || !user.id) {
      throw new UnauthorizedException("Authentication required");
    }

    // Verify platform administrator flag directly against the database —
    // never trust the JWT claim alone. This prevents privilege escalation via
    // forged or stale tokens.
    const dbUser = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, isPlatformAdmin: true, deletedAt: true },
    });

    if (!dbUser) {
      throw new ForbiddenException("User account not found");
    }

    if (dbUser.deletedAt) {
      throw new ForbiddenException("Account is deactivated");
    }

    if (dbUser.isPlatformAdmin !== true) {
      throw new ForbiddenException(
        "Platform Owner or Administrator privileges required",
      );
    }

    // Re-affirm platform-admin identity on the request context for downstream
    // handlers and audit enrichment.
    req.isPlatformAdmin = true;
    return true;
  }
}
