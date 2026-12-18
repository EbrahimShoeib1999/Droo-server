# تقدم شغل منصة الموديولات — Droo

**الفرع:** feat/module-platform (Droo-server + New-Droo) · **مفيش merge ولا deploy**
_آخر تحديث: ١٨ ديسمبر ٢٠٢٦ — ١:٥٥ ص_

## الحالة

| المرحلة | DB | API | Frontend | Permissions | Tests | Status |
|---|---|---|---|---|---|---|
| Phase 0 — تدقيق وأساس | — | — | — | — | baseline مقاس | **خلص** (docs/module-platform/AUDIT.md) |
| Phase 1 — محرك الموديولات | ⬜ | 🟡 موجود جزئيًا | ⬜ | 🟡 guard موجود | 🟡 | **التالي** |
| Phase 2 — منصة الأدمن (wizard) | ⬜ | 🟡 ٥٧ endpoint | 🟡 ٢٠ صفحة، مفيش wizard | ⬜ | ⬜ | متأخر |
| Phase 3 — أساس تطبيق المستأجر | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | متأخر |
| Phase 4 — عقارات | 🟡 جزئي | 🟡 جزئي | 🟡 جزئي | ⬜ | ⬜ | متأخر |
| Phase 5 — تسويق | 🟡 جزئي | 🟡 جزئي | 🟡 جزئي | ⬜ | ⬜ | متأخر |
| Phase 6 — كافيه/مطعم | ⬜ | ⬜ | 🟡 شاشات بلا باك | ⬜ | ⬜ | متأخر |

## خلص

| البند | الدليل | التاريخ |
|---|---|---|
| ستاك محلي حقيقي: Postgres 19 على 5433، قاعدة من ٣٢ migration = ١٤٤ جدول + seeds | prisma migrate deploy ثم health ٢٠٠ وlogin ٢٠٠ بـdemo.owner@droo.local | ١٨/١٢ |
| بناء الباك | npm run build = tsc + esm-check PASS | ١٨/١٢ |
| baseline الاختبارات | Node 24.9: ٣٣/٤٤ suite، ٤١١/٤٤٥ اختبار | ١٨/١٢ |
| baseline الفرونت | vite dev ٢٠٠ · vite build و tsc = OOM على ٢ جيجا | ١٨/١٢ |
| تدقيق كامل للباك والفرونت + الفجوات + schema مخطط | docs/module-platform/AUDIT.md | ١٨/١٢ |

## التالي بالترتيب

1. إصلاح الـ١١ suite الفاشلة → baseline أخضر قبل أي إضافة.
2. Phase 1: registry + IndustryTemplate + TenantModule lifecycle + TenantModuleAudit + onEnable hooks + كاش داخلي + تطبيق RequireModule على كل موديولات المستأجر.
3. Phase 2: wizard إنشاء المستأجر (٧ خطوات) + تبويب موديولات المستأجر + محرر قوالب الصناعات.
4. Phase 3: /me/entitlements + sidebar وراوتس من الـentitlements + صفحة الموديول غير المفعّل.
5. Phase 4 ثم 5 ثم 6.

## Blocked

- بناء/فحص أنواع الفرونت على ٢ جيجا (OOM). التحقق بـvite dev + Playwright.

## جرد الـ١١ suite الفاشلة (baseline، قبل أي شغل)

السبب الجذري واحد: mock drift — الكود اتطوّر وبيستخدم delegates/توقيعات جديدة والـmocks في الاختبارات قديمة. مفيش عيب منطق منتج.

| Suite | السبب |
|---|---|
| security/security.spec.ts | EmployeesService.findAll بياخد companyId + خيارات إضافية؛ التوقع القديم ناقص |
| crm/rbac-controllers.spec.ts | NotificationsController بيبعت خيارات pagination كـargument رابع |
| crm/notifications-security.spec.ts | prisma mock ناقص delegates: appNotification.findMany/count/create/findFirst/updateMany |
| finance/invoice-payments-audit.spec.ts | prisma mock ناقص payment.findFirst |
| finance/invoices-audit.spec.ts | prisma mock ناقص company.findUnique (resolveCompanyCurrency) |
| crm/quotations-approval.spec.ts + crm/contracts-approval.spec.ts | prisma mock ناقص company.findUnique |
| payroll/payroll.service.spec.ts | prisma mock ناقص company.findUnique |
| auth/auth.service.spec.ts | prisma mock ناقص user.update (lastLogin) |
| entitlements/provisioning.spec.ts | tx mock ناقص company.findUnique + delegates بتاعة seedCompanyAccounting |
| crm/crm-all.spec.ts | mock drift (نفس العائلة) |

الخطوة الجاية: إضافة الـdelegates الناقصة للـmocks بدون أي تخفيف لتحقق — الـassertions تفضل زي ما هي.

## تحديث ١٨/١٢ — ٢:٠١ ص

- **٨ من ١١ suite اتصلحت** (auth، provisioning، quotations، contracts، security، invoices-audit، invoice-payments-audit، rbac-controllers) — خضرا بدون تخفيف assertions.
- **فاضل ٣** وسبب كل واحد محدد:
  - `crm/notifications-security.spec.ts`: الموديل اتوحّد في `appNotification` (migration `20261217400000_one_notifications_table`) — الـrename اتعمل، بس الخدمة بقت ترجّع `{items,total}` مش مصفوفة، فالـ`toHaveLength` على الرد لازم يقرأ `.items`.
  - `payroll/payroll.service.spec.ts`: محتاج `company.findUnique` في mock التاني (post)، و`account.findFirst` لمسار الحساب غير EXPENSE.
  - `crm/crm-all.spec.ts`: mock drift — يتراجع بعد الاتنين.
- **مرفوع:** `docs/API-REALESTATE.md` معتمد + `docs/SPLIT.md` محدّث + فرع `feat/module-platform` على `New-Droo`.

## ١٨/١٢ — ٢:٠٦ ص · العقارات: الـschema كامل + قيود الداتابيز

**اتعمل ومرفوع:**
- ٢١ موديل جديد للعقارات: `RemProject`, `RemPhase`, `RemFloor`, `RemOwner`, `RemManagementAgreement`, `RemUnitOwnership`, `RemOwnerStatement`, `RemLead`, `RemViewing`, `RemOffer`, `RemReservation`, `RemSaleContract`, `RemInstallmentPlan`, `RemSaleInstallment`, `RemCommission`, `RemReceipt`, `RemLateFeePolicy`, `RemServiceCharge`, `RemMeter`, `RemMeterReading`, `RemMaintenanceRequest`.
- تعديلات additive على الموجود: `RemBuilding` (propertyId/projectId/phaseId — أب واحد)، `RemUnit` (projectId/phaseId + علاقات جديدة)، `RemLease`/`RemInspection`/`RemPayment` (propertyId وleaseId اختياريين + saleContractId).
- migration: `20261218000538_real_estate_module` + `rem_property_optional_on_lease_inspection`. القاعدة المحلية بقت **١٧٢ جدول**.
- **قيود على مستوى الداتابيز** (مش بس الخدمة): CHECK إن البناء له أب واحد، وثلاث partial unique indexes: عقد إيجار نشط واحد لكل وحدة، حجز نشط واحد لكل وحدة، عقد بيع حيّ واحد لكل وحدة.
- **إثبات فعلي:** إدخال عقدين نشطين لنفس الوحدة → `duplicate key value violates unique constraint "RemLease_one_active_per_unit"`.
- بناء الباك PASS بعد كل التغييرات.

## ١٨/١٢ — ٢:٠٩ ص · المرحلة أ خلصت (باستثناء بند واحد)

| البند | الحالة | الدليل |
|---|---|---|
| `CompanyModule` settings/limits/enabledAt/expiresAt | ✅ | migration `company_module_settings_limits_expiry` |
| `GET /me/entitlements` | ✅ | رد حقيقي: ١٤ موديول بـenabled/reason/settings/limits/expiresAt + الصلاحيات + حدود الخطة |
| أخطاء على مستوى الحقل | ✅ | `POST /auth/login` ببودي غلط → `{"message":"Validation failed","statusCode":400,"errors":{"email":["email must be an email"],"extraField":["property extraField should not exist"],"password":["password must be a string"]}}` |
| DTOs مشتركة للقوائم (`ListQueryDto` + `parseSort`) | ✅ | `src/common/dto/list-query.dto.ts` |
| `docs/DESIGN.md` | ✅ | ملزم لكل وكلاء الفرونت |
| baseline أخضر | 🟡 | **٤٢/٤٤ suite · ٤٤١/٤٤٥ اختبار**. الفاضل: `payroll.service.spec` (اختبارين: mock ناقص `payrollPayslip.groupBy`/`documentSequence`) و`crm-all` (اتصلح) |

## تسليم مطلوب (من إبراهيم، ١٨/١٢ — يتسجل وميتنسيش)

1. كل الشرائح مدموجة في `feat/module-platform` على **الريبوين** ومرفوعة على GitHub.
2. **نشر preview على Vercel من الفرع** — لينك تجربة. **ممنوع** لمس production alias أو قاعدة production.
3. الـpreview على قاعدة منفصلة (Neon branch مستقل أو قاعدة جديدة) — مش production.
4. نسختين كاملتين محفوظتين (أرشيف فرونت + أرشيف باك) بعيد عن الريبو.
5. الباك محتاج preview deployment كمان، مع الالتزام بحد ١٠٠ نشر/يوم.

**خطة مقترحة:** Neon branch للـpreview → prisma migrate deploy عليه → Vercel project للباك من الفرع (env: DATABASE_URL للفرع) → Vercel preview للفرونت بـVITE_API_URL → اختبار دخول حقيقي → أرشيف zip للريبوين.

## ١٨/١٢ — ٢:١٦ ص · S3 (المبيعات) مدموج

- patch S3 اتطبّق: `cedc5b2` — leads/viewings/offers/reservations (بانتهاء) / عقود بيع بجدول أقساط دقيق / تحصيل بعكس / عمولات.
- `SalesModule` مسجّل في `app.module.ts` (السطر اللي طلبه).
- **فجوات الـschema اتقفلت:** `RemReceipt.voidedAt/voidReason`، `RemCommission.contract` relation، `RemSaleInstallment.isDownPayment`.
- **قرار معتمد:** جدول الأقساط = إجمالي العقد، والمقدم أول صف (`isDownPayment=true`، تاريخه `plan.startDate`)، وبعده `installmentsCount` صف على الباقي. ده اللي يخلي «الجدول = الإجمالي» صحيح، والفرونت يبني عليه.
- **السويت الكامل: ٥٥/٥٥ suite · ٥٤٧/٥٤٧ اختبار PASS.**
- seed جديد: `prisma/seed-realestate.ts` — مستأجر تطوير (`cmp-demo-dev`: مشروع + ٢٠ وحدة + عقد بيع + ٢٤ قسط) ومستأجر إدارة أملاك (`cmp-demo-pm`: ٦ وحدات + عقدين إيجار + ١٢ قسط لكل + صيانة + خدمة). دخول: `dev.manager@droo.local` / `pm.manager@droo.local` بكلمة `Demo!Pass#2026`.

## ١٨/١٢ — ٢:١٩ ص · e2e حقيقي + مستندات التسليم

- **e2e العقارات على Postgres حقيقي: ٣/٣ PASS** (`test/real-estate.e2e-spec.ts`) — بوابة الموديول (A مسموح، B مرفوض 403)، دورة عقار→وحدة→عقد→تفعيل→دفعة، وidempotency (صف دفع واحد بعد إعادة الإرسال)، ورفض حقول غير معروفة.
- **e2e المبيعات: ١٥/١٥ PASS** (`test/real-estate-sales.e2e-spec.ts`) — منها: ٦ حجوزات متزامنة → واحد بس يفوز، ٦ عقود متزامنة → مشتري واحد، idempotency متزامن، جدول أقساط = إجمالي العقد، عكس دفعة مرحّلة بدل تعديلها، عزل مستأجر تاني.
- **إصلاحات e2e:** `test/helpers/e2e-harness.ts` (lowercase للبريد — اللوجين بيصغّر) و`test/real-estate.e2e-spec.ts` (supertest 7 شال `.set` من الجذر + payloads مطابقة للـDTOs الحالية).
- **مستندات التسليم:** `docs/STATUS.md` (تقرير بأرقام وأوامر) · `docs/PRODUCT.md` (شرح المنتج والورك فلو بلغة سوق) · `docs/PREVIEW.md` (خطة الـpreview) · قاعدة تباين AA في `docs/DESIGN.md`.
- `npm run seed:real-estate` بقى سكربت في `package.json`.
