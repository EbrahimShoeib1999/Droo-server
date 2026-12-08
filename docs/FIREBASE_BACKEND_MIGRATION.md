# Firebase Backend Migration & Runtime Independence Report

## Runtime Status
- **Active Firebase Admin / Firestore / Cloud Functions runtime dependencies in `Droo-server`**: **NONE (0)**.
- `package.json` contains zero Firebase SDK packages.
- `src/` contains zero imports or runtime calls to `firebase-admin`, `firestore`, `firebase-functions`, or `firebase-storage`.

## Legacy / Migration References Remaining
1. `prisma/migrate-from-firestore.ts` — One-off data migration CLI script (classification: **Legacy migration tooling**). Supports `--dry-run`, batching, ID mapping (`User.firebaseUid`), and reconciliation counts.
2. `prisma/schema.prisma` (`User.firebaseUid String? @unique`) — Preserved for idempotent Firebase-to-PostgreSQL user mapping during data import (classification: **Legacy compatibility field**).

## Replaced Capabilities
| Legacy Firebase Feature | NestJS + PostgreSQL Replacement |
|---|---|
| Firebase Auth / Password Reset | `AuthModule` (`/api/v1/auth/*`, JWT + RefreshToken rotation + PasswordResetToken) |
| Firestore `onSnapshot` (Chat & Notifications) | `RealtimeGatewayService` (`/api/v1/ws` WebSocket) + `ChatModule` + `NotificationsModule` |
| Firestore `meetings` | `MeetingsModule` (`/api/v1/meetings/*`) |
| Firestore `rem_*` collections | `RealEstateModule` (`/api/v1/real-estate/*`) |
| Firestore `fm_*` collections | `FacilitiesModule` (`/api/v1/facilities/*`) |
| Firestore `mkt_*` collections | `AgencyModule` (`/api/v1/agency/*`) |
| Cloud Functions / Scheduled Automation | `AutomationModule` (`/api/v1/automation/*`) + `PlatformJobsService` |
| Firestore `module_definitions` / custom records | `CustomModulesModule` (`/api/v1/custom-modules/*`) |
| Firebase Storage | `StorageModule` (`STORAGE_PROVIDER=local|s3` via `LocalStorageAdapter` / `S3StorageAdapter`) |
