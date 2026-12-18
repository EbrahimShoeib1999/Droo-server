# S1 — المشاريع والوحدات (تقدم الوكيل)

**الفرع:** `slice/re-projects` متفرّع من `feat/module-platform` · **التاريخ:** ١٨ ديسمبر ٢٠٢٦
**الملكية:** `src/real-estate/projects/**` · `src/real-estate/units/**` · `test/real-estate-s1.e2e-spec.ts` · `docs/PROGRESS-S1.md`
**تعديل على ملف مشترك (بإذن القائد):** `src/real-estate/real-estate.module.ts` (سطرا imports) و`src/real-estate/real-estate.controller.ts` (مسح الـ٤ handlers القديمة: `GET/POST buildings`, `GET/POST units` + الـDTOs بتاعتهم).

## ١. الشجرة

`Project > Phase > Building > Floor > Unit` ومسار الإدارة `Property > Building > Floor > Unit` على نفس الجداول.

- `RemBuilding` له أب واحد بالظبط: `propertyId` XOR `projectId` (+ `phaseId` اختياري). الـCHECK في الداتابيز بيتحقق، والخدمة بترجّع `409` برسالة مفهومة قبل ما توصل له.
- `RemUnit.propertyId/projectId/phaseId` **مشتقة من البناء** على السيرفر؛ أي قيمة في الـbody بتتجاهل لو فيه `buildingId`. وحدات بدون بناء مسموحة على مسار الإدارة (propertyId مباشرة) ومسار التطوير (projectId).
- نقل بناء لأب تاني بيحدّث أعمدة الوحدات في نفس الـtransaction، فالشجرة مش بتتباعد.
- الحذف = أرشفة، و`409` لو فيه أبناء (مشروع فيه مراحل/مباني/وحدات، بناء فيه وحدات، دور فيه وحدات).

## ٢. المسارات الجديدة

| Method | Path | الصلاحية |
|---|---|---|
| GET/POST | `/real-estate/projects` | view / create |
| GET/PATCH/DELETE | `/real-estate/projects/:id` | view / create / delete |
| GET/POST | `/real-estate/projects/:projectId/phases` | view / create |
| PATCH/DELETE | `/real-estate/phases/:id` | create / delete |
| GET/POST | `/real-estate/buildings` | view / create |
| PATCH/DELETE | `/real-estate/buildings/:id` | create / delete |
| GET/POST | `/real-estate/buildings/:buildingId/floors` | view / create |
| PATCH/DELETE | `/real-estate/floors/:id` | create / delete |
| GET/POST | `/real-estate/projects/:projectId/milestones` | view / create |
| PATCH/DELETE | `/real-estate/milestones/:id` · POST `/:id/complete` | create / delete |
| GET/POST | `/real-estate/projects/:projectId/contractors` | view / create |
| PATCH/DELETE | `/real-estate/contractors/:id` | create / delete |
| GET/POST | `/real-estate/projects/:projectId/documents` · DELETE `/:documentId` | view / create / delete |
| GET/POST | `/real-estate/units` | view / create |
| POST | `/real-estate/units/bulk` | create |
| GET/PATCH/DELETE | `/real-estate/units/:id` | view / create / delete |
| POST | `/real-estate/units/:id/status` | approve |
| POST | `/real-estate/units/:id/hold` · `/release-hold` | create |
| GET | `/real-estate/availability` | view |

## ٣. حالات الوحدة (workflows فقط)

`available · reserved · sold · rented · maintenance · unavailable` — `occupancyStatus` هو العمود الوحيد، وأي `PATCH` عليه بيرجع `409` بيقول للمسار الصح.

| من | إلى |
|---|---|
| available | reserved · maintenance · unavailable |
| reserved | available · sold · rented |
| rented | available |
| maintenance | available · unavailable |
| unavailable | available · maintenance |
| sold | — (فك البيع = إلغاء عقد البيع، S3) |

- `sold`/`rented` **مش بيتحققوا كتغيير حالة حر**: بيتطلب عقد بيع حيّ / عقد إيجار نشط، وإلا `409` يوجّه لمسار العقد. و`available` من `rented`/`sold` مرفوض لو فيه عقد نشط.
- القيم القديمة (`vacant`/`occupied`) بتتقرأ بالمرادف الصح؛ أول كتابة بتخزّن القيمة القياسية.
- `hold` بيحوّل الحالة لـ`maintenance` ويعلّم `maintenanceHold`; `release-hold` بيرجّع الحالة اللي العقود بتقولها (lease ⇒ rented، sale ⇒ sold، reservation ⇒ reserved، وإلا available).

## ٤. منع الحجز/البيع/التأجير المزدوج

- القيود في الداتابيز: `RemLease_one_active_per_unit` · `RemReservation_one_active_per_unit` · `RemSaleContract_one_live_per_unit`.
- تغيير الحالة مقارنة-وتبديل (compare-and-set) على `occupancyStatus` — طلبان متزامنان على نفس الوحدة: واحد `200` والتاني `409`.
- كل `P2002` في مساري بيرجع `409` بمفتاح الحقل (`code` / `_form`) مش `500`.

## ٥. الإنشاء بالجملة وشبكة التوفر

- `POST /units/bulk`: transaction واحد، حد أقصى ٥٠٠ صف، خطأ الصف بيرجع بمفتاحه (`units[3].code`)، والـbatch كله بيرجع من غير كتابة.
- `GET /availability?projectId|propertyId|buildingId&from&to`: تجميع على السيرفر `buildings > floors > units` + `unassignedUnits` + `summary` (byStatus, occupied, occupancyRate, availableInRange) + `project`. استعلام لكل مستوى، مفيش N+1.
- **انحراف موثّق عن `API-REALESTATE.md §٢`:** العقد المرسوم بيقول `{floors:[…]}` من غير مستوى البناء؛ القرار الملزم رقم ١ (شجرة واحدة فيها Building) بيعلو، فالرد `{buildings:[{floors:[…]}]}`. الفرونت يقرأ `data.buildings`.

## ٦. المشروع: التقدم والميزانية

- `progress = {declared, fromPhases, fromMilestones}` — `fromPhases` متوسط مرجّح بميزانية كل مرحلة، `fromMilestones` نسبة أوزان المعالم المكتملة.
- `budget = {budgetAmount, actualCost, actualCostSource, contractorCommitments, remaining, usedPercent, currency}` — `actualCost` من المصروفات المعتمدة على المشروع (`RemExpense.projectId`)، ولو مفيش مصروفات معتمدة بيرجع القيمة المحفوظة على المشروع ومصدرها `recorded`.
- عدادات المشروع/المباني/المراحل/الوحدات كلها `groupBy` مجمّعة — مفيش N+1 على القايمة.

## ٧. الاختبارات (أرقام مقاسة)

| الأمر | النتيجة |
|---|---|
| `npm run build` (tsc + esm-check) | PASS |
| `npx tsc -p tsconfig.json --noEmit` | PASS (0 errors) |
| `npm test` (Node 24.9، 44 suite) | 43/44 suite · 443/445 اختبار — الفاشل الوحيد `src/payroll/payroll.service.spec.ts` (من الـ٣ المتأخرين عند القائد، مش من شغلي) |
| e2e: `test/real-estate-s1.e2e-spec.ts` على `darrow_test` | **9/9 اختبار PASS** |

تفاصيل الـ9: الشجرة والاشتقاق · منع تكرار الكود داخل البناء (ومفتاح الصف في الـbatch) · شبكة التوفر والتجميع · انتقالات الحالة والقواعد · **سباق حجزين متزامنين ⇒ 200 + 409** · **عقدان نشطان متزامنان على نفس الوحدة ⇒ واحد ينجح وواحد `P2002`** · الترقيم/الترتيب/رفض البارامتر الغريب · عزل المستأجرين · حساب التقدم والميزانية مقابل التكلفة.

بيئة الاختبار: Postgres 19 محمول (embedded) + ٣٤ migration + seeds (RBAC + كتالوج + خطط) على قاعدة `darrow_test`.

## ٨. ملاحظات ومطلوب من القائد

1. **`test/helpers/e2e-harness.ts` بيولّد بريد فيه حروف كبيرة** (`e2e-A-<suffix>@darrow.test`) و`auth.login` بيعمل `toLowerCase()` على البريد ⇒ كل spec بيستخدم `provisionTenant` بيفشل عند login بـ401. `real-estate.e2e-spec.ts` القديم فاشل بالسبب ده قبل أي شغل مني. الإصلاح سطر واحد في الـharness: `const email = \`e2e-${label}-${suffix}@darrow.test\`.toLowerCase()`. أنا مش لامس الملف المشترك — محتاج قرارك.
2. **`HttpExceptionFilter` مش بيترجم `P2002` لـ409.** كل شريحة بتعملها بنفسها دلوقتي؛ لو اتعملت في الـfilter المشترك هتبقى قاعدة واحدة للكل.
3. `docs/API-REALESTATE.md §٢` محتاج يتحدّث لشكل `buildings > floors` عشان الفرونت يقرأه صح.
