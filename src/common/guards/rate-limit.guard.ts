import {
  SetMetadata,
  applyDecorators,
  UseGuards,
  Injectable,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Logger,
  Optional,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

export const RATE_LIMIT_KEY = "rate-limit";

export interface RateLimitConfig {
  /** Maximum number of requests allowed in the window for the primary key. */
  max: number;
  /** Window duration in seconds. */
  windowSeconds: number;
  /**
   * Primary key. Defaults to the request IP. A route that identifies a person
   * (login) keys on IP + account instead, so one office behind a single NAT
   * address does not share one bucket.
   */
  keyGenerator?: (req: any) => string;
  /**
   * Optional second, wider bucket keyed by IP alone. It stops one address from
   * spraying many accounts without punishing a shared office address.
   */
  ipMax?: number;
}

function isRateLimitDisabled(): boolean {
  if (process.env.DISABLE_RATE_LIMIT === "true") return true;
  if (process.env.NODE_ENV === "test") return true;
  return false;
}

/**
 * Decorator to apply rate limiting to a controller method.
 *
 * Example:
 *   @RateLimit({ max: 5, windowSeconds: 60 })
 *   @Post("login")
 *   async login(...) { ... }
 */
export const RateLimit = (config: RateLimitConfig) =>
  applyDecorators(
    SetMetadata(RATE_LIMIT_KEY, config),
    UseGuards(RateLimitGuard),
  );

/**
 * In-memory rate limiter store.
 * Not suitable for multi-instance production deployments (use Redis there),
 * but sufficient for single-instance development and test environments.
 */
class RateLimitStore {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly logger = new Logger(RateLimitStore.name);
  private lastCleanupAt = 0;
  private static readonly CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

  increment(key: string, max: number, windowSeconds: number): { allowed: boolean; remaining: number; resetAt: number } {
    const now = Date.now();
    if (now - this.lastCleanupAt >= RateLimitStore.CLEANUP_INTERVAL_MS) {
      this.cleanup(now);
      this.lastCleanupAt = now;
    }
    const bucket = this.buckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      // New window
      this.buckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      return { allowed: true, remaining: max - 1, resetAt: now + windowSeconds * 1000 };
    }

    bucket.count++;
    const remaining = Math.max(0, max - bucket.count);
    return { allowed: bucket.count <= max, remaining, resetAt: bucket.resetAt };
  }

  private cleanup(now: number) {
    for (const [key, bucket] of this.buckets.entries()) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
  }
}

const store = new RateLimitStore();

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(@Optional() reflector?: Reflector) {
    this.reflector = reflector || new Reflector();
  }

  canActivate(context: ExecutionContext): boolean {
    if (isRateLimitDisabled()) {
      return true;
    }

    const config = this.reflector.get<RateLimitConfig>(RATE_LIMIT_KEY, context.getHandler());
    if (!config) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const route = request.route?.path || request.routePath || request.path || request.originalUrl || "";
    const ip = request.ip || request.headers?.["x-forwarded-for"] || "127.0.0.1";
    const primaryKey = (config.keyGenerator ? config.keyGenerator(request) : ip) + ":" + route;
    const result = store.increment(primaryKey, config.max, config.windowSeconds);

    // A wider per-address bucket, when the route asks for one.
    const ipResult = config.ipMax
      ? store.increment("ip:" + ip + ":" + route, config.ipMax, config.windowSeconds)
      : undefined;

    const response = context.switchToHttp().getResponse();
    if (response?.setHeader) {
      response.setHeader("X-RateLimit-Limit", config.max);
      response.setHeader("X-RateLimit-Remaining", result.remaining);
      response.setHeader("X-RateLimit-Reset", Math.ceil(result.resetAt / 1000));
    }

    const blocked = !result.allowed ? result : ipResult && !ipResult.allowed ? ipResult : undefined;
    if (blocked) {
      // 429, not 403: "slow down for a moment" must be distinguishable from
      // "you are not allowed", and the client needs to know when to retry.
      const retryAfter = Math.max(1, Math.ceil((blocked.resetAt - Date.now()) / 1000));
      if (response?.setHeader) {
        response.setHeader("Retry-After", retryAfter);
        response.setHeader("X-RateLimit-Reset", Math.ceil(blocked.resetAt / 1000));
        response.setHeader("X-RateLimit-Remaining", 0);
      }
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: "Too Many Requests",
          message: `Too many requests. Try again in ${retryAfter} seconds.`,
          retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
