# Droo Swagger Production Testing

## Public Swagger

- Swagger UI: `https://droo-server-production.up.railway.app/api/v1/docs`
- OpenAPI JSON: `https://droo-server-production.up.railway.app/api/v1/docs-json`
- Health: `GET https://droo-server-production.up.railway.app/api/v1/health`

## Verified live state

| Check | Result |
|---|---|
| Swagger UI loads over HTTPS | PASS |
| OpenAPI JSON loads over HTTPS | PASS |
| Health endpoint responds | PASS |
| Bearer security scheme source definition | PASS |
| Public login endpoint exists | PASS |
| Production server URL metadata from latest source | NOT DEPLOYED |
| Swagger Try it out against redeployed source | BLOCKED |

## Login payload

`POST /api/v1/auth/login`

```json
{
  "email": "<approved-test-account>",
  "password": "<approved-test-password>"
}
```

Do not enter or store real production passwords in Swagger examples or repository files.

## Swagger authorization

1. Open the Swagger UI.
2. Execute `POST /api/v1/auth/login` with an approved non-production account.
3. Copy only the `accessToken` value from `data.accessToken`.
4. Click **Authorize**.
5. Enter `Bearer <accessToken>` as the HTTP bearer value.
6. Call `GET /api/v1/auth/me`.
7. Confirm the returned user identity and company context.

No live authenticated test was performed because no approved production test account was provided.

## Unauthorized test

Call `GET /api/v1/auth/me` without authorization. The live Railway service currently returns HTTP 401, as expected.

## Refresh and logout

- Refresh: `POST /api/v1/auth/refresh` with `{"refreshToken":"<refresh-token>"}`.
- Logout: `POST /api/v1/auth/logout` with `{"refreshToken":"<refresh-token>"}`.

These were not executed live because they require an approved account/session.

## Production server configuration

- Swagger server URL is derived from `PUBLIC_API_BASE_URL` with Railway fallback `https://droo-server-production.up.railway.app` (no `/api/v1` prefix, to avoid double prefix in Swagger UI).
- Local server URL: `http://localhost:${PORT}` (no `/api/v1` prefix).
- Live redeployment is required to verify the latest source metadata.

