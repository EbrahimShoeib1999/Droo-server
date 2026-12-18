# S2 — الملاك والخدمات (owners & services)

**الفرع:** `slice/re-owners` متفرّع من `feat/module-platform` · **المالك:** وكيل S2 · **مفيش merge ولا deploy**
_١٨ ديسمبر ٢٠٢٦_

## اللي اتعمل

| المجلد | الملفات |
|---|---|
| `src/real-estate/owners/**` | الملاك، حصص الملكية (وحدة + عقار)، اتفاقيات الإدارة ورسومها، كشوف الملاك، الصرفيات |
| `src/real-estate/services/**` | رسوم الخدمة على الوحدات، العدادات، القراءات وحساب الاستهلاك، فوترة القراءة |

### المسارات (كلها تحت `/api/v1`، محمية بـ`@RequireModule("real_estate")` + atom من `manifest`)

| Method | Path | الصلاحية |
|---|---|---|
| GET/POST | `/real-estate/owners` | `real_estate.view` / `real_estate.create` |
| GET/PATCH/DELETE | `/real-estate/owners/:id` | `view` / `create` / `delete` (DELETE = أرشفة) |
| GET/PUT | `/real-estate/units/:unitId/ownerships` | `view` / `approve` |
| GET/PUT | `/real-estate/properties/:propertyId/ownerships` | `view` / `approve` |
| GET/POST | `/real-estate/management-agreements` | `view` / `create` |
| GET/PATCH | `/real-estate/management-agreements/:id` | `view` / `create` |
| POST | `/real-estate/management-agreements/:id/terminate` | `approve` |
| GET/POST | `/real-estate/owner-statements` | `view` / `approve` |
| GET | `/real-estate/owner-statements/:id` | `view` |
| POST | `/real-estate/owner-statements/:id/approve` · `/:id/pay` | `approve` |
| GET | `/real-estate/owner-payouts` | `view` |
| GET/POST | `/real-estate/service-charges` | `view` / `approve` |
| GET | `/real-estate/service-charges/summary` · `/:id` | `view` |
| POST | `/real-estate/service-charges/:id/approve` · `/:id/waive` | `approve` |
| POST | `/real-estate/service-charges/:id/pay` | `collect` |
| GET/POST | `/real-estate/meters` | `view` / `create` |
| GET/PATCH/DELETE | `/real-estate/meters/:id` | `view` / `create` / `delete` (DELETE = تعطيل) |
| GET/POST | `/real-estate/meter-readings` | `view` / `create` |
| GET/PATCH | `/real-estate/meter-readings/:id` | `view` / `create` |
| POST | `/real-estate/meter-readings/:id/bill` | `approve` |

كل قوايم: `{items,total,page,limit}` جوه `{data,message}` · `q` · `sort=<field>:<asc|desc>` بقائمة حقول مسموحة (حقل غير مسموح = 400) · `page`/`limit` (حد أقصى 100) · باراميتر غير معروف = 400.

## القواعد المالية (اللي الكشف بيقوم عليها)

1. **الكشف من الحركات، مش من أرقام العميل.** الإيراد = `RemPayment` بحالة `posted` على عقود وحدات المالك، مقسوم على `sharePercent` بتاعه. المصروف = `RemExpense` بحالة `approved` في الفترة: مصروف على الوحدة بيتقسم بنسبة الحصة، ومصروف على العقار بيتقسم بعدد وحدات المالك من إجمالي وحدات العقار.
2. **رسم الإدارة** من `RemManagementAgreement` النشِط اللي بيغطي الفترة: وحدة > عقار > المحفظة كلها، وكل وحدة بتتحسب مرة واحدة بس (مفيش رسم مزدوج)، و`feeFixed` مرة واحدة على الكشف.
3. **التقريب مرة واحدة لكل بند** (`HALF_UP` لخانتين)، والإجماليات = مجموع البنود المقرّبة نفسها، فـ`مجموع البنود = الإجمالي` بالظبط، و`netPayout = gross − expenses − fees` بالـDecimal.
4. **حراسة على القراءة:** `assertStatementBalanced` بيعيد اشتقاق الأربعة أرقام من بنود الكشف المخزّنة على كل قراءة/اعتماد/صرف. كشف مش متوازن = 409 باسم الحقل، مش رقم غلط يطلع للمالك.
5. **حصص الملكية:** أي مجموعة حصص لازم تساوي 100.00 بالظبط (99.99 أو 100.01 = 400 بمفتاح `ownerships`)، مالك مكرر أو حصة ≤ 0 أو > 100 = 400 بمفتاح المسار (`ownerships[0].sharePercent`).
6. **قراءة العداد:** الاستهلاك = القراءة − القراءة السابقة، والمبلغ = الاستهلاك × سعر الوحدة مقرّب لخانتين. قراءة أقل من السابقة = 400 (`errors.reading`)، قراءة تانية في نفس اليوم = 409، تصحيح قراءة قديمة وفيه أحدث منها = 409، وفوترة القراءة مرة واحدة (بعدها `billed=true` والقراءة مقفولة).
7. **كشف واحد لكل مالك وفترة** (409)، والاعتماد من `draft` فقط، والصرف من `approved` فقط.

## الاختبارات (مقاس فعليًا)

| الأمر | النتيجة |
|---|---|
| `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.cjs --testPathPatterns "real-estate"` (Node 24.9) | **3 suites / 37 اختبار — كلهم ناجحين** |
| `... --config test/jest-e2e.json --runInBand --testPathPatterns "real-estate-(owners\|services)"` على `darrow_test` | **2 suites / 2 اختبارات e2e — ناجحين** |
| `npx tsc -p tsconfig.json --noEmit` | نضيف |

الـe2e بيشتغل على قاعدة حقيقية وبيمشي المسار كامل: عقار → وحدة → مالكين → حصص 50/50 (و400 على 90 و100.01) → حصص العقار → اتفاقية 10% → عقد إيجار + تفعيل + دفعة 1000 → مصروف 200 على الوحدة → كشف: `gross 500.00`, `expenses 100.00`, `fees 50.00`, `net 350.00`, `balanced true` → 409 على كشف تاني لنفس الفترة → اعتماد → صرف → `/owner-payouts` بيجمّع 350.00 → عزل المستأجرين (404 لمستأجر تاني) → أرشفة مالك ليه كشوف = 409.

## بيئة التشغيل (عشان أي وكيل يعيد الأرقام)

1. Postgres محلي على 5433 (`initdb` + `pg_ctl`)، `darrow_test`.
2. `prisma migrate deploy` (٣٥ migration → ١٧٢ جدول).
3. **`npx tsx prisma/seed.ts` على `darrow_test` إلزامي** — `PermissionsGuard` بيقرأ `RolePermission` من الداتابيز، فمن غير الـseed كل endpoint بيرجّع 403 `Missing permissions` حتى للأدمن. (ده السبب اللي خلّى أول تشغيل للـe2e يفشل.)
4. `max_connections=500` على السيرفر المحلي: كل موديول بيعمل `PrismaService` خاص بيه، فتشغيل suites ورا بعض على 100 اتصال بيقفل بـ`too many clients`.
5. `E2E_DISPOSABLE_DB=true E2E_ALLOW_DB_WRITES=true E2E_EXPECTED_DB=darrow_test`.

## مطلوب من القائد (schema/registration)

1. **`RemOwnerPayout`** (موديل جديد، additive): `companyId, ownerId, statementId, amount Decimal(14,2), currency, method, reference, paidAt, status, createdAt`. دلوقتي «الصرف» هو `RemOwnerStatement.status = paid` + `paidAt` فقط، والجدول مفيش فيه مكان لطريقة الدفع أو المرجع البنكي، فسجل الصرفيات بيوري المبلغ والتاريخ ومش بيوري التحويل. الكود جاهز للتحويل لما الموديل يبقى موجود.
2. **`RemOwnership.ownerId`** (`String?`، additive + FK لـ`RemOwner`): حصص مستوى العقار بتخزّن `ownerName` نص، فمش مربوطة بـ`RemOwner` ومش بتدخل في كشف المالك. دلوقتي التوزيع في الكشوف على حصص الوحدات (`RemUnitOwnership`) بس — وهي الأدق — لكن لو المطلوب إن مالك بعقار كامل ياخد كشف من غير ما نوزّع الوحدات، محتاجين العمود ده.
3. **تسجيل الموديولين:** عدّلت `src/real-estate/real-estate.module.ts` (imports + exports لـ`OwnersModule` و`RealEstateServicesModule`). ده ملف مشترك مع S1 — لو S1 بيعدّل نفس الملف، التعارض سهل (إضافة imports/array entries بس).
4. **تعديل على `docs/API-REALESTATE.md`:** `GET/POST /owner-statements` مالوش `propertyId` — الكشف مخزّن لكل مالك+فترة، ومفيش عمود عقار في `RemOwnerStatement`. الفلتر اتشال من التنفيذ (الفلترة بـ`ownerId/status/from/to`).

## ملاحظات

- ملفات مشتركة اتلمست: `src/real-estate/real-estate.module.ts` + `test/helpers/e2e-harness.ts` **لم يتلمس** (الـcleanup بتاعي في الـspec نفسه، مقصور على `companyId`).
- `migrate`/`schema`/`manifest`/`app.module`/`app-setup`/`common` — **مفيش أي تعديل**.
- الصلاحيات المستخدمة كلها موجودة في الـmanifest (`real_estate.view/create/approve/collect/delete`) — مفيش atom جديد مطلوب.
