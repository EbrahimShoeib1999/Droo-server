# Droo Production Deployment Status

**Timestamp:** 2026-12-08

## Deployment status

| Item | Result | Evidence |
|---|---|---|
| Railway backend URL | LIVE HTTP HEALTH | `https://droo-server-production.up.railway.app` |
| Railway health | PASS | `GET /api/v1/health` returned HTTP 200 and `{ status: "ok" }` |
| Railway Swagger UI | PASS | `GET /api/v1/docs` returned HTTP 200 |
| Railway OpenAPI JSON | PASS | `GET /api/v1/docs-json` returned HTTP 200 |
| Vercel frontend URL | LIVE HTTP | `https://d-arrow-business-ekzy.vercel.app` |
| Vercel homepage | PASS | Homepage returned HTTP 200 |
| Vercel SPA deep route | PASS | `/login` returned the Vite SPA shell |
| Vercel static asset | PASS | Main JavaScript and CSS assets returned |
| Vercel → Railway CORS | BLOCKED | Live OPTIONS preflight did not include `Access-Control-Allow-Origin`; backend CORS configuration must be deployed |
| Vercel API integration | FAIL in current deployed config | `vercel.json` still points the deployed proxy at `https://droo-server.vercel.app`, while source now points to Railway |
| Swagger production server | FAIL/NOT DEPLOYED | Live OpenAPI did not expose the verified Railway server from the latest source |
| Auth login | BLOCKED | No production test account or approval for live login |
| Protected endpoint | BLOCKED | `/api/v1/auth/me` live returns 401 as required; no approved valid token available |
| Unauthorized rejection | PASS | `/api/v1/auth/me` returned HTTP 401 without a token |
| Database data modifications | NONE | No migration, seed, reset, truncate, or production write performed |
| Deployment | NOT RUN | Railway/Vercel deployment requires explicit approval |

## Live evidence

- Railway health: HTTP 200.
- Railway Swagger UI: HTTP 200.
- Railway OpenAPI JSON: HTTP 200.
- Railway protected endpoint without token: HTTP 401.
- Railway CORS OPTIONS: HTTP 404 and no allowed-origin response.
- Vercel homepage and `/login`: HTTP 200.
- Vercel old API proxy target: `droo-server.vercel.app`.

## Source fixes prepared

- Backend binds to `0.0.0.0` using the configured Railway `PORT`.
- Backend production CORS explicitly includes `https://d-arrow-business-ekzy.vercel.app`.
- Swagger production server uses `PUBLIC_API_BASE_URL`, with Railway fallback.
- Frontend production API base defaults to `https://droo-server-production.up.railway.app/api/v1`.
- Vercel `/api/*` rewrite now targets Railway in source.
- Stale frontend Firebase environment variables were removed from `.env.example`.

## Deployment approval required

Explicit approval is required before:

1. Pushing the backend/frontend commits.
2. Deploying backend changes to Railway.
3. Deploying frontend changes to Vercel.
4. Changing Railway `CORS_ALLOWED_ORIGINS`, `PUBLIC_API_BASE_URL`, JWT secrets, or Swagger settings.
5. Changing Vercel `VITE_API_BASE_URL` or other environment variables.
6. Creating or authenticating a production test account.
7. Running production database writes or migrations.

## Remaining blockers

- Live Railway and Vercel deployments still run the pre-change commits.
- No approved production login account exists.
- Live CORS, Swagger server metadata, and frontend → Railway calls require redeployment to be evidenced.

## Final backend verification — storage fix

| Check | Result | Evidence |
|---|---|---|
| Backend typecheck | PASS | `npm run typecheck` exit 0 |
| Backend build | PASS | `npm run build` exit 0; ESM entry checks pass |
| Backend unit suite | PASS | 21 suites, 230 tests passed |
| Storage security suite | PASS | 1 suite, 7 storage authorization tests passed |
| Storage download/delete tenant control | PASS | Exact canonical tenant key + file existence checks |
| Production DB | NOT ACCESSED | No migration or database write executed |

### Storage regression names

- allows Tenant A to access its own canonical object
- denies Tenant B from accessing Tenant A's object
- denies traversal and alternate key encodings
- rejects forged company context
- fails closed when file existence is missing
- allows same-tenant delete after authorization
- denies Tenant B from deleting Tenant A's object

## Final release test matrix

| Test | Result | Evidence |
|---|---|---|
| Backend typecheck | PASS | Reconciliation worktree exit 0 |
| Backend build | PASS | Reconciliation worktree exit 0 |
| Backend tests | PASS | 21 suites, 230 tests |
| Frontend typecheck | BLOCKED | Clean reconciliation install did not complete |
| Frontend build | BLOCKED | Clean reconciliation install did not complete |
| Frontend unit tests | BLOCKED | Dependency install incomplete |
| Relevant E2E tests | NOT TESTED | No approved isolated runtime |
| Frontend API URL | BLOCKED | Remote/local reconciliation incomplete |
| Vercel rewrite | PASS source-only | Remote rewrite already targets Railway |
| CORS preflight | BLOCKED | Live deployment not updated |
| Swagger UI | PASS live | HTTP 200 |
| Swagger OpenAPI JSON | PASS live | HTTP 200 |
| Swagger server URL | NOT DEPLOYED latest | Source corrected, live redeployment required |
| Auth flow | NOT TESTED | No approved account |
| Protected API | BLOCKED | No approved token |
| Tenant isolation | PASS existing suite | Reconciliation unit suite includes security tests |
| Storage security | PASS | 7 storage regressions plus independent review |
| Firebase production runtime | FAIL | Reconciliation worktree still contains direct Firestore/Auth imports |
| Postman collection | PASS | 331 requests, 21 folders, JSON valid |

## Independent storage review

No vulnerabilities found in the reviewed storage changes.
