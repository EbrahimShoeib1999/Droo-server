# API Authentication Contract

## Endpoints (`/api/v1/auth`)
- `POST /api/v1/auth/register` — Register user (and optional company + trial subscription). Rate-limited: 5 req / 300s.
- `POST /api/v1/auth/login` — Authenticate with `{ email, password }`, returns `{ accessToken, refreshToken, user }`. Rate-limited: 10 req / 300s.
- `POST /api/v1/auth/refresh` — Rotate `{ refreshToken }` atomically (single-use; old token is deleted in a DB transaction). Rate-limited: 30 req / 60s.
- `POST /api/v1/auth/logout` — Revoke `{ refreshToken }`.
- `GET /api/v1/auth/invitation/:token` — Inspect pending invitation metadata.
- `POST /api/v1/auth/invitation/accept` — Accept invitation (`{ token, email, password, name, nameAr? }`), enforcing one-account-one-company.
- `GET /api/v1/auth/me` — Return authenticated user context (`userId`, `email`, `role`, `companyId`).
- `PATCH /api/v1/auth/profile` — Update own profile (`name`, `nameAr`, `avatar`, `locale`).
- `GET /api/v1/auth/my-entitlements` — Effective plan, subscription status, module flags, and quotas for the authenticated company.
- `POST /api/v1/auth/forgot-password` — Request a SHA-256 hashed 30-min reset token (`{ email }`). Always returns 200 generic message.
- `POST /api/v1/auth/reset-password` — Reset password (`{ token, newPassword }`) and revoke all active refresh tokens.
- `POST /api/v1/auth/change-password` — Authenticated password change (`{ currentPassword, newPassword }`) and refresh token revocation.

## Bearer Header
```http
Authorization: Bearer <accessToken>
```
