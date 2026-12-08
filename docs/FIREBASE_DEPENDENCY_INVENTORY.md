# Firebase Dependency Inventory

**Date**: 2026-12-06
**Type**: READ-ONLY. No files modified. No secrets.
**Classification**: A = Active runtime dependency · B = Legacy/unused · C = Dev-only · D = External config · E = Fully replaced by NestJS/PostgreSQL · F = Needs verification.

## 1. Backend (`Droo-server`)
- **No Firebase usage.** `firebase`/`firestore`/`firebaseUid` = 0 matches in `src/`. Auth, data, storage, realtime are 100% NestJS + PostgreSQL/Prisma. → **E (fully replaced)**.
- No Firebase Admin SDK, Cloud Functions, triggers, scheduled jobs, or security rules in the backend.

## 2. Frontend (`New-Droo/src`) — active runtime dependencies

Init: `src/lib/firebase.ts` (`initializeApp`, `getAuth`, `getFirestore`, `getStorage`, `getAnalytics`; emulator connectors in dev). → **A** (used by the features below; `analytics` and default `app` export are **B**).

| Feature | File(s) | Firebase operation | NestJS endpoint (if any) | Backend supports workflow? | Missing backend work | Owner |
|---|---|---|---|---|---|---|
| Chat (conversations) | `features/chat/api/conversations.service.ts` | Firestore + **onSnapshot** (realtime) | `ChatModule` REST + `/api/v1/ws` | Yes (needs FE switch) | None (FE) | Frontend |
| Chat (messages) | `features/chat/api/messages.service.ts` | Firestore + **onSnapshot** | Chat REST + WS | Yes | None (FE) | Frontend |
| Chat (channels) | `features/chat/api/channels.service.ts` | Firestore + onSnapshot | Chat REST + WS | Yes | None (FE) | Frontend |
| Chat (presence/typing) | `features/chat/api/presence.service.ts` | Firestore + onSnapshot | WS presence/typing | Yes | None (FE) | Frontend |
| Chat files | `features/chat/api/chat-storage.service.ts` | **Firebase Storage** `uploadBytes` | StorageModule (S3/local) | Yes | None (FE) | Frontend |
| HR/People | `features/people/api/people.service.ts` | Firestore CRUD | `/hr/employees` | Yes | None (FE) | Frontend |
| Work schedule | `features/people/api/work-schedule.service.ts` | Firestore | HR (attendance) | Partial | Schedule endpoints? verify | Backend/FE |
| Daily reports | `features/people/api/daily-reports.service.ts` | Firestore | **none** | No | Daily-report endpoints | Backend |
| Performance | `features/people/pages/PerformancePage.tsx` | Firestore | **none** | No | Performance endpoints | Backend |
| Attendance notifications | `features/people/api/attendance-notifications.service.ts` | Firestore | Notifications (AppNotification) | Partial | Map to notifications | Frontend |
| Projects | `features/projects/api/projects.service.ts` | Firestore | `/projects` | Yes | None (FE) | Frontend |
| Project settings | `features/projects/api/project-settings.service.ts` | Firestore | Projects (settings?) | Partial | Verify settings fields | Backend/FE |
| Meetings | `features/meetings/api/meetings.service.ts` | Firestore | `/meetings` | Yes | None (FE) | Frontend |
| Agency/Marketing | `features/agency/api/marketing.service.ts` | Firestore | `/agency` | Yes | None (FE) | Frontend |
| Facilities | `features/facilities/api/facilities.service.ts` | Firestore | `/facilities` | Yes | None (FE) | Frontend |
| Real Estate | `features/real-estate/api/rem-base.ts`, `rem-*.ts` | Firestore | `/real-estate` | Yes | None (FE) | Frontend |
| Automation | `features/automation/api/automation.service.ts`, `lib/event-automations.ts`, `hooks/use-automation-scanner.ts` | Firestore | `/automation` | Yes | None (FE) | Frontend |
| Custom Modules | `features/custom-modules/api/custom-modules.service.ts` | Firestore | `/custom-modules` | Yes | None (FE) | Frontend |
| Users (admin) | `features/users/api/users.service.ts` | Firestore (role/status/delete) | `/users` | Yes | None (FE) | Frontend |
| Invites | `features/companies/api/invites.service.ts` | Firestore | `/auth/invitation` | Yes | None (FE) | Frontend |
| Auth password change | `features/auth/pages/profile-page.tsx` | **Firebase Auth** `updatePassword`/`reauthenticate` | `/auth/change-password` | Yes | None (FE) | Frontend |
| Pricing | `features/companies/api/pricing.service.ts` | Firestore | **none** | No | Pricing endpoints (or static) | Product/Backend |
| Support escalation | `features/assistant/api/support-escalation.ts` | Firestore | **none** | No | Escalation endpoints | Backend |
| Accounting | `features/accounting/services/accountingService.ts`, `automationService.ts` | Firestore | none | No | Out of scope? | Product |
| OTP | `features/auth/api/otp.service.ts` | Firestore | none | No | Remove/replace | Frontend |
| Invitation onboarding | `features/auth/api/invitation-onboarding.ts` | Firestore | `/auth/invitation` (partial) | Partial | Complete onboarding | Backend/FE |
| Seed | `lib/seed-firestore.ts` | Firestore writes (admin `/seed`) | none | n/a | Remove | Frontend |
| Data Connect | `src/dataconnect-generated/**` | generated scaffolding | none | n/a | Remove (unused) | Frontend |

→ **B (legacy/unused)**: `analytics`, default `app` export, `dataconnect-generated/**`, `accounting/*`, `otp.service.ts`, `invitation-onboarding.ts`, `seed-firestore.ts` (no active importers for several).
→ **C (dev-only)**: emulator connectors in `firebase.ts`.
→ **D (external config)**: `firebase.ts` config (project keys) — required only while A dependencies remain.
→ **F (needs verification)**: work-schedule/project-settings field parity; attendance-notifications mapping.

## 3. Coverage Matrix (product feature)

| Product Feature | Firebase Usage | Backend Implementation | API Coverage | DB Coverage | Security | Remaining Work | Owner |
|---|---|---|---|---|---|---|---|
| Auth (login/session) | none | AuthModule | Full | User/RefreshToken/Invitation | Strong | FE change-password -> NestJS; SMTP for reset | Frontend/Backend |
| Companies/Branches | none | Companies/Branches | Full | Company/Branch | Strong | None | None |
| Users/Invites | Firestore (users/invites) | Users/Auth invitation | Full | User/Invitation | Strong | FE switch (role/status/delete) | Frontend |
| HR/People | Firestore | HR employees | Full | Employee | Strong | FE switch | Frontend |
| Work locations | Firestore | HR work-locations | Full | WorkLocation | Strong | FE already calls BE | None |
| Attendance | Firestore (schedule/notif) | HR attendance | Full | Attendance | Strong | FE switch + schedule parity | Frontend/Backend |
| Leave | Firestore | HR leave | Full | LeaveRequest/Balance | Strong | FE switch | Frontend |
| Finance/Invoices/Payments | none | Finance | Full | Invoice/Payment | Strong | None | None |
| Double-entry accounting | Firestore (dead) | none | None | none | n/a | Scope decision | Product |
| CRM/Contacts/Leads/Deals | none | CRM | Full | Customer/Lead/Deal | Module+RBAC | FE already NestJS | None |
| Activities/Notes/Quotes/Contracts | none | CRM | Full | Crm* | Module+RBAC | None | None |
| Tasks/Comments | none | Tasks | Full | DepartmentTask/Comment/Sprint | Strong | None | None |
| Projects/Milestones | Firestore | Projects | Full | Project/Milestone/Member | Strong | FE switch | Frontend |
| Notifications | Firestore (attendance notif) | Notifications | Full | AppNotification/Preference | Strong | FE switch | Frontend |
| Chat/Realtime | Firestore + Storage + onSnapshot | Chat + WS | Full | Chat* | WS DB re-check | FE switch (big) | Frontend |
| Meetings | Firestore | Meetings | Full | Meeting | Strong | FE switch | Frontend |
| Files/Attachments | Firebase Storage (invoices/chat) | Storage (S3/local) | Full | *Attachment | Strong | FE switch + live S3 | Frontend/External |
| Reports/Daily/Performance | Firestore | CrmClientReport only | Partial | CrmClientReport | Module | Daily/Performance endpoints | Backend |
| Real Estate | Firestore | Real Estate | Full | rem_* | real_estate | FE switch | Frontend |
| Agency/Marketing | Firestore | Agency | Full | mkt_* | agency | FE switch | Frontend |
| Facilities | Firestore | Facilities | Full | fm_* | unclassified | FE switch | Frontend |
| Automation | Firestore | Automation | Full | automation_* | unclassified | FE switch | Frontend |
| Custom Modules | Firestore | Custom Modules | Full | custom_module* | unclassified | FE switch | Frontend |
| Platform Admin | none | Platform | Full | SaaS control plane | Platform | None | None |
| Subscriptions/Entitlements | none | Entitlements | Full | Plan/Entitlement/Subscription | Strong | Seed plans (prod) | Product/Backend |
| Audit | none | Audit | Full | AuditLog | Strong | Tenant audit coverage | Backend |
| Pricing | Firestore | none | None | none | n/a | Pricing design | Product |
| Support escalation | Firestore | none | None | none | n/a | Escalation endpoints | Backend |
| Accounting | Firestore (dead) | none | None | none | n/a | Scope decision | Product |
| School | Firestore | none | None | none | n/a | Out of scope | None |

## 4. Conclusion
- Backend is **Firebase-free** (E).
- Frontend retains **active** Firebase (A) for Chat, People, Projects, Meetings, Agency, Facilities, Real Estate, Automation, Custom Modules, Users, Invites, password change, Pricing, Support escalation.
- **Overall Firebase migration is NOT complete** — the remaining work is predominantly **frontend** (switch to NestJS), plus small backend gaps (Daily Reports/Performance, Pricing, Support escalation) and external (SMTP, live S3), and product decisions (Payroll, Pricing, module classification).
- Dead Firebase code (B) should be removed by the frontend developer.
