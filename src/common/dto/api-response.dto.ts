import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

/**
 * Swagger-only documentation models for the envelopes produced by the real
 * runtime interceptors/filters (see ResponseEnvelopeInterceptor and
 * HttpExceptionFilter). They are not request DTOs and do not alter behavior.
 */
export class ApiSuccessEnvelopeDto {
  @ApiProperty({ description: "Handler payload (the interceptor always emits this key).", example: {} })
  data!: unknown;

  @ApiProperty({ description: "Human-readable status message.", example: "OK" })
  message!: string;
}

export class PaginationMetaDto {
  @ApiProperty({ description: "Page items.", example: [] })
  items!: unknown[];

  @ApiProperty({ description: "Total matching records.", example: 0 })
  total!: number;

  @ApiProperty({ description: "Current 1-based page.", example: 1 })
  page!: number;

  @ApiProperty({ description: "Page size (max 100).", example: 20 })
  limit!: number;
}

export class PaginatedApiSuccessEnvelopeDto {
  @ApiProperty({ type: PaginationMetaDto })
  data!: PaginationMetaDto;

  @ApiProperty({ example: "OK" })
  message!: string;
}

export class ApiErrorResponseDto {
  @ApiProperty({ description: "HTTP status code.", example: 403 })
  statusCode!: number;

  @ApiProperty({ description: "Client-safe error message.", example: "Forbidden resource" })
  message!: string;

  @ApiPropertyOptional({
    description: "Validation errors keyed by field name (when present).",
    example: { email: ["email must be an email"] },
    additionalProperties: { type: "array", items: { type: "string" } },
  })
  errors?: Record<string, string[]>;
}
