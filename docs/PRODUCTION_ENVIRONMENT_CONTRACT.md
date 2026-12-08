# Droo Production Environment Contract

Secret values are intentionally omitted.

## Backend Railway variables

| Name | Required | Purpose | Deployment status |
|---|---|---|---|
| `NODE_ENV` | Required | Runtime mode; must be `production` | Presence NOT VERIFIED without infrastructure access |
| `PORT` | Required | Railway HTTP port | Presence NOT VERIFIED; source uses Railway value and binds `0.0.0.0` |
| `DATABASE_URL` | Required | PostgreSQL application connection | Presence NOT VERIFIED; never expose value |
| `JWT_SECRET` | Required | Access-token signing | Presence NOT VERIFIED; must be a strong secret |
| `JWT_REFRESH_SECRET` | Required | Refresh-token signing | Presence NOT VERIFIED; must be a strong secret |
| `JWT_ACCESS_TTL_SECONDS` | Optional | Access-token TTL | Default 900 seconds |
| `JWT_REFRESH_TTL_SECONDS` | Optional | Refresh-token TTL | Default 604800 seconds |
| `CORS_ALLOWED_ORIGINS` | Required | Exact browser origins | Source has verified Vercel origin fallback |
| `PUBLIC_API_BASE_URL` | Recommended | Swagger production server | Set to Railway `/api/v1` |
| `SWAGGER_ENABLED` | Optional | Enables Swagger UI/JSON | Live service currently exposes Swagger |
| `STORAGE_PROVIDER` | Optional | `local` or `s3` | Current live configuration not verified |
| `STORAGE_BUCKET` | S3 only | Object bucket | Not verified |
| `STORAGE_REGION` | S3 only | Object region | Default `auto` |
| `STORAGE_ENDPOINT` | S3 only | S3-compatible endpoint | Not verified |
| `STORAGE_ACCESS_KEY` | S3 only | Object-storage credential | Secret |
| `STORAGE_SECRET_KEY` | S3 only | Object-storage credential | Secret |

## Frontend Vercel variables

| Name | Required | Purpose | Expected value |
|---|---|---|---|
| `VITE_API_BASE_URL` | Required | REST API origin/prefix | `https://droo-server-production.up.railway.app/api/v1` |
| `VITE_ENABLE_MOCKS` | Optional | Mock data switch | Must be `false` in production |
| `VITE_APP_URL` | Optional | Public frontend origin | `https://d-arrow-business-ekzy.vercel.app` |

No private key or API secret should use a `VITE_*` prefix.

## CORS contract

The production origin allowed by source is exactly:

- `https://d-arrow-business-ekzy.vercel.app`

Local development may allow `http://localhost:5173` or the actual Vite origin only. No wildcard origin is used.
