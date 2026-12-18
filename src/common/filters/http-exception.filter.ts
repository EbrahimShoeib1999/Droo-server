import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import * as PrismaClient from "@prisma/client";
import { resolveRequestId } from "../request-id.js";

/**
 * Turns a Prisma client-side rejection into a 400 the caller can act on.
 *
 * An enum value the database does not know (`"annual"` for `"ANNUAL"`) reached
 * Prisma unvalidated and surfaced as a bare 500. DTOs validate enums up front, so
 * this is the net for the ones that are not covered yet: it answers 400 and says
 * which argument was wrong and what was expected.
 */
/** The allowed values of a generated Prisma enum, looked up by its type name. */
function enumValues(name: string): string[] | null {
  const candidate = (PrismaClient as Record<string, unknown>)[name];
  if (candidate && typeof candidate === "object") {
    const values = Object.values(candidate as Record<string, unknown>).filter(
      (v): v is string => typeof v === "string",
    );
    if (values.length > 0) return values;
  }
  return null;
}

function mapPrismaClientError(exception: unknown): HttpException | null {
  if (exception instanceof Prisma.PrismaClientValidationError) {
    const text = exception.message;
    const argument = /Argument `([^`]+)`/.exec(text)?.[1];
    const expected = /Expected (\w+)/.exec(text)?.[1];
    const allowed = expected ? enumValues(expected) : null;
    const detail = argument
      ? `Invalid value for \`${argument}\`${allowed ? `: expected one of ${allowed.join(", ")}` : expected ? `: expected ${expected}` : ""}`
      : "Invalid value in the request body";
    return new HttpException(detail, HttpStatus.BAD_REQUEST);
  }
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === "P2009" || exception.code === "P2023" || exception.code === "P2005") {
      return new HttpException("Invalid value in the request body", HttpStatus.BAD_REQUEST);
    }
    if (exception.code === "P2002") {
      // A unique constraint is a conflict the caller can act on, not a server
      // fault: name the fields so the form can point at them.
      const target = exception.meta?.target;
      const fields = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
      return new HttpException(
        {
          message: "This value already exists",
          code: "DUPLICATE",
          errors: fields.length ? { [fields.join(",")]: ["already exists"] } : { _form: ["already exists"] },
        },
        HttpStatus.CONFLICT,
      );
    }
  }
  return null;
}

/**
 * Maps every error to the frontend's `ApiError` contract exactly:
 *   { message: string; statusCode: number; errors?: Record<string, string[]> }
 *
 * (Frontend source of truth: `src/types/api.types.ts`. Design doc 01 sketched a
 * `{ success, error: { code, message, details } }` shape from an inaccurate description
 * of that file — the implemented contract follows the real types; see the Phase 2 report,
 * erratum 2.)
 *
 * Non-HttpException errors become a bare 500: internal details are logged server-side
 * and never leaked to the client.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("HttpExceptionFilter");

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestId = resolveRequestId(request, response);

    const httpException =
      exception instanceof HttpException
        ? exception
        : mapPrismaClientError(exception) ??
          new HttpException("Internal server error", HttpStatus.INTERNAL_SERVER_ERROR);

    const status = httpException.getStatus();

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `Unhandled exception on ${request.method} ${request.originalUrl} id=${requestId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const body = httpException.getResponse();

    let message: string;
    let errors: Record<string, string[]> | undefined;
    let code: string | undefined;
    let extra: Record<string, unknown> = {};

    if (typeof body === "string") {
      message = body;
    } else if (body && typeof body === "object") {
      const record = body as { message?: unknown; error?: unknown; errors?: unknown };
      if (Array.isArray(record.message)) {
        // ValidationPipe failures arrive as an array of messages — joined for the client.
        const messages = record.message.map((item) => String(item));
        message = messages.join("; ");
      } else if (typeof record.message === "string") {
        message = record.message;
      } else if (typeof record.error === "string") {
        message = record.error;
      } else {
        message = httpException.message || "Internal server error";
      }
      const recordCode = (body as { code?: unknown }).code;
      if (typeof recordCode === "string") code = recordCode;
      const recordModuleKey = (body as { moduleKey?: unknown }).moduleKey;
      if (typeof recordModuleKey === "string") extra = { ...extra, moduleKey: recordModuleKey };
      const recordReason = (body as { reason?: unknown }).reason;
      if (typeof recordReason === "string") extra = { ...extra, reason: recordReason };
      if (
        record.errors &&
        typeof record.errors === "object" &&
        !Array.isArray(record.errors) &&
        Object.values(record.errors).every((value) => Array.isArray(value))
      ) {
        errors = record.errors as Record<string, string[]>;
      }
    } else {
      message = httpException.message || "Internal server error";
    }

    response.status(status).json({
      message,
      statusCode: status,
      ...(code ? { code } : {}),
      ...extra,
      ...(errors ? { errors } : {}),
    });
  }
}
