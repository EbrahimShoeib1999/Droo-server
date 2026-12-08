# Test Accounts

## Verified fixture
The repository contains this explicitly local CRM test fixture:

| Email | Password | Role | Company | Verification status |
|---|---|---|---|---|
| `alpha-admin@darrow.local` | `Password123!` | ADMIN | Alpha Dynamics Ltd (`company-alpha-101`) | Fixture exists; login NOT executed against a safe database |
| `beta-admin@darrow.local` | `Password123!` | ADMIN | Beta Global Services (`company-beta-202`) | Fixture exists; login NOT executed against a safe database |

## Setup
These accounts are created only by `prisma/seed-crm-test-users.ts`. Do not run the seed against shared Neon or Production.
A safe isolated local PostgreSQL database is required.