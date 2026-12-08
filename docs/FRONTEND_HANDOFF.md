# Frontend Handoff Guide — Droo-server (`/api/v1`)

## Base Configuration
- **REST Base URL**: `https://droo-server-production.up.railway.app/api/v1`
- **WebSocket URL**: `wss://droo-server-production.up.railway.app/api/v1/ws?token=<accessToken>`
- **Swagger UI**: `https://droo-server-production.up.railway.app/api/v1/docs`

## Endpoint Matrix

| Module | Operation | Method | Endpoint | Permission | Request DTO | Response DTO | Status |
|---|---|---|---|---|---|---|---|
| Health | Health check | GET | `/api/v1/health` | Public | — | `{ status, uptimeSeconds, timestamp }` | Ready |
| Auth | Register | POST | `/api/v1/auth/register` | Public (rate-limited) | `RegisterDto` | `{ id, email, name, nameAr }` | Ready |
| Auth | Login | POST | `/api/v1/auth/login` | Public (rate-limited) | `LoginDto` | `{ accessToken, refreshToken, user }` | Ready |
| Auth | Refresh token | POST | `/api/v1/auth/refresh` | Public (rate-limited) | `RefreshDto` | `{ accessToken, refreshToken, user }` | Ready |
| Auth | Logout | POST | `/api/v1/auth/logout` | Public | `LogoutDto` | `{ message }` | Ready |
| Auth | Forgot password | POST | `/api/v1/auth/forgot-password` | Public (rate-limited) | `ForgotPasswordDto` | `{ message }` | Ready |
| Auth | Reset password | POST | `/api/v1/auth/reset-password` | Public (rate-limited) | `ResetPasswordDto` | `{ message }` | Ready |
| Auth | Change password | POST | `/api/v1/auth/change-password` | JWT | `ChangePasswordDto` | `{ message }` | Ready |
| Auth | Me / Profile | GET/PATCH | `/api/v1/auth/me`, `/api/v1/auth/profile` | JWT | `UpdateProfileDto` | User profile | Ready |
| Users | List / Get / Role / Status / Remove | GET/PATCH/DELETE | `/api/v1/users/*` | `company.view`, `company.manage` | `UpdateRoleBody`, `UpdateStatusBody` | Membership + User | Ready |
| Companies / Branches | CRUD | GET/POST/PUT/DELETE | `/api/v1/companies/*`, `/api/v1/branches/*` | `company.view`, `company.manage` | Company/Branch DTOs | Company/Branch | Ready |
| HR / People | Employees, Attendance, Locations, Leaves, Policies | GET/POST/PATCH/DELETE | `/api/v1/hr/*` | `people.*` | HR DTOs | HR records | Ready |
| CRM | Customers, Leads, Deals, Activities, Notes, Contracts, Quotations, Attachments | GET/POST/PATCH/DELETE | `/api/v1/crm/*` | `crm.*` | CRM DTOs | CRM records | Ready |
| Finance | Invoices, Items, Payments | GET/POST/PATCH | `/api/v1/finance/*` | `pricing.*` / `portals.billing` | Finance DTOs | Invoice/Payment | Ready |
| Tasks & Projects | Tasks, Sprints, Comments, Projects, Milestones, Attachments | GET/POST/PATCH/DELETE | `/api/v1/tasks/*`, `/api/v1/projects/*` | `tasks.*`, `projects.*` | Task/Project DTOs | Task/Project | Ready |
| Notifications | List, Unread, Mark Read, Preferences | GET/PATCH/POST | `/api/v1/notifications/*` | JWT | `UpdatePreferencesDto` | Notification / Prefs | Ready |
| Chat | Conversations, Channels, Messages, Read, Presence | GET/POST/PATCH/DELETE | `/api/v1/chat/*` | `portals.chat` | `CreateDmDto`, `CreateChannelDto`, `SendMessageDto` | Conversation / Message | Ready |
| Meetings | List, Get, Create, Update/Cancel, Reminded, Delete | GET/POST/PATCH/DELETE | `/api/v1/meetings/*` | JWT | `CreateMeetingDto`, `UpdateMeetingDto` | Meeting | Ready |
| Real Estate | Properties, Buildings, Units, Ownerships, Leases, Payments, Deposits, Expenses, Inspections | GET/POST/PATCH | `/api/v1/real-estate/*` | `real_estate.*` | REM DTOs | REM records | Ready |
| Facilities | Facilities, Assets, Vendors, PM Schedules, Work Orders | GET/POST/PATCH | `/api/v1/facilities/*` | `facilities.*` | FM DTOs | FM records | Ready |
| Agency | Campaigns, Transitions, Budget Revisions, Expenses, Deliverables | GET/POST | `/api/v1/agency/*` | `marketing.*` | Agency DTOs | Campaign / Expense / Deliverable | Ready |
| Automation | Events & Idempotent Scans | GET/POST | `/api/v1/automation/*` | `company.view`, `company.manage` | — | AutomationEvent | Ready |
| Custom Modules | Definitions & Dynamic Records | GET/PUT/POST/PATCH | `/api/v1/custom-modules/*` | `custom_modules.*` | `UpsertModuleDefinitionBody`, `CreateCustomRecordBody` | Definition / Record | Ready |
| Platform | Tenants, Plans, Subscriptions, Modules, Overrides, Staff, Audit, Jobs | GET/POST/PATCH/DELETE | `/api/v1/platform/*` | Platform Admin | Platform DTOs | Platform entities | Ready |
