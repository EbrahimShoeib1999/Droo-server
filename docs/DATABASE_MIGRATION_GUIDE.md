# Database Migration & Firebase Import Guide

## Prisma Migrations
1. Historical migrations in `prisma/migrations/` are preserved intact:
   - `20261112135100_enforce_one_membership_per_user`
   - `20261121154000_saas_schema_foundation`
   - `20261202100000_hr_finance_gaps`
   - `20261202130000_projects_core`
   - `20261202160000_people_domain_foundation`
   - `20261206160000_communication_rem_fm_agency_custom` (new additive migration)
2. `prisma/migrations/migration_lock.toml` (`provider = "postgresql"`) is included.
3. Production / Railway deployment command:
   ```bash
   npx prisma migrate deploy
   ```
   Never run `prisma migrate reset` or `prisma db push` in production.

## Firebase Data Migration (`prisma/migrate-from-firestore.ts`)
- Run with `--dry-run` first to validate record counts, tenant mappings, and duplicate detection.
- Re-runs are idempotent via `User.firebaseUid` and unique `(companyId, code)` constraints.
- Verify reconciliation counts before cutover.
