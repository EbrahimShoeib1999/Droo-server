# PROGRESS — S7 وكالة التسويق (باك)

**الفرع:** `slice/agency` متفرّع من `feat/module-platform` · **المالك:** وكيل S7 · **المجلد:** `src/agency/**` + هذا الملف فقط.

## المسار الكامل المنفَّذ

leads → quotation → client → contract → project → tasks → content → client approval → invoice → payment، وفوقه: حملات (ميزانية/صرف/نتائج يدوية)، كالندر محتوى، موافقات بتعليقات وإصدارات، تتبع وقت، عبء الفريق، ريتينر متكرر، وربحية العميل/المشروع.

## إعادة الاستخدام (مبدأ «الموجود أولاً»)

| الحاجة | الموديل المستخدَم | ليه |
|---|---|---|
| leads / quotation / contract / client | `Lead`, `CrmQuotation`, `CrmContract`, `Customer` | موجودة في CRM ومغطّية للمرحلة؛ مفيش `MktQuotation`/`MktContract` جديدة (قرار معتمد من القائد) |
| التسليم | `Project`, `ProjectMember`, `DepartmentTask`, `TaskTimeLog` | مشاريع ومهام الشركة نفسها، مش نسخة تانية للوكالة |
| الفلوس | `Invoice`, `InvoiceItem`, `InvoicePayment` عبر `InvoicesService` | الترقيم والضريبة والـZATCA والقيود تفضل في finance |
| الحملات | `MktCampaign`, `MktExpense`, `MktDeliverable` + `MktCampaignResult` (جديد) | الموجود كان حملات/مصروفات/تسليمات، كمّلنا عليه |
| المحتوى والموافقات والوقت والريتينر | `MktContentItem`, `MktContentVersion`, `MktApproval`, `MktApprovalComment`, `MktTimeEntry`, `MktRetainer`, `MktRetainerRun` | schema القائد `a536ada` |

## الـAPI (كله تحت `/agency`، `@RequireModule("agency")` + `JwtAuthGuard` + `EntitlementGuard` + `PermissionsGuard`)

### الحملات — `AgencyController`
`GET /agency/campaigns` (صفحات + `q` + `sort` + `status` + `clientId` + `includeArchived`) · `POST /agency/campaigns` · `GET /agency/campaigns/:id` · `PATCH /agency/campaigns/:id` · `DELETE /agency/campaigns/:id` (أرشفة) · `POST /agency/campaigns/:id/transition` · `POST /agency/campaigns/:id/budget-revisions` · `POST /agency/campaigns/:id/budget-revisions/:revisionId/decision` · `GET|POST /agency/campaigns/:id/expenses` · `DELETE /agency/campaigns/:id/expenses/:expenseId` (إلغاء) · `GET|POST /agency/campaigns/:id/deliverables` · `PATCH|DELETE /agency/campaigns/:id/deliverables/:deliverableId` · `GET|POST /agency/campaigns/:id/results`.

### المحتوى والموافقات — `AgencyContentController`
`GET /agency/content` · `GET /agency/content/calendar` (مجمّع بالأيام) · `POST /agency/content` · `GET|PATCH|DELETE /agency/content/:id` · `POST /agency/content/:id/transition` · `GET|POST /agency/content/:id/versions` · `POST /agency/content/:id/approvals` · `GET /agency/approvals` · `GET /agency/approvals/:id` · `POST /agency/approvals/:id/decision` · `POST /agency/approvals/:id/comments`.

### الوقت — `AgencyTimeController`
`GET /agency/time-entries` · `GET /agency/time-entries/summary` · `POST /agency/time-entries` · `POST /agency/time-entries/start` · `POST /agency/time-entries/:id/stop` · `PATCH /agency/time-entries/:id`.

### الريتينر — `AgencyRetainersController`
`GET /agency/retainers` · `GET /agency/retainers/forecast` · `POST /agency/retainers` · `GET|PATCH /agency/retainers/:id` · `GET /agency/retainers/:id/runs` · `POST /agency/retainers/:id/generate` · `POST /agency/retainers/runs/:runId/paid` · `DELETE /agency/retainers/runs/:runId` (إلغاء).

### الخط والتحويلات — `AgencyPipelineController`
`GET /agency/pipeline/board` · `GET /agency/clients` · `GET /agency/clients/:customerId/overview` · `POST /agency/quotations/:id/accept` · `POST /agency/contracts/:id/launch-project`.

### التقارير — `AgencyReportsController`
`GET /agency/reports/profitability?groupBy=client|project&from&to` · `GET /agency/reports/team-load?from&to&capacityHoursPerWeek`.

## قواعد ملتزَم بها

- كل query وكل `findFirst` متقيّد بـ`companyId`؛ أي id من شركة تانية = `404/400` (اختبارات صريحة).
- المال كـstring بمنزلتين. الفواتير مخزّنة بالوحدة الصغرى (هللة) وتُحوَّل في مكان واحد (`moneyFromMinorUnits`)، والريتينر يُرسَل لـfinance بالوحدة الصغرى (`minorUnitsOf`).
- التواريخ ISO في الردود.
- الترقيم `{items,total,page,limit}`، و`q` نص حر، و`sort=<field>:<asc|desc>` بمُحدِّد مسموح لكل مورد (خارج القائمة = 400 عبر `parseSort` المشترك).
- `DELETE` = أرشفة: الحملة → `status:"archived"`، بند المحتوى → `archived:true`، المصروف → `status:"void"`، التسليم → `status:"archived"`. مفيش حذف صف.
- مفيش mock ولا TODO في كود المنتج، ومفيش تكامل سوشيال/إعلانات (نتائج الحملات تُدخَل يدويًا و`source` بيقول كده).

## قرارات تصميم تستحق المراجعة

1. **موافقة الميزانية على مرحلتين**: الاقتراح مابيغيّرش `budgetAmount`؛ التطبيق عند قرار `approved`. الاقتراح الذاتي مسموح لكن يتسجّل `selfApproved: true` (وكالة صغيرة مالهاش اتنين approvers).
2. **الربحية**: إيراد العميل = فواتير صادرة (`grandTotal`) ونقد محصّل (`amountPaid`)؛ التكلفة = وقت × (راتب ÷ 30 ÷ 8) + مصروفات الحملات. **المشروع مالوش فاتورة خاصة**، فإيراد المشروع = قيمة الوقت القابل للفوترة (`minutes × hourlyRate`) والرد بيقول `revenueBasis:"billable_time"`، ومصروف الحملة مابيتوزّعش على مشروع (مفيش قاعدة توزيع متّفق عليها).
3. **الريتينر يولّد فاتورة `DRAFT`** عبر `InvoicesService` — الإصدار الضريبي قرار finance. `MktRetainerRun` بيتكتب الأول بـ`status:"pending"` (الـunique على `retainerId+periodStart` هو اللي يمنع فاتورتين) ثم `invoiced`.
4. **`launchProject` يرفض التكرار** بـ`409` ومعاه `projectId` الموجود، لأن مشروعين لعقد واحد يفتّتوا الساعات والربحية.
5. **الوقت مفيش له DELETE** (مفيش عمود أرشفة): التصحيح بـ`PATCH`، والتايمر المفتوح واحد لكل مستخدم.

## الاختبارات

```
PATH=~/node24/bin:$PATH node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand src/agency
```
**النتيجة: ٧ suites · ٨٨ اختبار · كلها ناجحة.**

| Suite | التغطية |
|---|---|
| `agency-campaigns.spec.ts` | تقييد companyId، إخفاء المؤرشف، spend/remaining كـstring، void مش محسوب، ميزانية على مرحلتين + رفض القرار المكرر + selfApproved، update مايغيّرش ميزانية/حالة، نتائج upsert بمفتاح (campaign,metric,period)، صلاحيات |
| `agency-content.spec.ts` | ترقيم الإصدارات، منع الموافقة بدون إصدار، موافقة واحدة مفتوحة، قرار بيحرّك حالة المحتوى (approved/drafting/rejected)، تعليقات، كالندر بالأيام، أرشفة |
| `agency-time.spec.ts` | اشتقاق الدقائق، end<start، عضوية الشركة، مشروع شركة تانية، تايمر واحد، إيقاف مكرر، ملخّص billable |
| `agency-retainers.spec.ts` | فاتورة بالوحدة الصغرى عبر finance، توليد مرة واحدة (alreadyGenerated)، ريتينر موقوف/منتهي، billingDay 31 مرفوض، منع void بعد الفاتورة، forecast |
| `agency-pipeline.spec.ts` | board (أرقام وفلوس)، تحويل عرض سعر → عقد + idempotency، عقد غير معتمد مرفوض، مشروع مكرر 409، مهمة لكل بند + ميزانية العقد + VAT، عضو غير شركة، client 360 |
| `agency-reports.spec.ts` | ربحية عميل (1000 إيراد / 40 وقت / 100 مصروف / 860 هامش)، ربحية مشروع (billable_time)، افتراضات معلنة، team-load (125% over capacity) |
| `agency-module.spec.ts` | الـmodule بيحل كل الـproviders مع FinanceModule (InvoicesService) |

### الـsuite الكامل (baseline للمقارنة)
`50 suites · 532 اختبار` → **49 suite ناجح · 530 اختبار ناجح**، والفاشل الوحيد `payroll/payroll.service.spec.ts` (٢ اختبار) — mock drift قديم خارج قطعة S7، مذكور في PROGRESS الرئيسي. مفيش تخفيف لأي assertion.

## فاضل / مفتوح

- تشغيل الـE2E على قاعدة حقيقية من القائد (ماليش قاعدة في بيئتي: `pg_isready -p 5433` مافيش سيرفر).
- ربط إشعارات «موافقة مستنية العميل» بـ`NotificationsService` — مش مطلوب في القطعة، ولو القائد عايزه أضيفه في جولة تانية.
