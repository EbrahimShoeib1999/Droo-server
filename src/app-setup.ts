import { BadRequestException, INestApplication, ValidationPipe } from "@nestjs/common";
import type { ValidationError } from "class-validator";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter.js";
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor.js";
import { ResponseEnvelopeInterceptor } from "./common/interceptors/response-envelope.interceptor.js";
import { loadEnv } from "./config/env.js";
import type { CorsOptionsDelegate } from "@nestjs/common/interfaces/external/cors-options.interface.js";

/**
 * Flattens class-validator's error tree into `{ "units[0].code": ["..."] }` so a
 * form can put each message under its own field. Paths follow the request body:
 * nested objects use dots, arrays use `[i]`.
 */
export function toFieldErrors(errors: ValidationError[], parent = ""): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const error of errors) {
    const path = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      out[path] = Object.values(error.constraints);
    }
    if (error.children?.length) {
      Object.assign(out, toFieldErrors(error.children, path));
    }
  }
  return out;
}

/**
 * Runtime conventions applied identically in production (main.ts) and tests (e2e specs) —
 * one place defines the API surface so test behavior cannot drift from production behavior.
 *
 * Pipeline order (doc 01 §4): validation → [auth → tenant → permissions → entitlement arrive
 * in later phases] → response envelope. Interceptor order: logging is registered first
 * (outermost) so it observes the final status and request id; the envelope wraps the payload.
 */
export function configureApp(app: INestApplication): void {
  const env = loadEnv();

  // CORS — environment-driven, never wildcard with credentials
  const allowedOrigins = env.CORS_ALLOWED_ORIGINS
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  // Published frontend origins are allowed in every environment so a missing or
  // unset CORS_ALLOWED_ORIGINS can't silently disable the browser integration.
  const verifiedVercelOrigins = [
    "https://d-arrow-business-ekzy.vercel.app",
    "https://droo-seven.vercel.app",
    "https://new-droo-nu.vercel.app",
    "https://new-droo.vercel.app",
  ];
  for (const verifiedVercelOrigin of verifiedVercelOrigins) {
    if (!allowedOrigins.includes(verifiedVercelOrigin)) {
      allowedOrigins.push(verifiedVercelOrigin);
    }
  }

  // Auth refresh uses an httpOnly cookie, so allow credentials only for this
  // explicit origin list. Never reflect arbitrary origins with credentials.
  const corsOptions: CorsOptionsDelegate<{ headers: { origin?: string } }> = (request, callback) => {
    const requestOrigin = request.headers.origin;
    const isAllowed = typeof requestOrigin === "string" && allowedOrigins.includes(requestOrigin);
    callback(null, {
      // Keep CORS middleware handling preflight requests for the configured
      // allowlist, but never attach credentials to an untrusted origin.
      origin: allowedOrigins.length > 0 ? allowedOrigins : false,
      credentials: isAllowed,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      exposedHeaders: ["X-Authz-Version"],
      maxAge: 86400,
    });
  };
  app.enableCors(corsOptions);
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      // Field-level messages: a bare string[] tells the form nothing about which
      // input is wrong, so every validation failure carries its field paths.
      exceptionFactory: (errors: ValidationError[]) =>
        new BadRequestException({
          message: "Validation failed",
          errors: toFieldErrors(errors),
        }),
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor(), new ResponseEnvelopeInterceptor());
  app.enableShutdownHooks();
}
