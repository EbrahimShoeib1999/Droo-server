# S5 — تقارير العقارات (التقدم)

**الفرع:** `slice/re-reports` (متفرّع من `feat/module-platform`) · **المالك:** وكيل S5 · **التاريخ:** ١٨ ديسمبر ٢٠٢٦

## الحالة: خلص

كل الأرقام بتتحسب على السيرفر من نفس الفلاتر، والمبالغ كلها `Decimal` بترجع **نص** من رقمين عشريين، والمجاميع = مجموع البنود المقرّبة بالظبط (تقريب half-up في آخر خطوة، والمجموع بيتجمع من القيم المقرّبة نفسها اللي العميل شايفها).

## الملفات (كلها تحت `src/real-estate/reports/`)

| الملف | الدور |
|---|---|
| `real-estate-reports.controller.ts` | ٦ مسارات تحت `/api/v1/real-estate/reports` — `@RequireModule("real_estate")` + `@RequirePermission("real_estate.view")` |
| `real-estate-reports.service.ts` | الحسابات والفلترة والتجميع |
| `money.ts` | Decimal: `round2` half-up، `money` نص، `sumMoney` مجموع البنود المقرّبة، `pct` |
| `periods.ts` | نطاق الفترة (افتراضي آخر ١٢ شهر، أقصى ٣٦)، شهور كاملة، مفاتيح الشهور، أعمار الدين |
| `dto.ts` | DTOs الاستعلام بتحقق كامل |
| `real-estate-reports.module.ts` | الموديول (مستقل، عشان مايتلمسش ملفات شرائح تانية) |
| `real-estate-reports.service.spec.ts` | ١٦ اختبار وحدة |
| `test/real-estate-reports.e2e-spec.ts` | ١٠ اختبارات تكامل على Postgres حقيقي + HTTP حقيقي |

## الـendpoints

| المسار | الفلاتر | الرد |
|---|---|---|
| `GET /reports/occupancy` | `groupBy=project\|property\|building`، `projectId`، `propertyId`، `buildingId` | `items[]` (كل وحدة في مجموعة واحدة: occupied/vacant/hold/other + `occupancyRate`) و`totals` |
| `GET /reports/sales` | `from`، `to`، `groupBy=month\|quarter`، `projectId`، `propertyId`، `currency` | `items[]` per period: `contractsCount`, `contractedValue`, `collectedValue`, `outstandingValue` |
| `GET /reports/collection` | نفس الفلاتر | `items[]` per period: `due`, `collected`, `collectionRate`, ومفصول إيجار/بيع |
| `GET /reports/arrears` | `asOf`، `groupBy=project\|property`، `projectId`، `propertyId` | `items[]`: `dueAmount`, `paidAmount`, `overdueAmount`, `oldestDueDate`, `buckets{d0_30,d31_60,d61_90,d90plus}` |
| `GET /reports/project-profitability` | `from`، `to`، `projectId`، `currency` | `items[]`: `revenue`, `expenses`, `net`, `margin` + `unattributed` |
| `GET /reports/owner-statement/:ownerId` | `from`، `to`، `propertyId`، `currency` | `lines[]` (unit / property_expense / management_fee) + `totals` |

كل رد فيه `basis` — تعريف صريح لكل رقم (مصدره، وصيغته) — عشان مفيش رقم من غير تفسير.

## قرارات لازم تتسجل

1. **التقريب:** كل بند بيتقرّب لرقمين half-up، والمجموع = مجموع البنود المقرّبة. مثال مقاس في الاختبارات: `0.335 × 3` → البنود `0.34, 0.34, 0.34` والمجموع `1.02` (مش `1.01`). ده اللي بيخلي العميل يجمع الصفوف ويلاقي نفس الرقم.
2. **تاريخ مقابل لحظة:** حقول التاريخ (`dueDate`, `expenseDate`) بتتجمّع على شهرها الـUTC زي ما هي؛ اللحظات (`paidAt`, `activatedAt`) بتتجمّع على شهر توقيت الشركة. عشان كده الاستعلامات بتجيب نافذة موسّعة يوم من كل ناحية والتجميع بيحسم. مُثبت في e2e: دفعة `2026-04-30T22:30Z` بتقع في **مايو** لشركة `Asia/Riyadh`.
3. **الإشغال:** كل وحدة بتتحسب مرة واحدة: `occupied` (الحالة occupied) → `hold` (hold/reserved أو maintenanceHold) → `vacant` → `other`. الأربعة بتجمع دايمًا لـ`totalUnits`؛ الوحدات اللي مش مربوطة بمشروع/عقار بتظهر في مجموعة `__unassigned__` بدل ما تختفي.
4. **المتأخرات:** بتشمل الأقساط اللي **لسه عليها فلوس** بس، فـ`dueAmount - paidAmount = overdueAmount` لكل صف. التقادم 0-30/31-60/61-90/+90 على أساس الأيام من تاريخ الاستحقاق لـ`asOf`.
5. **ربحية المشروع:** الإيراد = المدفوع فعليًا (إيجار + بيع) في الفترة، والمصروف = مصروفات معتمدة في الفترة + تكلفة صيانة مكتملة. أي فلوس مش مربوطة بمشروع واحد بترجع في `unattributed` **بره** المجاميع، عشان المجاميع تفضل مجموع الصفوف.
6. **كشف المالك:** حصة الملكية بتتطبّق على التحصيل والمصروف؛ المصروف على مستوى العقار بيتوزّع على مجموع حصص المالك في العقار (بسقف ١٠٠٪)؛ الرسوم = نسبة من التحصيل أو مبلغ ثابت مرة في الفترة.
7. **الأقساط الملغية:** القسط اللي حالته `void` (اتلغى مع عقده) مش بيدخل لا في المستحق ولا في المتأخرات. الدفعات بتتحسب بـ`posted` بس (`reversed`/`void` مش فلوس محصّلة). مُثبت في e2e بقسط `void` في نفس الفترة والأرقام مابتتغيّرش.
8. **العملة:** تقرير واحد بعملة واحدة (افتراضيًا عملة الشركة) — البنود اللي بعملة تانية مش بتتخلط في المجاميع.

## أوامر الاختبار ونتائجها

```
# وحدة
PATH=~/node24/bin:$PATH node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.cjs src/real-estate/reports
→ Test Suites: 1 passed · Tests: 16 passed, 16 total

# تكامل على Postgres 14 محلي (darrow_test، ٣٥ migration) — HTTP + Prisma حقيقي
DATABASE_URL=...darrow_test E2E_DISPOSABLE_DB=true E2E_ALLOW_DB_WRITES=true E2E_EXPECTED_DB=darrow_test NODE_ENV=test \
PATH=~/node24/bin:$PATH node --experimental-vm-modules node_modules/jest/bin/jest.js --config test/jest-e2e.json --runInBand --forceExit test/real-estate-reports
→ Test Suites: 1 passed · Tests: 10 passed, 10 total

# الحزمة كلها (Node 24.9) بعد rebase على feat/module-platform (c1afe0e)
npm test
→ Test Suites: 56 passed, 56 total · Tests: 563 passed, 563 total

# البناء
npm run build → tsc + esm-check PASS
```

الاختبارات بتغطي: تجميع صحيح لكل تقرير، حدود الفترات، فرق التوقيت، تجاوب البنود مع المجاميع، استبعاد المصروف غير المعتمد، عزل المستأجر اللي مالوش الموديول (403)، 404 لمالك مش موجود، و400 لنطاق مقلوب أو `groupBy` غلط.

## مطلوب من القائد

1. **تسجيل الموديول في `app.module.ts`** (ملف القائد): `import { RealEstateReportsModule } from "./real-estate/reports/real-estate-reports.module.js";` ثم إضافته في `imports`. لحد ما يتعمل، المسارات مش موجودة في التشغيل العادي؛ اختبار التكامل بيسجّل الموديول بنفسه عشان يثبت الشغل.
2. **ملاحظة على الـe2e الموجودة:** `supertest@7` مابيديش `.set()` غير بعد اختيار الميثود، فالنمط `request(server).set("Authorization", ...).post(...)` في `test/helpers/e2e-harness.ts` وفي معظم specs الـe2e بيرمي `TypeError: request(...).set is not a function`. النمط الشغال: `request(server).get(url).set(...)`. مش من حقّي أعدّل `test/helpers`، فسايبها للقائد.

## BLOCKED

مفيش. حقل ناقص في الـschema؟ لأ — كل التقارير الستة اتبنت على الموديلات الموجودة (`RemProject`, `RemPhase`, `RemBuilding`, `RemUnit`, `RemLease`, `RemInstallment`, `RemPayment`, `RemSaleContract`, `RemSaleInstallment`, `RemExpense`, `RemMaintenanceRequest`, `RemOwner`, `RemUnitOwnership`, `RemManagementAgreement`).
