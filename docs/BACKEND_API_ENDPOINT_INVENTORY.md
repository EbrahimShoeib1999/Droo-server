# Backend API Endpoint Inventory

Base prefix: `/api/v1`. 43 controllers, 100+ endpoints (grep-capped). Guards: J=JwtAuthGuard, P=PermissionsGuard, E=EntitlementGuard, R=RequireModule, PA=PlatformAdminGuard, PP=RequirePlatformPermission. All tenant controllers derive `companyId` from JWT (never client input).

## Auth / tenancy
| Controller | Prefix | Endpoints (method) | Guards |
|---|---|---|---|
| auth | auth | login, register, refresh, logout, invitation/:token, forgot-password, reset-password, change-password, profile | J on protected; public on login/register/refresh/invitation/forgot/reset |
| companies | companies | GET /, POST /, GET/:id, PUT/:id, DELETE/:id, GET/:id/members | J,P |
| branches | branches | CRUD | J,P |
| users | users | GET /, GET/:id, PATCH/:id/role, PATCH/:id/status, DELETE/:id | J,P |
| settings | settings | GET/POST company, GET user | J,P |
| health | health | GET / | public |

## HR
| Controller | Prefix | Endpoints | Guards |
|---|---|---|---|
| employees | hr/employees | CRUD + profile | J,P,E(hr_core) |
| attendance | hr/attendance | check-in/out, records, open session | J,P,E |
| attendance-late-policies | hr/attendance-late-policies | CRUD | J,P,E |
| leave-requests | hr/leave-requests | CRUD + approve/reject | J,P,E |
| leave-balances | hr/leave-balances | GET/POST | J,P,E |
| work-locations | hr | GET/POST work-locations, employee work-config | J,P,E |

## Finance
| invoices | finance/invoices | POST, GET, GET/:id, PUT/:id, DELETE/:id | J,P,E(finance) |
| invoice-payments | finance/invoices/:invoiceId/payments | POST, GET | J,P,E |

## CRM
| customers | crm/customers | CRUD + relationships | J,P,E(crm) |
| leads | crm/leads | CRUD + convert | J,P,E |
| deals | crm/deals | CRUD + stages | J,P,E |
| activities | crm/activities | CRUD | J,P,E |
| notes | crm/notes | CRUD | J,P,E |
| quotations | crm/quotations | CRUD + items | J,P,E |
| contracts | crm/contracts | CRUD | J,P,E |
| crm-tasks | crm/tasks | CRUD | J,P,E |
| contact-classifications | crm/contact-classifications | CRUD | J,P,E |
| attachments | crm/attachments | upload/download/delete | J,P,E |
| client-reports | crm/client-reports | CRUD + public share | J,P,E; public token route |
| notifications | crm/notifications | CRUD/read | J,P,E |

## Tasks / Projects
| tasks | tasks | GET, POST, convert-contract, GET/:id, PUT/:id, DELETE/:id, time-logs | J,P,E(tasks) |
| task-attachments | tasks | upload/download/delete | J,P,E |
| comments | tasks | CRUD | J,P,E |
| sprints | sprints | GET/POST/PUT | J,P,E |
| projects | projects | CRUD, members, milestones, tasks, stats | J,P,E(projects) |
| project-attachments | projects | upload/download/delete | J,P,E |

## Shared
| chat | chat | conversations, messages, channels, presence | J (tenant+participant in service) |
| meetings | meetings | CRUD, remind | J (tenant via assertCompany) |
| notifications | notifications | list, unread-count, read, read-all, preferences | J (tenant via assertCompany) |
| automation | automation | events, run | J (tenant) |
| audit | audit | GET / | J,P |

## Optional
| real-estate | real-estate | properties, buildings, units, ownerships, leases(+activate), payments, deposits, expenses(+approve), inspections | J,P,E(real_estate) |
| agency | agency | campaigns(+transition,+budget-revisions,+expenses,+deliverables) | J,P,E(agency) |
| facilities | facilities | facilities, assets, vendors, pm-schedules, work-orders | J,P (unclassified) |
| custom-modules | custom-modules | definitions, records | J,P (unclassified) |

## Platform (PA + PP on writes)
| platform | platform | analytics, companies(+status,+entitlements), users, plans CRUD + entitlements + sync-core, subscriptions(+PUT), modules CRUD, company-modules(+enable/disable), overrides, audit, users status/role, staff, sessions, impersonation, onboarding, usage, health, invoices | PA; PP plans.write/overrides.write |

## Search & Reports (Phase 1)
| search | search | GET / (q, types, page, limit) | J,P(company.view) |
| reports | reports | GET daily, GET performance | J,P(company.view) |

**Gaps**: no global search endpoint; no daily-reports/performance endpoints; no payroll/accounting endpoints; no duplicate routes detected.