# API Error Conventions

Errors are formatted by `HttpExceptionFilter`:
```json
{
  "statusCode": 400,
  "message": "Validation failed or domain error message",
  "errors": ["optional validation details"]
}
```

## Standard Codes
- `400 Bad Request` — DTO validation failure, invalid state transition, or malformed input.
- `401 Unauthorized` — Invalid credentials, expired/invalid JWT, or consumed refresh token.
- `403 Forbidden` — Missing permission atom, inactive membership, read-only channel restriction, or cross-tenant access attempt.
- `404 Not Found` — Record does not exist within the caller's `companyId` (cross-tenant IDs return 404/403 without leaking existence).
- `409 Conflict` — Duplicate email/code or overlapping active lease on the same unit.
- `429 Too Many Requests` — Rate limit exceeded on auth endpoints.
