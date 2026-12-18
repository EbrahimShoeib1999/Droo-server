# S3 — المبيعات (عقارات) · تقدم الشريحة

**الفرع:** `slice/re-sales` متفرّع من `feat/module-platform` · **المجلد:** `src/real-estate/sales/**`
_آخر تحديث: ١٨ ديسمبر ٢٠٢٦_

## الحالة

| البند | الحالة |
|---|---|
| leads (خط أنابيب + انتقالات محكومة بالسيرفر) | ✅ |
| معاينات (viewings) + نتيجة واحدة لكل معاينة | ✅ |
| عروض (offers) + accept/reject/withdraw | ✅ |
| حجز بعربون + انتهاء تلقائي يفك الوحدة | ✅ (قراءة + job كل دقيقة) |
| عقد بيع (draft → active → cancelled) | ✅ |
| خطط أقساط: مقدم + شهري/ربع سنوي/نصف سنوي/سنوي/مخصص | ✅ |
| تحصيل أقساط البيع + idempotency | ✅ |
| عكس الدفعات المرحّلة (reversal) بدل التعديل/الحذف | ✅ |
| إلغاء/استرداد | ✅ |
| عمولات (إنشاء عند التنشيط + اعتماد) | ✅ |
| **تسجيل الموديول في `app.module.ts`** | ⛔ مطلوب من القائد (سطر واحد) |
| **دفع الفرع (push)** | ⛔ BLOCKED — مفيش credentials في بيئة الشريحة |

## الـendpoints

كلها تحت `/api/v1/real-estate/*`، محمية بـ`@RequireModule("real_estate")` + `@RequirePermission("real_estate.*")`، والغلاف `{data,message}`، والقوايم `{items,total,page,limit}` مع `q` و`sort=<field>:<asc|desc>` (حقل غير مسموح = 400).

| Method | Path | الصلاحية |
|---|---|---|
| GET/POST | `/leads` | view / create |
| GET/PATCH/DELETE | `/leads/:id` | view / create / delete (أرشفة) |
| POST | `/leads/:id/status` | create |
| GET/POST | `/viewings` | view / create |
| POST | `/viewings/:id/complete` | create |
| GET/POST | `/offers` | view / create |
| POST | `/offers/:id/accept·reject·withdraw` | approve |
| GET/POST | `/reservations` | view / approve |
| GET | `/reservations/:id` | view |
| POST | `/reservations/:id/convert` | approve |
| POST | `/reservations/:id/cancel` | approve |
| GET/POST | `/sale-contracts` | view / create |
| GET/PATCH | `/sale-contracts/:id` | view / create (مسودة فقط) |
| POST | `/sale-contracts/:id/activate` | approve |
| POST | `/sale-contracts/:id/cancel` | approve |
| GET | `/sale-contracts/:id/installments` | view |
| GET | `/sale-installments` | view |
| GET/POST | `/sale-contracts/:id/payments` | collect |
| POST | `/sale-contracts/:id/payments/:paymentId/reverse` | approve |
| GET | `/commissions` | view |
| POST | `/commissions/:id/approve` | approve |

## قرارات التنفيذ (ملزمة للفرونت)

1. **جدول الأقساط = إجمالي العقد بالظبط، والمقدم أول صف.**
   `sum(installments.amount) == contract.totalAmount` دائمًا. لو فيه مقدم، الصف الأول (sequenceNo=1) قيمته المقدم وتاريخه `plan.startDate`، وبعده `installmentsCount` صف دوري على الباقي. الحساب بالهللة (integer minor units) والباقي يوزّع +١ هللة على أول الصفوف:
   1,000,000.01 على ٣ صفوف = 333,333.34 + 333,333.34 + 333,333.33.
2. **`frequency: "custom"`** = صفوف صريحة `installments[{dueDate,amount}]`، ومجموعها لازم يساوي إجمالي العقد بالظبط وإلا 400 على `plan.installments`. لو فيه مقدم، أول صف لازم يساويه ويكون في تاريخ البداية.
3. **الحجز المنتهي يفك الوحدة تلقائيًا** بمسارين لا يتعارضان: فحص كسول في بداية كل قراءة/كتابة على الحجوزات، و`ReservationExpiryJob` (`@Cron` كل دقيقة، اسمه `sales-reservation-expiry`) للحالات اللي محدش فتحها. كلاهما يستدعي `expireDue()` وهي idempotent (تلمس `active` + `expiresAt <= now` فقط). الوحدة ترجع `vacant` فقط لو كانت `reserved`.
4. **الدفعة المرحّلة (posted) لا تُعدّل ولا تُحذف.** مفيش راوت PATCH/DELETE للدفعات (404)، والتصحيح = `reverse`: صف جديد بمبلغ سالب (`method: "reversal"`, `reference: "REVERSAL:<code>"`) والدفعة الأصلية يتغير `status` فقط إلى `reversed` (المبلغ والـallocations كما هي حرفيًا)، والأقساط ترجع مفتوحة.
5. **`idempotencyKey` إلزامي على تحصيل البيع**، والـunique index `(companyId, idempotencyKey)` هو اللي يمنع الخصم المزدوج. الإعادة ترجع نفس الدفعة مع `replayed: true`.
6. **ممنوع دفع زيادة عن المستحق**: مبلغ أكبر من المتبقي = 400 على `amount` برسالة فيها المتبقي (مفيش رصيد معلّق بلا توزيع).
7. **الإلغاء مع فلوس محصّلة يحتاج `refund: true`** وإلا 409 مع `errors.refund`. الاسترداد = قيد سالب `method: "refund"`، والأقساط تتحول `void`، والعمولة `cancelled`، والوحدة ترجع `vacant` لو مفيش عقد حيّ تاني.
8. **منع البيع/الحجز مرتين** بقيد الداتابيز نفسه: `RemReservation_one_active_per_unit` و`RemSaleContract_one_live_per_unit`. الخدمة تحوّل P2002 إلى 409 برسالة مفهومة، والاختبارات تضرب ٦ طلبات متزامنة.
9. **`DELETE /leads/:id` = أرشفة**، ومرفوض (409) لو الليد عليه حجز نشط أو وحدته مرتبطة بعقد حيّ.
10. **خط أنابيب الليد** انتقالات مسموحة فقط: `new→contacted|qualified|lost`, `qualified→viewing|offer|negotiation|won|lost`, `negotiation→won|lost`, `lost→new`. أي قفزة = 400 على `status`. الإغلاق كـ`lost` يتطلب سببًا.

## الاختبارات (أرقام فعلية)

| الأمر | النتيجة |
|---|---|
| `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.cjs --testPathPatterns=real-estate/sales` | **2 suite / 18 اختبار — كلهم ناجحين** |
| `npm test` (السويت الكامل، Node 24.9) | 44/46 suite · 459/463 اختبار — الفاشل الوحيد هو `crm-all` و`payroll` (معروفين قبل الشريحة) |
| `node ... jest --config test/jest-e2e.json --testPathPatterns=real-estate-sales` | **1 suite / 15 اختبار — كلهم ناجحين** |
| `npm run build` (tsc + esm-check) | PASS |

تغطية الـe2e (15): بوابة الموديول + عزل المستأجرين · خط أنابيب الليد والانتقالات المرفوضة · معاينة/عرض (قرار مرة واحدة) · انتهاء الحجز وفك الوحدة وأرشفة الليد المحجوب · **٦ حجوزات متزامنة → ٢٠١ واحد + ٥×٤٠٩** · **٦ عقود متزامنة على نفس الوحدة → ٢٠١ واحد** · **٤ دفعات بنفس مفتاح idempotency في نفس اللحظة → صف واحد** · الـsweep المجدول · تقريب الجدول (1,000,000.01/3) والمقدم كصف أول · خطة مخصصة لا تساوي الإجمالي → 400 · إعادة بناء الجدول بعد تغيير الإجمالي · تحويل حجز → تنشيط → بيع الوحدة مرة واحدة → عمولة → اعتماد · تحصيل FIFO + إعادة idempotent + رفض الزيادة · **الدفعة المرحّلة: PATCH/DELETE = 404، والعكس يحافظ على المبلغ والـallocations** · إلغاء مع استرداد.

## المطلوب من القائد

1. **تسجيل الموديول** في `src/app.module.ts`:
   ```ts
   import { SalesModule } from "./real-estate/sales/sales.module.js";
   // ...
   RealEstateModule,
   SalesModule,
   ```
   (الاختبارات تشتغل دلوقتي لأنها بتضيف `SalesModule` بنفسها لو مش مسجّل.)
2. **الـe2e محتاج RBAC seed على `darrow_test`** (`npx tsx prisma/seed.ts` مع `DATABASE_URL` على قاعدة الاختبار) — من غيره كل راوت محمي بالصلاحيات بيرجع 403 لأن `RolePermission` جداول عامة مش بتتعمل في `provisionTenant`.
3. **انحراف قديم في الـe2e (مش من الشريحة):** `test/real-estate.e2e-spec.ts` (وغيره) بيستدعي `request(server).set(...)` على الجذر، وsupertest 7.3.2 شال `.set` من الجذر (لازم بعد الفعل: `request(server).get(url).set(...)`). وكمان `provisionTenant` بـlabel فيه حرف كبير بيفشل في الـlogin لأن `normalizeEmail` بيصغّر. اتعمل حولهم في spec الشريحة، بس باقي السويتات هتفشل بيهم.
4. **فجوات schema (ملكك):**
   - `RemReceipt` مفيش فيه عمود void/status، فعكس دفعة بيسجّل ملاحظة على الإيصال بس (مش بيلغيه).
   - `RemCommission.contractId` عمود نصي بدون relation/FK — مفيش cascade ولا include؛ الخدمة بتجيب العقود باستعلام واحد إضافي.
   - `RemSaleInstallment` مفيش فيه عمود يميّز صف المقدم عن الأقساط؛ الفرونت يستنتجه من `sequenceNo === 1 && plan.downPayment > 0`.

## BLOCKED

- **push الفرع**: بيئة الشريحة مفيهاش credentials لـGitHub (`could not read Username for 'https://github.com'`). الكوميت جاهز محليًا على `slice/re-sales` + patch مرفوع لـmain.
