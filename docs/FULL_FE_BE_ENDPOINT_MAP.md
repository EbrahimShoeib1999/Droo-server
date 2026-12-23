# خريطة التطابق الشاملة بين الفرونت إند (`New-Droo`) والباك إند (`Droo-server`)

> تم توليد هذا الملف تلقائياً من الكود الفعلي. **الفرونت إند (`New-Droo`) هو مصدر الحقيقة.**
> - إجمالي Backend Routes: **917**
> - كل المسارات تحت البادئة العالمية: `/api/v1`

## جدول الفروقات التي تم إصلاحها وتوفير Alias لها في الباك إند

| الموديول | استدعاء الفرونت إند | المسار الأصلي في الباك | الإجراء المنفّذ في الباك | الحالة |
|---|---|---|---|---|
| Finance (Zakat) | `POST /finance/zakat/calculate` | `POST /finance/zakat/:id/calculate` | تمت إضافة `POST /finance/zakat/calculate` في `zakat.controller.ts` | متطابق |
| Finance (Zakat) | `POST /finance/zakat/:id/pay` | `POST /finance/zakat/:id/mark-paid` | تمت إضافة `POST /finance/zakat/:id/pay` في `zakat.controller.ts` | متطابق |
| Finance (Fixed Assets) | `POST /finance/fixed-assets/:id/dispose` | غير موجود | تمت إضافة `POST /finance/fixed-assets/:id/dispose` في `fixed-assets.controller.ts` | متطابق |
| Facilities | `GET /facilities/:id` | غير موجود | تمت إضافة `GET /facilities/:id` في `facilities.controller.ts` | متطابق |
| Facilities | `GET/POST /facilities/schedules` | `GET/POST /facilities/pm-schedules` | تمت إضافة `GET/POST /facilities/schedules` في `facilities.controller.ts` | متطابق |
| Tasks (Sprints) | `DELETE /sprints/:id` | غير موجود | تمت إضافة `DELETE /sprints/:id` في `tasks-compat.controller.ts` | متطابق |
| Tasks (Time Logs) | `PUT/DELETE /tasks/time-logs/:timeLogId` | غير موجود تحت `/tasks` | تمت إضافة `PUT/DELETE /tasks/time-logs/:timeLogId` في `tasks-compat.controller.ts` | متطابق |
| Tasks (Contract) | `POST /crm/contracts/:contractId/convert-to-task` | `POST /tasks/convert-contract` | تمت إضافة `POST /crm/contracts/:contractId/convert-to-task` في `tasks-compat.controller.ts` | متطابق |
| People (Daily Reports) | `PUT /daily-reports/:id/review` | `POST /daily-reports/:id/review` | تمت إضافة `PUT /daily-reports/:id/review` في `daily-reports.controller.ts` | متطابق |
| People (Deduction Cases) | `PATCH /hr/deduction-cases/:id/status` | `lateness.controller.ts` | تمت إضافة `PATCH /hr/deduction-cases/:id/status` في `hr-compat.controller.ts` | متطابق |
| Platform | `POST /platform/companies/:companyId/modules` | `POST /platform/company-modules/:companyId/:moduleKey/enable|disable` | تمت إضافة `POST /platform/companies/:companyId/modules` في `platform.controller.ts` | متطابق |
| Platform | `PATCH /platform/companies/:companyId/overrides` | `POST/DELETE /platform/overrides` | تمت إضافة `PATCH /platform/companies/:companyId/overrides` في `platform.controller.ts` | متطابق |
| Support | `POST /support/escalate` | غير موجود | تم إنشاء `SupportModule` (`src/support/support.controller.ts`) | متطابق |

---

## تفاصيل كل موديول وصفحاته واستدعاءاته

### `activities`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 0

### `admin`
- **عدد الصفحات**: 1 — `PlatformAdminDashboardPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 0

### `agency`
- **عدد الصفحات**: 7 — `AgencyDashboardPage.tsx`، `BriefsPage.tsx`، `CampaignDetailPage.tsx`، `CampaignsListPage.tsx`، `ContentCalendarPage.tsx`، `DeliverablesListPage.tsx`، `ReportsPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 6

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/agency/campaigns` | `agency/agency.controller.ts` | متطابق |
| `POST` | `/agency/campaigns` | `agency/agency.controller.ts` | متطابق |
| `POST` | `/agency/campaigns/${id}/budget-revisions` | `agency/agency.controller.ts` | متطابق |
| `POST` | `/agency/campaigns/${id}/deliverables` | `agency/agency.controller.ts` | متطابق |
| `POST` | `/agency/campaigns/${id}/expenses` | `agency/agency.controller.ts` | متطابق |
| `POST` | `/agency/campaigns/${id}/transition` | `agency/agency.controller.ts` | متطابق |

### `assistant`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 0

### `auth`
- **عدد الصفحات**: 6 — `accept-invite-page.tsx`، `forgot-password-page.tsx`، `login-page.tsx`، `profile-page.tsx`، `register-page.tsx`، `reset-password-page.tsx`
- **عدد الـ Endpoints المستخدمة**: 9

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `POST` | `/auth/change-password` | `auth/auth.controller.ts` | متطابق |
| `POST` | `/auth/invitation/accept` | `auth/auth.controller.ts` | متطابق |
| `POST` | `/auth/login` | `auth/auth.controller.ts` | متطابق |
| `POST` | `/auth/logout` | `auth/auth.controller.ts` | متطابق |
| `GET` | `/auth/me` | `auth/auth.controller.ts` | متطابق |
| `PATCH` | `/auth/profile` | `auth/auth.controller.ts` | متطابق |
| `POST` | `/auth/refresh` | `auth/auth.controller.ts` | متطابق |
| `POST` | `/auth/register` | `auth/auth.controller.ts` | متطابق |
| `GET` | `/me/entitlements` | `entitlements/me-entitlements.controller.ts` | متطابق |

### `automation`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 2

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/automation/events` | `automation/automation.controller.ts` | متطابق |
| `POST` | `/automation/scan/overdue-invoices` | `automation/automation.controller.ts` | متطابق |

### `billing`
- **عدد الصفحات**: 26 — `AccountingLandingPage.tsx`، `BankReconciliationPage.tsx`، `BillDetailPage.tsx`، `BillingDashboardPage.tsx`، `BillsPage.tsx`، `ChartOfAccountsPage.tsx`، `CostCentersPage.tsx`، `CreateBillPage.tsx`، `CreateGenericInvoicePage.tsx`، `CreateInvoicePage.tsx`، `CreateVoucherPage.tsx`، `CreditNotesPage.tsx`، `FiscalClosingPage.tsx`، `FixedAssetsPage.tsx`، `InvoiceDetailPage.tsx`، `InvoicesPage.tsx`، `ManualJournalsPage.tsx`، `ProductsPage.tsx`، `PublicInvoicePdfPage.tsx`، `ReportsPage.tsx`، `SettingsPage.tsx`، `StatementOfAccountPage.tsx`، `VatReturnPage.tsx`، `VoucherDetailPage.tsx`، `VouchersPage.tsx`، `ZakatPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 94

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `POST` | `/finance/accounts` | `finance/accounts.controller.ts` | متطابق |
| `GET` | `/finance/accounts/${id}` | `finance/accounts.controller.ts` | متطابق |
| `PUT` | `/finance/accounts/${id}` | `finance/accounts.controller.ts` | متطابق |
| `POST` | `/finance/accounts/${id}/deactivate` | `finance/accounts.controller.ts` | متطابق |
| `POST` | `/finance/accounts/seed` | `finance/accounts.controller.ts` | متطابق |
| `POST` | `/finance/bank-accounts` | `finance/bank-accounts.controller.ts` | متطابق |
| `DELETE` | `/finance/bank-accounts/${id}` | `finance/bank-accounts.controller.ts` | متطابق |
| `GET` | `/finance/bank-accounts/${id}` | `finance/bank-accounts.controller.ts` | متطابق |
| `PUT` | `/finance/bank-accounts/${id}` | `finance/bank-accounts.controller.ts` | متطابق |
| `POST` | `/finance/bank-reconciliations` | `finance/bank-reconciliation.controller.ts` | متطابق |
| `DELETE` | `/finance/bank-reconciliations/${id}` | `finance/bank-reconciliation.controller.ts` | متطابق |
| `GET` | `/finance/bank-reconciliations/${id}` | `finance/bank-reconciliation.controller.ts` | متطابق |
| `POST` | `/finance/bank-reconciliations/${id}/complete` | `finance/bank-reconciliation.controller.ts` | متطابق |
| `GET` | `/finance/bank-reconciliations/unmatched` | `finance/finance-compat.controller.ts` | متطابق |
| `POST` | `/finance/bills` | `finance/bills.controller.ts` | متطابق |
| `DELETE` | `/finance/bills/${id}` | `finance/bills.controller.ts` | متطابق |
| `GET` | `/finance/bills/${id}` | `finance/bills.controller.ts` | متطابق |
| `PUT` | `/finance/bills/${id}` | `finance/bills.controller.ts` | متطابق |
| `POST` | `/finance/bills/${id}/cancel` | `finance/bills.controller.ts` | متطابق |
| `POST` | `/finance/bills/${id}/post` | `finance/bills.controller.ts` | متطابق |
| `POST` | `/finance/cost-centers` | `finance/cost-centers.controller.ts` | متطابق |
| `DELETE` | `/finance/cost-centers/${id}` | `finance/cost-centers.controller.ts` | متطابق |
| `GET` | `/finance/cost-centers/${id}` | `finance/cost-centers.controller.ts` | متطابق |
| `PUT` | `/finance/cost-centers/${id}` | `finance/cost-centers.controller.ts` | متطابق |
| `POST` | `/finance/credit-notes` | `finance/credit-notes.controller.ts` | متطابق |
| `DELETE` | `/finance/credit-notes/${id}` | `finance/credit-notes.controller.ts` | متطابق |
| `GET` | `/finance/credit-notes/${id}` | `finance/credit-notes.controller.ts` | متطابق |
| `PUT` | `/finance/credit-notes/${id}` | `finance/credit-notes.controller.ts` | متطابق |
| `POST` | `/finance/credit-notes/${id}/apply` | `finance/credit-notes.controller.ts` | متطابق |
| `POST` | `/finance/credit-notes/${created.id}/cancel` | `finance/credit-notes.controller.ts` | متطابق |
| `POST` | `/finance/credit-notes/${created.id}/post` | `finance/credit-notes.controller.ts` | متطابق |
| `POST` | `/finance/documents/bills/${billId}/post` | `finance/document-accounting.controller.ts` | متطابق |
| `GET` | `/finance/documents/default-accounts` | `finance/finance-compat.controller.ts` | متطابق |
| `POST` | `/finance/documents/invoices/${invoiceId}/post` | `finance/document-accounting.controller.ts` | متطابق |
| `POST` | `/finance/documents/payments/${paymentId}/post` | `finance/document-accounting.controller.ts` | متطابق |
| `POST` | `/finance/documents/vouchers/${voucherId}/post` | `finance/document-accounting.controller.ts` | متطابق |
| `POST` | `/finance/fixed-assets` | `finance/fixed-assets.controller.ts` | متطابق |
| `DELETE` | `/finance/fixed-assets/${id}` | `finance/fixed-assets.controller.ts` | متطابق |
| `GET` | `/finance/fixed-assets/${id}` | `finance/fixed-assets.controller.ts` | متطابق |
| `PUT` | `/finance/fixed-assets/${id}` | `finance/fixed-assets.controller.ts` | متطابق |
| `POST` | `/finance/fixed-assets/${id}/dispose` | `finance/fixed-assets.controller.ts` | متطابق |
| `POST` | `/finance/fixed-assets/depreciation/run` | `finance/fixed-assets.controller.ts` | متطابق |
| `GET` | `/finance/invoices` | `finance/invoices.controller.ts` | متطابق |
| `POST` | `/finance/invoices` | `finance/invoices.controller.ts` | متطابق |
| `DELETE` | `/finance/invoices/${id}` | `finance/invoices.controller.ts` | متطابق |
| `GET` | `/finance/invoices/${id}` | `finance/invoices.controller.ts` | متطابق |
| `PUT` | `/finance/invoices/${id}` | `finance/invoices.controller.ts` | متطابق |
| `GET` | `/finance/invoices/payments` | `finance/finance-compat.controller.ts` | متطابق |
| `POST` | `/finance/invoices/payments` | `finance/finance-compat.controller.ts` | متطابق |
| `GET` | `/finance/journals` | `finance/journals.controller.ts` | متطابق |
| `POST` | `/finance/journals` | `finance/journals.controller.ts` | متطابق |
| `POST` | `/finance/journals/entries` | `finance/journals.controller.ts` | متطابق |
| `GET` | `/finance/journals/entries/${id}` | `finance/journals.controller.ts` | متطابق |
| `PUT` | `/finance/journals/entries/${id}` | `finance/journals.controller.ts` | متطابق |
| `POST` | `/finance/journals/entries/${id}/post` | `finance/journals.controller.ts` | متطابق |
| `POST` | `/finance/journals/entries/${id}/reverse` | `finance/journals.controller.ts` | متطابق |
| `POST` | `/finance/journals/seed` | `finance/journals.controller.ts` | متطابق |
| `POST` | `/finance/payments` | `finance/finance-compat.controller.ts` | متطابق |
| `GET` | `/finance/payments/${id}` | `finance/payments.controller.ts` | متطابق |
| `POST` | `/finance/payments/customer` | `finance/payments.controller.ts` | متطابق |
| `POST` | `/finance/payments/vendor` | `finance/payments.controller.ts` | متطابق |
| `GET` | `/finance/periods` | `finance/fiscal-periods.controller.ts` | متطابق |
| `POST` | `/finance/periods` | `finance/fiscal-periods.controller.ts` | متطابق |
| `GET` | `/finance/periods/${id}` | `finance/fiscal-periods.controller.ts` | متطابق |
| `PUT` | `/finance/periods/${id}` | `finance/fiscal-periods.controller.ts` | متطابق |
| `POST` | `/finance/periods/${id}/close` | `finance/fiscal-periods.controller.ts` | متطابق |
| `POST` | `/finance/periods/sequences` | `finance/fiscal-periods.controller.ts` | متطابق |
| `POST` | `/finance/periods/sequences/next/${spec.type}` | `finance/fiscal-periods.controller.ts` | متطابق |
| `GET` | `/finance/periods/settings` | `finance/fiscal-periods.controller.ts` | متطابق |
| `PUT` | `/finance/periods/settings` | `finance/fiscal-periods.controller.ts` | متطابق |
| `POST` | `/finance/products` | `finance/products.controller.ts` | متطابق |
| `DELETE` | `/finance/products/${id}` | `finance/products.controller.ts` | متطابق |
| `GET` | `/finance/products/${id}` | `finance/products.controller.ts` | متطابق |
| `PUT` | `/finance/products/${id}` | `finance/products.controller.ts` | متطابق |
| `POST` | `/finance/products/${id}/adjust-stock` | `finance/products.controller.ts` | متطابق |
| `GET` | `/finance/reports/balance-sheet` | `finance/financial-reports.controller.ts` | متطابق |
| `GET` | `/finance/reports/general-ledger` | `finance/financial-reports.controller.ts` | متطابق |
| `GET` | `/finance/reports/profit-loss` | `finance/financial-reports.controller.ts` | متطابق |
| `GET` | `/finance/reports/trial-balance` | `finance/financial-reports.controller.ts` | متطابق |
| `POST` | `/finance/tax-rates` | `finance/tax-rates.controller.ts` | متطابق |
| `DELETE` | `/finance/tax-rates/${be.id}` | `finance/tax-rates.controller.ts` | متطابق |
| `PUT` | `/finance/tax-rates/${match.id}` | `finance/tax-rates.controller.ts` | متطابق |
| `POST` | `/finance/tax-rates/${id}/set-default` | `finance/tax-rates.controller.ts` | متطابق |
| `POST` | `/finance/vouchers` | `finance/vouchers.controller.ts` | متطابق |
| `DELETE` | `/finance/vouchers/${id}` | `finance/vouchers.controller.ts` | متطابق |
| `GET` | `/finance/vouchers/${id}` | `finance/vouchers.controller.ts` | متطابق |
| `PUT` | `/finance/vouchers/${id}` | `finance/vouchers.controller.ts` | متطابق |
| `POST` | `/finance/vouchers/${id}/post` | `finance/vouchers.controller.ts` | متطابق |
| `POST` | `/finance/zakat` | `finance/zakat.controller.ts` | متطابق |
| `DELETE` | `/finance/zakat/${id}` | `finance/zakat.controller.ts` | متطابق |
| `GET` | `/finance/zakat/${id}` | `finance/zakat.controller.ts` | متطابق |
| `PUT` | `/finance/zakat/${id}` | `finance/zakat.controller.ts` | متطابق |
| `POST` | `/finance/zakat/${id}/pay` | `finance/zakat.controller.ts` | متطابق |
| `POST` | `/finance/zakat/calculate` | `finance/zakat.controller.ts` | متطابق |

### `chat`
- **عدد الصفحات**: 1 — `ChatPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 13

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `POST` | `/chat/channels` | `chat/chat.controller.ts` | متطابق |
| `POST` | `/chat/channels/${channelId}/join` | `chat/chat.controller.ts` | متطابق |
| `POST` | `/chat/channels/${channelId}/leave` | `chat/chat.controller.ts` | متطابق |
| `GET` | `/chat/channels/public` | `chat/chat.controller.ts` | متطابق |
| `GET` | `/chat/conversations` | `chat/chat.controller.ts` | متطابق |
| `GET` | `/chat/conversations/${conversationId}/messages` | `chat/chat.controller.ts` | متطابق |
| `POST` | `/chat/conversations/${conversationId}/messages` | `chat/chat.controller.ts` | متطابق |
| `POST` | `/chat/conversations/${conversationId}/read` | `chat/chat.controller.ts` | متطابق |
| `POST` | `/chat/conversations/dm` | `chat/chat.controller.ts` | متطابق |
| `DELETE` | `/chat/messages/${messageId}` | `chat/chat.controller.ts` | متطابق |
| `PATCH` | `/chat/messages/${messageId}` | `chat/chat.controller.ts` | متطابق |
| `GET` | `/chat/presence` | `chat/chat.controller.ts` | متطابق |
| `PATCH` | `/chat/presence` | `chat/chat.controller.ts` | متطابق |

### `companies`
- **عدد الصفحات**: 4 — `CompanySettingsPage.tsx`، `PricingPage.tsx`، `RolesPermissionsPage.tsx`، `TeamMembersPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 21

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/auth/invitation/${encodeURIComponent(token)}` | `auth/auth.controller.ts` | متطابق |
| `POST` | `/branches` | `branches/branches.controller.ts` | متطابق |
| `DELETE` | `/branches/${id}` | `branches/branches.controller.ts` | متطابق |
| `GET` | `/branches/${id}` | `branches/branches.controller.ts` | متطابق |
| `PUT` | `/branches/${id}` | `branches/branches.controller.ts` | متطابق |
| `GET` | `/branches/company/${companyId}` | `branches/branches.controller.ts` | متطابق |
| `GET` | `/companies` | `companies/companies.controller.ts` | متطابق |
| `POST` | `/companies` | `companies/companies.controller.ts` | متطابق |
| `DELETE` | `/companies/${id}` | `companies/companies.controller.ts` | متطابق |
| `GET` | `/companies/${id}` | `companies/companies.controller.ts` | متطابق |
| `PUT` | `/companies/${id}` | `companies/companies.controller.ts` | متطابق |
| `DELETE` | `/companies/${companyId}/invitations` | `companies/invitations.controller.ts` | متطابق |
| `GET` | `/companies/${companyId}/invitations` | `companies/invitations.controller.ts` | متطابق |
| `POST` | `/companies/${companyId}/invitations` | `companies/invitations.controller.ts` | متطابق |
| `DELETE` | `/companies/${companyId}/invitations/${token}` | `companies/invitations.controller.ts` | متطابق |
| `GET` | `/companies/${id}/memberships` | `companies/companies.controller.ts` | متطابق |
| `GET` | `/platform/companies` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/pricing` | `companies/pricing.controller.ts` | متطابق |
| `POST` | `/pricing` | `companies/pricing.controller.ts` | متطابق |
| `DELETE` | `/pricing/${id}` | `companies/pricing.controller.ts` | متطابق |
| `PUT` | `/pricing/${id}` | `companies/pricing.controller.ts` | متطابق |

### `crm`
- **عدد الصفحات**: 15 — `ClientReportsPage.tsx`، `ContactDetailPage.tsx`، `ContactsListPage.tsx`، `ContractPage.tsx`، `CrmDashboardPage.tsx`، `CrmPlaceholderPage.tsx`، `CrmReportsPage.tsx`، `CrmTasksPage.tsx`، `CustomerOperationsDashboard.tsx`، `DealDetailPage.tsx`، `DealsPipelinePage.tsx`، `LeadDetailPage.tsx`، `LeadsListPage.tsx`، `PublicClientReportPage.tsx`، `QuotationPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 70

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/crm/activities` | `crm/activities.controller.ts` | متطابق |
| `POST` | `/crm/activities` | `crm/activities.controller.ts` | متطابق |
| `DELETE` | `/crm/activities/${id}` | `crm/activities.controller.ts` | متطابق |
| `GET` | `/crm/activities/${id}` | `crm/activities.controller.ts` | متطابق |
| `PATCH` | `/crm/activities/${id}` | `crm/activities.controller.ts` | متطابق |
| `GET` | `/crm/attachments` | `crm/attachments.controller.ts` | متطابق |
| `POST` | `/crm/attachments` | `crm/attachments.controller.ts` | متطابق |
| `DELETE` | `/crm/attachments/${id}` | `crm/attachments.controller.ts` | متطابق |
| `GET` | `/crm/attachments/${id}` | `crm/attachments.controller.ts` | متطابق |
| `PUT` | `/crm/attachments/${id}` | `crm/attachments.controller.ts` | متطابق |
| `GET` | `/crm/attachments/${id}/content` | `crm/attachments.controller.ts` | متطابق |
| `POST` | `/crm/attachments/upload` | `crm/attachments.controller.ts` | متطابق |
| `GET` | `/crm/client-reports` | `crm/client-reports.controller.ts` | متطابق |
| `POST` | `/crm/client-reports` | `crm/client-reports.controller.ts` | متطابق |
| `DELETE` | `/crm/client-reports/${id}` | `crm/client-reports.controller.ts` | متطابق |
| `GET` | `/crm/client-reports/${id}` | `crm/client-reports.controller.ts` | متطابق |
| `PUT` | `/crm/client-reports/${id}` | `crm/client-reports.controller.ts` | متطابق |
| `POST` | `/crm/client-reports/${id}/approve` | `crm/client-reports.controller.ts` | متطابق |
| `POST` | `/crm/client-reports/${id}/revoke` | `crm/client-reports.controller.ts` | متطابق |
| `POST` | `/crm/client-reports/${id}/share` | `crm/client-reports.controller.ts` | متطابق |
| `GET` | `/crm/contact-classifications` | `crm/contact-classifications.controller.ts` | متطابق |
| `POST` | `/crm/contact-classifications` | `crm/contact-classifications.controller.ts` | متطابق |
| `DELETE` | `/crm/contact-classifications/${id}` | `crm/contact-classifications.controller.ts` | متطابق |
| `PUT` | `/crm/contact-classifications/${id}` | `crm/contact-classifications.controller.ts` | متطابق |
| `GET` | `/crm/contracts` | `crm/contracts.controller.ts` | متطابق |
| `POST` | `/crm/contracts` | `crm/contracts.controller.ts` | متطابق |
| `DELETE` | `/crm/contracts/${id}` | `crm/contracts.controller.ts` | متطابق |
| `GET` | `/crm/contracts/${id}` | `crm/contracts.controller.ts` | متطابق |
| `PUT` | `/crm/contracts/${id}` | `crm/contracts.controller.ts` | متطابق |
| `GET` | `/crm/customers` | `crm/customers.controller.ts` | متطابق |
| `POST` | `/crm/customers` | `crm/customers.controller.ts` | متطابق |
| `DELETE` | `/crm/customers/${id}` | `crm/customers.controller.ts` | متطابق |
| `GET` | `/crm/customers/${id}` | `crm/customers.controller.ts` | متطابق |
| `PUT` | `/crm/customers/${id}` | `crm/customers.controller.ts` | متطابق |
| `GET` | `/crm/deals` | `crm/deals.controller.ts` | متطابق |
| `POST` | `/crm/deals` | `crm/deals.controller.ts` | متطابق |
| `DELETE` | `/crm/deals/${id}` | `crm/deals.controller.ts` | متطابق |
| `GET` | `/crm/deals/${id}` | `crm/deals.controller.ts` | متطابق |
| `PATCH` | `/crm/deals/${id}` | `crm/deals.controller.ts` | متطابق |
| `GET` | `/crm/leads` | `crm/leads.controller.ts` | متطابق |
| `POST` | `/crm/leads` | `crm/leads.controller.ts` | متطابق |
| `DELETE` | `/crm/leads/${id}` | `crm/leads.controller.ts` | متطابق |
| `GET` | `/crm/leads/${id}` | `crm/leads.controller.ts` | متطابق |
| `PUT` | `/crm/leads/${id}` | `crm/leads.controller.ts` | متطابق |
| `POST` | `/crm/leads/${id}/convert` | `crm/leads.controller.ts` | متطابق |
| `GET` | `/crm/notes` | `crm/notes.controller.ts` | متطابق |
| `POST` | `/crm/notes` | `crm/notes.controller.ts` | متطابق |
| `DELETE` | `/crm/notes/${id}` | `crm/notes.controller.ts` | متطابق |
| `GET` | `/crm/notes/${id}` | `crm/notes.controller.ts` | متطابق |
| `PUT` | `/crm/notes/${id}` | `crm/notes.controller.ts` | متطابق |
| `GET` | `/crm/notifications` | `crm/notifications.controller.ts` | متطابق |
| `POST` | `/crm/notifications` | `crm/notifications.controller.ts` | متطابق |
| `DELETE` | `/crm/notifications/${id}` | `crm/notifications.controller.ts` | متطابق |
| `GET` | `/crm/notifications/${id}` | `crm/notifications.controller.ts` | متطابق |
| `PATCH` | `/crm/notifications/${id}/read` | `crm/notifications.controller.ts` | متطابق |
| `GET` | `/crm/notifications/admins` | `crm/notifications.controller.ts` | متطابق |
| `POST` | `/crm/notifications/mark-all-read` | `crm/notifications.controller.ts` | متطابق |
| `GET` | `/crm/notifications/unread-count` | `crm/notifications.controller.ts` | متطابق |
| `GET` | `/crm/notifications/user-info` | `crm/notifications.controller.ts` | متطابق |
| `GET` | `/crm/public/client-reports/${token}` | `crm/client-reports.controller.ts` | متطابق |
| `GET` | `/crm/quotations` | `crm/quotations.controller.ts` | متطابق |
| `POST` | `/crm/quotations` | `crm/quotations.controller.ts` | متطابق |
| `DELETE` | `/crm/quotations/${id}` | `crm/quotations.controller.ts` | متطابق |
| `GET` | `/crm/quotations/${id}` | `crm/quotations.controller.ts` | متطابق |
| `PUT` | `/crm/quotations/${id}` | `crm/quotations.controller.ts` | متطابق |
| `GET` | `/crm/tasks` | `crm/crm-tasks.controller.ts` | متطابق |
| `POST` | `/crm/tasks` | `crm/crm-tasks.controller.ts` | متطابق |
| `DELETE` | `/crm/tasks/${id}` | `crm/crm-tasks.controller.ts` | متطابق |
| `GET` | `/crm/tasks/${id}` | `crm/crm-tasks.controller.ts` | متطابق |
| `PUT` | `/crm/tasks/${id}` | `crm/crm-tasks.controller.ts` | متطابق |

### `custom-modules`
- **عدد الصفحات**: 6 — `ModuleConfigEditorPage.tsx`، `ModuleConfigListPage.tsx`، `ModuleRecordDetailPage.tsx`، `ModuleRecordFormPage.tsx`، `ModuleRecordsListPage.tsx`، `ModulesWorkspacePage.tsx`
- **عدد الـ Endpoints المستخدمة**: 5

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/custom-modules/${moduleKey}/records` | `custom-modules/custom-modules.controller.ts` | متطابق |
| `POST` | `/custom-modules/${moduleKey}/records` | `custom-modules/custom-modules.controller.ts` | متطابق |
| `PATCH` | `/custom-modules/${moduleKey}/records/${id}` | `custom-modules/custom-modules.controller.ts` | متطابق |
| `GET` | `/custom-modules/definitions` | `custom-modules/custom-modules.controller.ts` | متطابق |
| `PUT` | `/custom-modules/definitions` | `custom-modules/custom-modules.controller.ts` | متطابق |

### `entitlements`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 1

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/me/entitlements` | `entitlements/me-entitlements.controller.ts` | متطابق |

### `facilities`
- **عدد الصفحات**: 10 — `AssetDetailPage.tsx`، `AssetsListPage.tsx`، `FacilitiesDashboardPage.tsx`، `FacilitiesListPage.tsx`، `FacilityDetailPage.tsx`، `ReportsPage.tsx`، `SchedulesPage.tsx`، `VendorsPage.tsx`، `WorkOrderDetailPage.tsx`، `WorkOrdersListPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 13

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/facilities` | `facilities/facilities.controller.ts` | متطابق |
| `POST` | `/facilities` | `facilities/facilities.controller.ts` | متطابق |
| `GET` | `/facilities/${id}` | `facilities/facilities.controller.ts` | متطابق |
| `PATCH` | `/facilities/${id}` | `facilities/facilities.controller.ts` | متطابق |
| `GET` | `/facilities/assets` | `facilities/facilities.controller.ts` | متطابق |
| `POST` | `/facilities/assets` | `facilities/facilities.controller.ts` | متطابق |
| `GET` | `/facilities/schedules` | `facilities/facilities.controller.ts` | متطابق |
| `POST` | `/facilities/schedules` | `facilities/facilities.controller.ts` | متطابق |
| `GET` | `/facilities/vendors` | `facilities/facilities.controller.ts` | متطابق |
| `POST` | `/facilities/vendors` | `facilities/facilities.controller.ts` | متطابق |
| `GET` | `/facilities/work-orders` | `facilities/facilities.controller.ts` | متطابق |
| `POST` | `/facilities/work-orders` | `facilities/facilities.controller.ts` | متطابق |
| `POST` | `/facilities/work-orders/${id}/transition` | `facilities/facilities.controller.ts` | متطابق |

### `marketing`
- **عدد الصفحات**: 2 — `home-page.tsx`، `landing-page.tsx`
- **عدد الـ Endpoints المستخدمة**: 0

### `meetings`
- **عدد الصفحات**: 1 — `MeetingsPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 6

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/meetings` | `meetings/meetings.controller.ts` | متطابق |
| `POST` | `/meetings` | `meetings/meetings.controller.ts` | متطابق |
| `DELETE` | `/meetings/${id}` | `meetings/meetings.controller.ts` | متطابق |
| `GET` | `/meetings/${id}` | `meetings/meetings.controller.ts` | متطابق |
| `PATCH` | `/meetings/${id}` | `meetings/meetings.controller.ts` | متطابق |
| `POST` | `/meetings/${id}/reminded` | `meetings/meetings.controller.ts` | متطابق |

### `notifications`
- **عدد الصفحات**: 1 — `NotificationsPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 7

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/notifications` | `notifications/notifications.controller.ts` | متطابق |
| `POST` | `/notifications` | `notifications/notifications.controller.ts` | متطابق |
| `PATCH` | `/notifications/${id}/read` | `notifications/notifications.controller.ts` | متطابق |
| `GET` | `/notifications/preferences` | `notifications/notifications.controller.ts` | متطابق |
| `PATCH` | `/notifications/preferences` | `notifications/notifications.controller.ts` | متطابق |
| `POST` | `/notifications/read-all` | `notifications/notifications.controller.ts` | متطابق |
| `GET` | `/notifications/unread-count` | `notifications/notifications.controller.ts` | متطابق |

### `people`
- **عدد الصفحات**: 13 — `ApprovalsPage.tsx`، `AttendanceSettingsPage.tsx`، `DailyReportsPage.tsx`، `DeductionCasesPage.tsx`، `EmployeeProfilePage.tsx`، `HrSettingsHubPage.tsx`، `LatenessPoliciesPage.tsx`، `LatenessReportPage.tsx`، `LeaveTrackerPage.tsx`، `PeopleDashboardPage.tsx`، `PerformancePage.tsx`، `TimesheetsPage.tsx`، `WorkSchedulesPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 71

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/daily-reports` | `hr/hr-compat.controller.ts` | متطابق |
| `POST` | `/daily-reports` | `hr/hr-compat.controller.ts` | متطابق |
| `PUT` | `/daily-reports/${id}/review` | غير مطابق | مراجعة |
| `GET` | `/daily-reports/attendance/${attendanceId}` | `hr/hr-compat.controller.ts` | متطابق |
| `POST` | `/daily-reports/today/completed-task` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/attendance` | `hr/attendance.controller.ts` | متطابق |
| `GET` | `/hr/attendance-late-policies` | `hr/attendance-late-policies.controller.ts` | متطابق |
| `POST` | `/hr/attendance-late-policies` | `hr/attendance-late-policies.controller.ts` | متطابق |
| `DELETE` | `/hr/attendance-late-policies/${id}` | `hr/attendance-late-policies.controller.ts` | متطابق |
| `GET` | `/hr/attendance-late-policies/${id}` | `hr/attendance-late-policies.controller.ts` | متطابق |
| `PUT` | `/hr/attendance-late-policies/${id}` | `hr/attendance-late-policies.controller.ts` | متطابق |
| `GET` | `/hr/attendance/${id}` | `hr/attendance.controller.ts` | متطابق |
| `POST` | `/hr/attendance/break` | `hr/attendance.controller.ts` | متطابق |
| `POST` | `/hr/attendance/check-in` | `hr/attendance.controller.ts` | متطابق |
| `POST` | `/hr/attendance/check-out` | `hr/attendance.controller.ts` | متطابق |
| `GET` | `/hr/attendance/current` | `hr/attendance.controller.ts` | متطابق |
| `GET` | `/hr/attendance/notification-preferences` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `PATCH` | `/hr/attendance/notification-preferences` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `GET` | `/hr/attendance/notifications` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `POST` | `/hr/attendance/notifications` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `DELETE` | `/hr/attendance/notifications/${id}` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `GET` | `/hr/attendance/notifications/${id}` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `PATCH` | `/hr/attendance/notifications/${id}/read` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `POST` | `/hr/attendance/notifications/bulk` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `POST` | `/hr/attendance/notifications/mark-all-read` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `GET` | `/hr/attendance/notifications/unread-count` | `hr/attendance-notifications-compat.controller.ts` | متطابق |
| `GET` | `/hr/deduction-cases` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/deduction-cases/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `PATCH` | `/hr/deduction-cases/${id}/status` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/employees` | `hr/employees.controller.ts` | متطابق |
| `POST` | `/hr/employees` | `hr/employees.controller.ts` | متطابق |
| `DELETE` | `/hr/employees/${encodeURIComponent(employeeId)}` | `hr/employees.controller.ts` | متطابق |
| `GET` | `/hr/employees/${encodeURIComponent(employeeId)}` | `hr/employees.controller.ts` | متطابق |
| `PUT` | `/hr/employees/${encodeURIComponent(employeeId)}` | `hr/employees.controller.ts` | متطابق |
| `GET` | `/hr/employees/${employeeId}/work-config` | `hr/work-locations.controller.ts` | متطابق |
| `PUT` | `/hr/employees/${employeeId}/work-config` | `hr/work-locations.controller.ts` | متطابق |
| `GET` | `/hr/employees/check-email` | `hr/employees.controller.ts` | متطابق |
| `GET` | `/hr/lateness-policies` | `hr/hr-compat.controller.ts` | متطابق |
| `POST` | `/hr/lateness-policies` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/lateness-policies/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `PUT` | `/hr/lateness-policies/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/leave-balances` | `hr/leave-balances.controller.ts` | متطابق |
| `POST` | `/hr/leave-balances` | `hr/leave-balances.controller.ts` | متطابق |
| `DELETE` | `/hr/leave-balances/${id}` | `hr/leave-balances.controller.ts` | متطابق |
| `GET` | `/hr/leave-balances/${id}` | `hr/leave-balances.controller.ts` | متطابق |
| `PUT` | `/hr/leave-balances/${id}` | `hr/leave-balances.controller.ts` | متطابق |
| `GET` | `/hr/leave-requests` | `hr/leave-requests.controller.ts` | متطابق |
| `POST` | `/hr/leave-requests` | `hr/leave-requests.controller.ts` | متطابق |
| `GET` | `/hr/leave-requests/${id}` | `hr/leave-requests.controller.ts` | متطابق |
| `PUT` | `/hr/leave-requests/${id}` | `hr/leave-requests.controller.ts` | متطابق |
| `GET` | `/hr/schedule-assignments` | `hr/hr-compat.controller.ts` | متطابق |
| `POST` | `/hr/schedule-assignments` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/schedule-assignments/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `PUT` | `/hr/schedule-assignments/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/schedule-templates` | `hr/hr-compat.controller.ts` | متطابق |
| `POST` | `/hr/schedule-templates` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/schedule-templates/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `PUT` | `/hr/schedule-templates/${id}` | `hr/hr-compat.controller.ts` | متطابق |
| `GET` | `/hr/work-locations` | `hr/work-locations.controller.ts` | متطابق |
| `POST` | `/hr/work-locations` | `hr/work-locations.controller.ts` | متطابق |
| `DELETE` | `/hr/work-locations/${id}` | `hr/work-locations.controller.ts` | متطابق |
| `GET` | `/hr/work-locations/${id}` | `hr/work-locations.controller.ts` | متطابق |
| `PUT` | `/hr/work-locations/${id}` | `hr/work-locations.controller.ts` | متطابق |
| `GET` | `/hr/work-locations/${id}/employees` | `hr/work-locations.controller.ts` | متطابق |
| `DELETE` | `/hr/work-locations/${id}/employees/${employeeId}` | `hr/work-locations.controller.ts` | متطابق |
| `POST` | `/hr/work-locations/${id}/employees/${employeeId}` | `hr/work-locations.controller.ts` | متطابق |
| `GET` | `/performance-cycles` | `hr/performance-cycles.controller.ts` | متطابق |
| `POST` | `/performance-cycles` | `hr/performance-cycles.controller.ts` | متطابق |
| `GET` | `/performance-cycles/${cycleId}/appraisals` | `hr/performance-cycles.controller.ts` | متطابق |
| `PUT` | `/performance-cycles/${cycleId}/appraisals/${employeeId}` | `hr/performance-cycles.controller.ts` | متطابق |
| `GET` | `/performance-cycles/me/appraisals` | `hr/performance-cycles.controller.ts` | متطابق |

### `platform`
- **عدد الصفحات**: 20 — `audit-page.tsx`، `companies-page.tsx`، `company-detail-page.tsx`، `company-modules-page.tsx`، `health-page.tsx`، `impersonation-page.tsx`، `invoices-page.tsx`، `jobs-page.tsx`، `modules-page.tsx`، `notifications-page.tsx`، `onboarding-page.tsx`، `overrides-page.tsx`، `plans-page.tsx`، `roles-page.tsx`، `sessions-page.tsx`، `staff-page.tsx`، `subscriptions-page.tsx`، `trials-page.tsx`، `usage-page.tsx`، `users-page.tsx`
- **عدد الـ Endpoints المستخدمة**: 52

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/platform/analytics` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/audit` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/companies` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/companies` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/companies/${id}` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/companies/${companyId}/modules` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/companies/${companyId}/overrides` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/companies/${companyId}/plan` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/companies/${companyId}/status` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/companies/${companyId}/usage` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/company-modules/${companyId}` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/company-modules/${companyId}/${moduleKey}/disable` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/company-modules/${companyId}/${moduleKey}/enable` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/health` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/impersonation` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/impersonation` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/impersonation/${id}/stop` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/invoices` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/jobs` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/jobs/${jobId}/enable` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/jobs/${jobId}/run` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/jobs/runs` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/modules` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/modules` | `platform/platform.controller.ts` | متطابق |
| `DELETE` | `/platform/modules/${id}` | `platform/platform.controller.ts` | متطابق |
| `PUT` | `/platform/modules/${id}` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/notifications` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/notifications` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/notifications/${id}/read` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/notifications/read-all` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/onboarding` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/overrides` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/overrides` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/plans` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/plans` | `platform/platform.controller.ts` | متطابق |
| `DELETE` | `/platform/plans/${id}` | `platform/platform.controller.ts` | متطابق |
| `PUT` | `/platform/plans/${id}` | `platform/platform.controller.ts` | متطابق |
| `DELETE` | `/platform/plans/${planId}/entitlements/${moduleKey}` | `platform/platform.controller.ts` | متطابق |
| `POST` | `/platform/plans/${planId}/entitlements/${moduleKey}` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/roles` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/sessions` | `platform/platform.controller.ts` | متطابق |
| `DELETE` | `/platform/sessions/${id}` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/staff` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/staff/${id}/role` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/staff/${id}/status` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/subscriptions` | `platform/platform.controller.ts` | متطابق |
| `PUT` | `/platform/subscriptions/${companyId}` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/trials` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/usage` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/platform/users` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/users/${userId}/role` | `platform/platform.controller.ts` | متطابق |
| `PATCH` | `/platform/users/${userId}/status` | `platform/platform.controller.ts` | متطابق |

### `portals`
- **عدد الصفحات**: 1 — `PortalPickerPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 0

### `projects`
- **عدد الصفحات**: 3 — `ProjectDetailPage.tsx`، `ProjectSettingsPage.tsx`، `ProjectsListPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 14

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/projects` | `projects/projects.controller.ts` | متطابق |
| `POST` | `/projects` | `projects/projects.controller.ts` | متطابق |
| `DELETE` | `/projects/${id}` | `projects/projects.controller.ts` | متطابق |
| `GET` | `/projects/${id}` | `projects/projects.controller.ts` | متطابق |
| `PUT` | `/projects/${id}` | `projects/projects.controller.ts` | متطابق |
| `GET` | `/projects/${id}/members` | `projects/projects.controller.ts` | متطابق |
| `POST` | `/projects/${id}/members` | `projects/projects.controller.ts` | متطابق |
| `DELETE` | `/projects/${id}/members/${userId}` | `projects/projects.controller.ts` | متطابق |
| `GET` | `/projects/${id}/milestones` | `projects/projects.controller.ts` | متطابق |
| `POST` | `/projects/${id}/milestones` | `projects/projects.controller.ts` | متطابق |
| `DELETE` | `/projects/${id}/milestones/${milestoneId}` | `projects/projects.controller.ts` | متطابق |
| `PUT` | `/projects/${id}/milestones/${milestoneId}` | `projects/projects.controller.ts` | متطابق |
| `GET` | `/projects/${id}/stats` | `projects/projects.controller.ts` | متطابق |
| `GET` | `/projects/${id}/tasks` | `projects/projects.controller.ts` | متطابق |

### `real-estate`
- **عدد الصفحات**: 12 — `DepositsListPage.tsx`، `ExpensesListPage.tsx`، `InspectionsListPage.tsx`، `LeaseDetailPage.tsx`، `LeasesListPage.tsx`، `PropertiesListPage.tsx`، `PropertyDetailPage.tsx`، `RemDashboardPage.tsx`، `RemReportsPage.tsx`، `RentCollectionsPage.tsx`، `UnitDetailPage.tsx`، `UnitsListPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 20

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/real-estate/buildings` | `real-estate/projects/projects.controller.ts` | متطابق |
| `POST` | `/real-estate/buildings` | `real-estate/projects/projects.controller.ts` | متطابق |
| `GET` | `/real-estate/deposits` | `real-estate/collection/collection.controller.ts` | متطابق |
| `GET` | `/real-estate/expenses` | `real-estate/real-estate.controller.ts` | متطابق |
| `POST` | `/real-estate/expenses` | `real-estate/real-estate.controller.ts` | متطابق |
| `POST` | `/real-estate/expenses/${id}/approve` | `real-estate/real-estate.controller.ts` | متطابق |
| `GET` | `/real-estate/inspections` | `real-estate/leasing/leases.controller.ts` | متطابق |
| `POST` | `/real-estate/inspections` | `real-estate/leasing/leases.controller.ts` | متطابق |
| `GET` | `/real-estate/leases` | `real-estate/leasing/leases.controller.ts` | متطابق |
| `POST` | `/real-estate/leases` | `real-estate/leasing/leases.controller.ts` | متطابق |
| `POST` | `/real-estate/leases/${id}/activate` | `real-estate/leasing/leases.controller.ts` | متطابق |
| `GET` | `/real-estate/ownerships` | `real-estate/real-estate.controller.ts` | متطابق |
| `POST` | `/real-estate/ownerships` | `real-estate/real-estate.controller.ts` | متطابق |
| `POST` | `/real-estate/payments` | `real-estate/collection/collection.controller.ts` | متطابق |
| `GET` | `/real-estate/properties` | `real-estate/real-estate.controller.ts` | متطابق |
| `POST` | `/real-estate/properties` | `real-estate/real-estate.controller.ts` | متطابق |
| `GET` | `/real-estate/properties/${id}` | `real-estate/real-estate.controller.ts` | متطابق |
| `PATCH` | `/real-estate/properties/${id}` | `real-estate/real-estate.controller.ts` | متطابق |
| `GET` | `/real-estate/units` | `real-estate/units/units.controller.ts` | متطابق |
| `POST` | `/real-estate/units` | `real-estate/units/units.controller.ts` | متطابق |

### `reports`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 2

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/reports/daily` | `reports/reports.controller.ts` | متطابق |
| `GET` | `/reports/performance` | `reports/reports.controller.ts` | متطابق |

### `school`
- **عدد الصفحات**: 9 — `AcademicYearsPage.tsx`، `AttendancePage.tsx`، `GradesPage.tsx`، `GuardiansPage.tsx`، `SchoolDashboardPage.tsx`، `SectionsPage.tsx`، `StudentsPage.tsx`، `SubjectsPage.tsx`، `TermsPage.tsx`
- **عدد الـ Endpoints المستخدمة**: 0

### `search`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 1

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/search` | `search/search.controller.ts` | متطابق |

### `settings`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 3

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/settings/company` | `settings/settings.controller.ts` | متطابق |
| `POST` | `/settings/company` | `settings/settings.controller.ts` | متطابق |
| `GET` | `/settings/user` | `settings/settings.controller.ts` | متطابق |

### `storage`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 3

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `DELETE` | `/storage/download` | `storage/storage.controller.ts` | متطابق |
| `GET` | `/storage/download` | `storage/storage.controller.ts` | متطابق |
| `POST` | `/storage/upload` | `storage/storage.controller.ts` | متطابق |

### `support`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 1

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `POST` | `/support/escalate` | `support/support.controller.ts` | متطابق |

### `tasks`
- **عدد الصفحات**: 6 — `TaskDailyReportsPage.tsx`، `sprints-page.tsx`، `task-create-page.tsx`، `task-detail-page.tsx`، `tasks-dashboard-page.tsx`، `tasks-workspace-page.tsx`
- **عدد الـ Endpoints المستخدمة**: 23

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `POST` | `/crm/contracts/${contractId}/convert-to-task` | `tasks/tasks-compat.controller.ts` | متطابق |
| `GET` | `/sprints` | `tasks/sprints.controller.ts` | متطابق |
| `POST` | `/sprints` | `tasks/sprints.controller.ts` | متطابق |
| `DELETE` | `/sprints/${id}` | `tasks/tasks-compat.controller.ts` | متطابق |
| `GET` | `/sprints/${id}` | `tasks/tasks-compat.controller.ts` | متطابق |
| `PUT` | `/sprints/${id}` | `tasks/sprints.controller.ts` | متطابق |
| `GET` | `/tasks` | `tasks/tasks.controller.ts` | متطابق |
| `POST` | `/tasks` | `tasks/tasks.controller.ts` | متطابق |
| `DELETE` | `/tasks/${id}` | `tasks/tasks.controller.ts` | متطابق |
| `GET` | `/tasks/${id}` | `tasks/tasks.controller.ts` | متطابق |
| `PUT` | `/tasks/${id}` | `tasks/tasks.controller.ts` | متطابق |
| `POST` | `/tasks/${taskId}/attachments` | `tasks/task-attachments.controller.ts` | متطابق |
| `GET` | `/tasks/${taskId}/comments` | `tasks/comments.controller.ts` | متطابق |
| `POST` | `/tasks/${taskId}/comments` | `tasks/comments.controller.ts` | متطابق |
| `POST` | `/tasks/${taskId}/smart-assign` | `tasks/tasks-compat.controller.ts` | متطابق |
| `GET` | `/tasks/${parentId}/subtasks` | `tasks/tasks-compat.controller.ts` | متطابق |
| `POST` | `/tasks/${parentId}/subtasks` | `tasks/tasks-compat.controller.ts` | متطابق |
| `GET` | `/tasks/${taskId}/time-logs` | `tasks/tasks-compat.controller.ts` | متطابق |
| `POST` | `/tasks/${taskId}/time-logs` | `tasks/tasks.controller.ts` | متطابق |
| `DELETE` | `/tasks/comments/${commentId}` | `tasks/comments.controller.ts` | متطابق |
| `PUT` | `/tasks/comments/${commentId}` | `tasks/comments.controller.ts` | متطابق |
| `DELETE` | `/tasks/time-logs/${timeLogId}` | `tasks/tasks-compat.controller.ts` | متطابق |
| `PUT` | `/tasks/time-logs/${timeLogId}` | `tasks/tasks-compat.controller.ts` | متطابق |

### `users`
- **عدد الصفحات**: 0
- **عدد الـ Endpoints المستخدمة**: 9

| Method | Endpoint (Frontend) | Backend Controller | الحالة |
|---|---|---|---|
| `GET` | `/platform/users` | `platform/platform.controller.ts` | متطابق |
| `GET` | `/users` | `users/users.controller.ts` | متطابق |
| `DELETE` | `/users/${id}` | `users/users.controller.ts` | متطابق |
| `GET` | `/users/${id}` | `users/users.controller.ts` | متطابق |
| `PATCH` | `/users/${id}/custom-permissions` | `users/users.controller.ts` | متطابق |
| `PATCH` | `/users/${id}/portal-access` | `users/users.controller.ts` | متطابق |
| `PATCH` | `/users/${id}/role` | `users/users.controller.ts` | متطابق |
| `PATCH` | `/users/${id}/status` | `users/users.controller.ts` | متطابق |
| `DELETE` | `/users/by-email/${email}` | `users/users.controller.ts` | متطابق |
