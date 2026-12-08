# D-Arrow Backend API Overview

- **Service**: `Droo-server` (NestJS + Prisma + PostgreSQL)
- **Base URL (Railway)**: `https://droo-server-production.up.railway.app`
- **API Prefix**: `/api/v1`
- **WebSocket Endpoint**: `wss://droo-server-production.up.railway.app/api/v1/ws?token=<accessToken>`
- **Health Check**: `GET /api/v1/health` (returns `{ data: { status: "ok", uptimeSeconds, timestamp }, message: "ok" }`)
- **Swagger / OpenAPI**: `/api/v1/docs` (UI) and `/api/v1/docs-json` (JSON), controlled by `SWAGGER_ENABLED` (`true` by default; set `false` if disabled in production).

## Response Envelope
All successful responses are wrapped by `ResponseEnvelopeInterceptor`:
```json
{
  "data": { ... },
  "message": "ok"
}
```

## Validation & Security
- Global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).
- `companyId`, `userId`, and `role` are ALWAYS derived from the verified JWT + server-side `CompanyMembership` — never trusted from client bodies.
- CORS is configured via `CORS_ALLOWED_ORIGINS` (comma-separated) and `CORS_CREDENTIALS`.
