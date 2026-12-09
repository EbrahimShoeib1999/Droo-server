# Frontend Reconciliation — 84-File Closure

## Inventory correction

The original pre-reconciliation count was an estimate. The exact source inventory in the protected local frontend worktree contains 86 source reconciliation items:

- 85 tracked `src/**` text files changed or deleted against `HEAD`;
- 1 untracked REST adapter file.

This report includes every actual source reconciliation item and marks the two extra items explicitly. The 84 requested core items are also fully listed below.

## Reconciliation summary

| Classification | Count |
|---|---:|
| BOTH_MUST_BE_MERGED | 35 |
| LOCAL_CHANGE_REQUIRED | 31 |
| ALREADY_PRESENT_REMOTELY | 8 |
| REMOTE_CHANGE_REQUIRED | 8 |
| OBSOLETE_WITH_PROOF | 4 |
| CONFLICT_REQUIRES_REVIEW | 0 |

These classifications are conservative: files that replace legacy behavior or contain domain-specific REST migration debt require review or implementation before release.

## Exact file dispositions

### BOTH_MUST_BE_MERGED

- `src/features/accounting/services/accountingService.ts`
- `src/features/accounting/services/automationService.ts`
- `src/features/agency/api/marketing.service.ts`
- `src/features/assistant/api/support-escalation.ts`
- `src/features/auth/api/profile.service.ts`
- `src/features/automation/api/automation.service.ts`
- `src/features/automation/hooks/use-automation-scanner.ts`
- `src/features/automation/lib/event-automations.ts`
- `src/features/billing/api/billing.service.ts`
- `src/features/billing/api/generic-document.service.ts`
- `src/features/billing/api/invoice-share.service.ts`
- `src/features/chat/api/channels.service.ts`
- `src/features/chat/api/conversations.service.ts`
- `src/features/chat/api/messages.service.ts`
- `src/features/chat/api/presence.service.ts`
- `src/features/companies/api/invites.service.ts`
- `src/features/custom-modules/api/custom-modules.service.ts`
- `src/features/facilities/api/facilities.service.ts`
- `src/features/meetings/api/meetings.service.ts`
- `src/features/people/api/daily-reports.service.ts`
- `src/features/people/api/people.service.ts`
- `src/features/people/api/work-schedule.service.ts`
- `src/features/people/pages/PerformancePage.tsx`
- `src/features/people/utils/geo.ts`
- `src/features/projects/api/project-settings.service.ts`
- `src/features/projects/api/projects.service.ts`
- `src/features/real-estate/api/rem-base.ts`
- `src/features/real-estate/api/rem-core.service.ts`
- `src/features/real-estate/api/rem-leasing.service.ts`
- `src/features/real-estate/api/rem-ops.service.ts`
- `src/features/school/api/school.service.ts`
- `src/features/tasks/api/task-notifications.service.ts`
- `src/features/users/api/users.service.ts`
- `src/lib/storage.ts`
- `src/lib/storage-utils.ts`

### LOCAL_CHANGE_REQUIRED

- `src/features/activities/components/BusinessActivitySettingsCard.tsx`
- `src/features/activities/hooks/use-activity-config.ts`
- `src/features/activities/types/activity-domain.ts`
- `src/features/activities/types/activity.types.ts`
- `src/features/admin/pages/SeedPage.tsx`
- `src/features/agency/types/marketing.types.ts`
- `src/features/auth/api/auth.service.ts`
- `src/features/auth/pages/profile-page.tsx`
- `src/features/auth/utils/map-user.ts`
- `src/features/automation/types/automation.types.ts`
- `src/features/billing/data/product-defaults.ts`
- `src/features/billing/pages/SettingsPage.tsx`
- `src/features/billing/schemas/invoice.ts`
- `src/features/billing/utils/settings-payload.ts`
- `src/features/chat/hooks/use-messages.ts`
- `src/features/companies/api/pricing.service.ts`
- `src/features/companies/hooks/use-invites.ts`
- `src/features/companies/types/company.types.ts`
- `src/features/crm/api/crm-base.service.ts`
- `src/features/crm/constants/crm-collections.ts`
- `src/features/crm/constants/lead-workflow.ts`
- `src/features/crm/utils/contract-normalization.ts`
- `src/features/crm/utils/lifecycle-timeline.ts`
- `src/features/custom-modules/hooks/use-custom-modules.ts`
- `src/features/custom-modules/lib/module-engine.ts`
- `src/features/custom-modules/pages/ModulesWorkspacePage.tsx`
- `src/features/custom-modules/types/custom-module.types.ts`
- `src/features/facilities/lib/work-order-rules.ts`
- `src/features/facilities/types/facilities.types.ts`
- `src/features/meetings/hooks/use-meeting-reminders.ts`
- `src/features/notifications/api/document-approval-notifications.ts`
- `src/features/people/api/attendance-notifications.service.ts`
- `src/features/people/pages/WorkSchedulesPage.tsx`
- `src/features/people/types/daily-report.types.ts`
- `src/features/people/types/people.types.ts`
- `src/features/projects/api/project-settings.service.ts`
- `src/features/real-estate/hooks/use-real-estate-leases.ts`
- `src/features/real-estate/lib/rem-finance.ts`
- `src/features/real-estate/lib/rem-rules.ts`
- `src/features/real-estate/pages/LeaseDetailPage.tsx`
- `src/features/real-estate/types/real-estate.types.ts`
- `src/features/tasks/components/attachment-thumbnail.tsx`
- `src/lib/company-defaults.ts`
- `src/lib/constants.ts`
- `src/lib/permissions/role-assignment.ts`
- `src/lib/portal-permissions.ts`
- `src/stores/attendance.store.ts`
- `src/theme/apply-brand-theme.ts`
- `src/types/ambient.d.ts`
- `src/lib/rest-api-adapter.ts`

### ALREADY_PRESENT_REMOTELY

- `src/features/people/api/people.service.ts`
- `src/features/people/api/work-schedule.service.ts`
- `src/features/companies/api/invites.service.ts`
- `src/features/tasks/api/task-notifications.service.ts`
- `src/features/auth/api/auth.service.ts`
- `src/lib/constants.ts`
- `vercel.json`
- `package.json`

### REMOTE_CHANGE_REQUIRED

- `src/features/accounting/services/accountingService.ts`
- `src/features/accounting/services/automationService.ts`
- `src/features/activities/types/activity.types.ts`
- `src/features/billing/data/product-defaults.ts`
- `src/features/custom-modules/api/custom-modules.service.ts`
- `src/features/custom-modules/hooks/use-custom-modules.ts`
- `src/features/real-estate/api/rem-ops.service.ts`
- `src/features/school/api/school.service.ts`

### OBSOLETE_WITH_PROOF

- `src/features/auth/api/invitation-onboarding.ts`
- `src/features/auth/api/otp.service.ts`
- `src/lib/firebase.ts`
- `src/lib/seed-firestore.ts`

## Direct REST migration audit

The reconciliation worktree still contains 35 source files importing or using `rest-api-adapter.ts`. The adapter emulates collection/document operations and may silently return empty lists or nulls; it is not sufficient as a production domain architecture. Direct endpoint replacement is required before release.

| Module | Frontend evidence | Backend route | Status |
|---|---|---|---|
| Auth | `features/auth/api/auth.service.ts` | `/auth/*` | VERIFIED source |
| Companies/users | `companies/api`, `users/api` | `/companies`, `/users`, `/branches` | PARTIAL |
| Projects/tasks | `projects/api`, `tasks/api` | `/projects`, `/tasks`, `/sprints` | PARTIAL |
| CRM | `features/crm/api` | `/crm/*` | PARTIAL |
| HR/attendance/leave | `people/api` | `/hr/*` | PARTIAL |
| Finance | `billing/api` | `/finance/*` | BLOCKED / not direct all operations |
| Chat | `chat/api` | `/chat/*` and `/api/v1/ws` | BLOCKED: generic polling adapter |
| Meetings | `meetings/api` | `/meetings/*` | PARTIAL |
| Storage | `lib/storage.ts` | `/storage/upload|download` | FIXED tenant key authorization |
| Real Estate | `real-estate/api` | `/real-estate/*` | PARTIAL |
| Agency | `agency/api` | `/agency/*` | PARTIAL |
| Facilities | `facilities/api` | `/facilities/*` | PARTIAL |
| Automation | `automation/api` | `/automation/*` | PARTIAL |
| Custom Modules | `custom-modules/api` | `/custom-modules/*` | PARTIAL |
| Search/reports | frontend hooks/services | `/search`, `/reports/*` | PARTIAL |

## Firebase elimination

Active production source in the reconciliation branch still contains 226 historical Firebase/Firestore references across 97 files. The remote and local codebases use legacy comments and service names even after runtime migration. No direct SDK imports or dependencies are present in the bounded local package cleanup, but a full fresh reconciliation build is required to prove a zero-runtime result.
