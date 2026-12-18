# عقد API العقارات — **معتمد** (S6 فرونت ⇄ S1–S5 باك)

**الحالة:** معتمد من القائد في ١٨ ديسمبر ٢٠٢٦. أي تعارض بين المستند والكود = الكود يتصلح، مش المستند.
**القرارات الملزمة (تعلو على أي بند في المسودة):**

1. **شجرة واحدة.** `RemBuilding` عقدة البناء الوحيدة، `RemFloor` جواها، `RemUnit` جوه البناء (`floorId` اختياري). البناء ليه أب واحد بس: `projectId + phaseId` (تطوير) أو `propertyId` (إدارة أملاك). مسار التطوير: Project > Phase > Building > Floor > Unit. مسار الإدارة: Property > Building > Floor > Unit. نفس الجداول في الحالتين — شجرة عرض واحدة، مصدر بيانات واحد. `RemProperty` حاوية ملكية/موقع، مش جذر للوحدات. `propertyId` على الوحدة يُشتق من البناء في السيرفر.
2. **أخطاء الحقول:** `ValidationPipe` بـ`exceptionFactory` في `src/app-setup.ts` (ملك القائد) يرجّع `{message, statusCode, errors: Record<string,string[]>}` بمفاتيح مسار الحقل (`units[0].code`). أخطاء العمل بنفس الشكل، و`_form` مع `409` لتعارض مش مربوط بحقل.
3. **بحث وترتيب:** `q` + `sort=<field>:<asc|desc>` بقائمة حقول مسموحة لكل مورد؛ أي حقل غير مسموح = 400؛ الافتراضي `createdAt:desc`.
4. **endpoint إضافي مملوك:** `GET /real-estate/availability` (شبكة التوفر مجمّعة على السيرفر) → S1. `GET /real-estate/arrears` (أعمار الدين 0-30/31-60/61-90/+90) → S4.
5. **كل المجمّعات على السيرفر** من نفس الفلتر (عدادات، إشغال، تقارير، متأخرات). ممنوع الفرونت يجمع صفحة.
6. **Pagination:** الباك هو المرجع: `{items,total,page,limit}` جوه `{data,message}`. الفرونت يعمل mapper في طبقة الـapi بتاعته؛ مستندات الباك متتغيّرش.
7. **ملكية الترجمة:** كل وكيل فرونت يملك `public/locales/{ar,en}/<feature>.json` بتاعه. `src/lib/i18n.ts` وأي namespace تاني للقائد.
8. **ممنوع mock متخفي:** أي defaults ملفّقة في طبقة الـapi (زي `dueDay`, `timing`, `escalations`) تتشال وتتبني على العقد الحقيقي.
9. `src/app-setup.ts`, `src/common/filters/**`, `src/common/dto/**` (pagination/query DTOs) ملك القائد.

---
# عقد API العقارات — مسودة للاعتماد (S6 فرونت ⇄ S1–S5 باك)

_مسودة من وكيل S6 (فرونت العقارات) · ١٨ ديسمبر ٢٠٢٦ · مبنية على `docs/module-platform/AUDIT.md` §٦ + `docs/API_PAGINATION.md` + `docs/API_ERROR_CONVENTIONS.md` + `prisma/schema.prisma` الحالي + `src/common/filters/http-exception.filter.ts`_

**حالة المستند:** مسودة. كل بند معلَّم بـ **[قائم]** = موجود في الكود النهارده، **[مقترح]** = محتاج تأكيد/تنفيذ من القائد أو من وكيل الشريحة صاحبة المورد.

**ليه المستند ده موجود:** S6 ممنوع يكتب mock، ومحتاج شكل الردود والحقول والفلترة مكتوب قبل ما يبني ١١ شاشة. أي بند هنا مش معتمد = الشاشة المرتبطة بيه متأخرة.

---

## ٠. قواعد عامة (كل الشاشات بتعتمد عليها)

### ٠.١ الغلاف والمسارات
- Base: `/api/v1` · الموديول كله تحت `/real-estate/*` · محمي بـ`@RequireModule("real_estate")` **[قائم على الكنترولر القديم، لازم يتكرر على الجديد]**
- نجاح: `{ "data": <payload>, "message": "OK" }` (`ResponseEnvelopeInterceptor`) **[قائم]**
- خطأ: `{ "message": "…", "statusCode": 400 }` (`HttpExceptionFilter`) **[قائم]**

### ٠.٢ الترقيم (Pagination) — **[قائم في المستندات، غير مطبَّق فعليًا في معظم الـendpoints]**
Query: `page` (1-indexed, default 1) · `limit` (default 20, max 100)
الرد جوه `data`:
```json
{ "items": [], "total": 0, "page": 1, "limit": 20 }
```
قاعدة إلزامية: أي endpoint ليه `items` لازم يرجّع `total` من نفس الفلتر (مش طول الصفحة)، عشان الشاشة تعرف تعمل pagination صح.

### ٠.٣ البحث والترتيب — **[مقترح، محتاج اعتماد]**
- بحث: `q` (نص واحد، السيرفر يحدد الحقول النصية: الاسم/الكود/اسم المالك/اسم المستأجر…)
- ترتيب: `sort=<field>:<asc|desc>` — قيمة واحدة. الحقول المسموحة لكل مورد بتتحدد في جداول تحت. أي حقل غير مسموح ⇒ 400.
- الافتراضي لكل قايمة: `sort=createdAt:desc` إلا لو مكتوب غير كده.
- سبب الاقتراح: الشاشة محتاجة ترتيب من السيرفر (مش في المتصفح) عشان يعمل على كل النتائج مش على الصفحة.

### ٠.٤ الفلاتر
باراميترات مسماة، مش JSON. `status`, `propertyId`, `buildingId`, `unitId`, `ownerId`, `from`, `to` (`YYYY-MM-DD`)، ونطاقات رقمية `minAmount`/`maxAmount`. الفلتر الغلط ⇒ 400 مش تجاهل صامت.

### ٠.٥ أخطاء على مستوى الحقل — **[مقترح، تعديل مطلوب من القائد في `src/app-setup.ts`]**
المواصفة بتطلب "أخطاء من السيرفر على مستوى الحقل" في الفورمات. الـ`HttpExceptionFilter` بيدعم الشكل ده فعلًا (`errors: Record<string, string[]>`)، بس `ValidationPipe` الحالي بيرمي `message: string[]` مسطّح من غير أسماء الحقول، فالفلتر بيحوّله لنص واحد ⇒ الفورم مش هيعرف يحط الخطأ تحت الحقل.

المطلوب: `exceptionFactory` على الـ`ValidationPipe` يرجّع
```json
{ "message": "Validation failed", "statusCode": 400,
  "errors": { "annualRent": ["must be a positive number"], "unitId": ["unit not found in this property"] } }
```
- مفاتيح `errors` = مسار الحقل في الـbody (`annualRent`, `units[0].code`, `tenant.phone`).
- أخطاء العمل (تكرار كود، تعارض حالة) تيجي بنفس الشكل تحت مفتاح الحقل المسؤول، مع `message` عام للعرض كـtoast.
- تعارضات مش مربوطة بحقل (مثلًا "الوحدة عليها عقد نشط") ⇒ `409` و`errors: { "_form": ["…"] }`.

### ٠.٦ أنواع القيم
- `Decimal` (كل المبالغ): السيرفر بيرجّعها **نص** (`"1250.00"`). الفرونت بيحوّلها لرقم للعرض ويرجّعها نص في الـbody. ممنوع `number` عشان الدقة.
- التواريخ: ISO 8601 UTC. حقول `date` اليومية (`dueDate`, `expenseDate`) بتترسل `YYYY-MM-DD` والتوقيت مش مؤثر.
- الـenums: نصوص صغيرة زي ما هي في الـschema (`"active"`, `"vacant"`, `"draft"`, `"monthly"`). كل مورد بيلاقي قيمها تحت.

### ٠.٧ الحذف
`DELETE` = أرشفة (`archived=true`) للموارد اللي ليها `archived`، وحذف فعلي للموارد اللي ملهاش. لو السجل متسجّل في مكان تاني (وحدة عليها عقد، مشروع فيه وحدات) ⇒ `409` بـ`errors._form` تشرح السبب. الشاشة بتعمل تأكيد قبل الحذف وبتعرض رسالة السيرفر لو اترفض.

### ٠.٨ الـidempotency
`POST /real-estate/payments` بياخد `idempotencyKey` (`@@unique([companyId, idempotencyKey])`) **[قائم]**. الشاشة بتولّد المفتاح مرة عند فتح فورم الدفع، مش مع كل ضغطة.

### ٠.٩ بوابة الموديول والصلاحيات
- `GET /entitlements` **[قائم]** و`GET /entitlements/effective-access` **[قائم]** — الشاشة بتقرأ منهم إن `real_estate` مفعّل. لو مش مفعّل: مفيش راوت ولا قايمة، صفحة "الموديول غير مفعّل".
- صلاحيات `real_estate.*` **[قائمة في manifest]**: `view` · `create` · `approve` · `collect` · `deposits` · `export` · `delete`، و`portals.real_estate`.
- **مقترح:** كل endpoint تحت يعلن الصلاحية المطلوبة، والشاشة تخفي/تعطّل الأكشنز من غير الصلاحية (مش تعتمد على 403 وقت الضغط بس). ولازم `GET /auth/me` أو `/entitlements` يرجّع atoms المستخدم عشان الفرونت يقرر.

---

## ١. المشاريع والمراحل والأدوار (S1)

| Method | Path | الصلاحية | ملاحظات |
|---|---|---|---|
| GET | `/real-estate/projects` | view | قايمة: `q` (name/code), `status`, `city`, `sort` = `createdAt\|nameEn\|code\|status`. items فيها عدادات `unitsCount`, `buildingsCount`, `occupancyRate` |
| POST | `/real-estate/projects` | create | body = حقول `RemProject` الإلزامية (`code`, `nameEn`) + الاختيارية |
| GET | `/real-estate/projects/:id` | view | تفصيل + `phases[]` + عدادات |
| PATCH | `/real-estate/projects/:id` | create | تحديث جزئي |
| DELETE | `/real-estate/projects/:id` | delete | 409 لو فيه وحدات/عقود |
| GET/POST | `/real-estate/projects/:projectId/phases` | view/create | مراحل المشروع |
| PATCH/DELETE | `/real-estate/phases/:id` | create/delete | |
| GET/POST | `/real-estate/phases/:phaseId/floors` | view/create | أدوار |
| PATCH/DELETE | `/real-estate/floors/:id` | create/delete | |
| GET/POST | `/real-estate/buildings` | view/create | `propertyId` أو `projectId` إلزامي |
| PATCH/DELETE | `/real-estate/buildings/:id` | create/delete | |

**سؤال للقائد:** المخطط بيقول `RemProject > RemPhase > RemFloor` بينما `RemBuilding` و`RemUnit` قايمين على `RemProperty`. إيه العلاقة النهائية: هل `RemProperty` بتفضل الجذر (والـproject مرحلة أعلى منها)، ولا `RemProject` بيستبدلها؟ الفرونت محتاج يعرف يعرض شجرة واحدة ولا اتنين. **ده أهم بند في المستند** — من غيره شجرة المشروع في الشاشة مش قابلة للتصميم.

---

## ٢. الوحدات وشبكة التوفر (S1)

| Method | Path | الصلاحية | ملاحظات |
|---|---|---|---|
| GET | `/real-estate/units` | view | فلاتر: `propertyId`, `buildingId`, `floorId`, `unitType`, `occupancyStatus`, `operationalStatus`, `furnished`, `bedrooms`, `minRent`, `maxRent`, `q`. `sort` = `code\|area\|askingRent\|createdAt`. items: `id, code, name, nameAr, unitType, area, bedrooms, bathrooms, occupancyStatus, operationalStatus, askingRent, suggestedSalePrice, currency, buildingName, floorName` |
| POST | `/real-estate/units` | create | |
| GET | `/real-estate/units/:id` | view | تفصيل + العقد النشط + آخر قراءات العدادات |
| PATCH | `/real-estate/units/:id` | create | |
| DELETE | `/real-estate/units/:id` | delete | 409 لو عليها عقد نشط |
| POST | `/real-estate/units/:id/hold` | create | `maintenanceHold=true` مع `note` |
| POST | `/real-estate/units/:id/release-hold` | create | |
| GET | `/real-estate/availability` | view | **مقترح**: شبكة التوفر. `propertyId` أو `projectId` إلزامي + `from`/`to`. الرد: `{ floors: [{ id, name, units: [{ id, code, unitType, occupancyStatus, askingRent, currency, leaseEndDate }] }] }` — من غير ترقيم (الشبكة كاملة)، وبيتقصّر على مشروع واحد. |

---

## ٣. الملاك والحصص وكشوف المالك + الخدمات والعدادات (S2)

| Method | Path | الصلاحية | ملاحظات |
|---|---|---|---|
| GET | `/real-estate/owners` | view | `q` (name/nationalId), `ownerType`, `sort=name\|sharePercent\|createdAt`. items: `id, ownerName, ownerType, phone, email, propertiesCount, totalSharePercent` |
| POST | `/real-estate/owners` | create | |
| GET/PATCH/DELETE | `/real-estate/owners/:id` | view/create/delete | 409 لو عليه كشوف/عقود |
| GET | `/real-estate/properties/:id/ownerships` | view | حصص الملكية |
| PUT | `/real-estate/properties/:id/ownerships` | approve | **مقترح**: استبدال كامل للقايمة (أسهل من diff). مجموع `sharePercent` = 100 بالظبط، وإلا 400 بـ`errors: { "ownerships": ["shares must total 100"] }` |
| GET | `/real-estate/owner-statements` | view | `ownerId`, `propertyId`, `status`, `from`, `to` |
| POST | `/real-estate/owner-statements` | approve | توليد كشف لفترة |
| GET | `/real-estate/owner-statements/:id` | view | بنود الكشف (إيراد/مصروف/حصة) |
| POST | `/real-estate/owner-statements/:id/approve` | approve | |
| GET/POST | `/real-estate/service-charges` | view/approve | `propertyId`, `unitId`, `period`, `status` |
| POST | `/real-estate/service-charges/:id/approve` | approve | |
| GET/POST | `/real-estate/meter-readings` | view/create | `unitId`, `meterType`, `from`, `to` |
| PATCH | `/real-estate/meter-readings/:id` | create | تصحيح قراءة |

---

## ٤. المبيعات (S3)

| Method | Path | الصلاحية | ملاحظات |
|---|---|---|---|
| GET | `/real-estate/leads` | view | `q`, `status`, `source`, `assignedToId`, `propertyId`, `from`, `to`, `sort=createdAt\|updatedAt\|score` |
| POST/GET/PATCH | `/real-estate/leads`, `/:id` | create/view/create | |
| POST | `/real-estate/leads/:id/status` | create | `{ status, note }` — انتقالات مسموحة من السيرفر، غيرها 400 |
| GET/POST | `/real-estate/viewings` | view/create | `leadId`, `unitId`, `from`, `to`, `outcome` |
| POST | `/real-estate/viewings/:id/complete` | create | `{ outcome, note }` |
| GET/POST | `/real-estate/offers` | view/create | `leadId`, `unitId`, `status` |
| POST | `/real-estate/offers/:id/accept` · `/reject` · `/withdraw` | approve | |
| GET/POST | `/real-estate/reservations` | view/approve | `unitId`, `status` |
| POST | `/real-estate/reservations/:id/convert` | approve | يحوّل لحجز بيع/عقد |
| POST | `/real-estate/reservations/:id/cancel` | approve | |
| GET/POST | `/real-estate/sale-contracts` | view/create | `q`, `status`, `propertyId`, `unitId`, `buyerId`, `from`, `to` |
| GET | `/real-estate/sale-contracts/:id` | view | + `installments[]` + `payments[]` |
| PATCH | `/real-estate/sale-contracts/:id` | create | مسودة فقط |
| POST | `/real-estate/sale-contracts/:id/activate` | approve | 409 لو الوحدة عليها عقد بيع/إيجار نشط |
| POST | `/real-estate/sale-contracts/:id/cancel` | approve | `{ reason }` — قيود عكسية |
| GET | `/real-estate/commissions` | view | `agentId`, `status`, `from`, `to` |
| POST | `/real-estate/commissions/:id/approve` | approve | |

---

## ٥. الإيجارات والتحصيل والصيانة (S4)

| Method | Path | الصلاحية | ملاحظات |
|---|---|---|---|
| GET | `/real-estate/leases` | view | `q` (tenant/unit/property), `status`, `propertyId`, `unitId`, `from`, `to`, `sort=startDate\|endDate\|annualRent\|createdAt` |
| POST/GET/PATCH | `/real-estate/leases`, `/:id` | create/view/create | |
| POST | `/real-estate/leases/:id/activate` | approve | **[قائم]** ذرّي: يرفض تعارض عقد نشط على نفس الوحدة (`409`)، يولّد الأقساط والوديعة، يعلّم الوحدة مشغولة |
| POST | `/real-estate/leases/:id/terminate` | approve | `{ terminatedAt, reason }` |
| POST | `/real-estate/leases/:id/renew` | approve | يعمل عقد جديد مرتبط |
| GET | `/real-estate/installments` | view | `leaseId`, `status`, `dueFrom`, `dueTo`, `overdueOnly` |
| GET | `/real-estate/payments` | collect | `leaseId`, `method`, `from`, `to` |
| POST | `/real-estate/payments` | collect | **[قائم]** `idempotencyKey` إلزامي + توزيع على الأقساط في transaction |
| GET | `/real-estate/deposits` | deposits | `leaseId`, `status` |
| POST | `/real-estate/deposits/:id/refund` | deposits | `{ amount, reason }` |
| POST | `/real-estate/deposits/:id/deduct` | deposits | `{ amount, reason }` |
| GET | `/real-estate/arrears` | collect | **مقترح**: متأخرات مجمّعة لكل عقد + أعمار الدين (`0-30`, `31-60`, `61-90`, `90+`). الرد: `{ items:[{ leaseId, tenantName, unitCode, dueAmount, paidAmount, overdueAmount, oldestDueDate, bucket }], totals:{...}, total, page, limit }` |
| GET/POST | `/real-estate/maintenance-requests` | view/create | `q`, `status`, `priority`, `propertyId`, `unitId`, `assignedToId` |
| GET/PATCH | `/real-estate/maintenance-requests/:id` | view/create | |
| POST | `/real-estate/maintenance-requests/:id/status` | create | `{ status, note, cost? }` — انتقالات محكومة بالسيرفر |
| GET/POST | `/real-estate/expenses` | view/approve | **[قائم]** + `POST /:id/approve` **[قائم]** |
| GET/POST | `/real-estate/inspections` | view/create | **[قائم]** |

---

## ٦. التقارير (S5)

كلها `GET` بصلاحية `export` (و`view` للعرض) وباراميترات `from`/`to` + فلتر المشروع:

| Path | الرد |
|---|---|
| `/real-estate/reports/occupancy` | إشغال لكل مشروع/مبنى: `{ items:[{ propertyId, propertyName, totalUnits, occupied, vacant, hold, occupancyRate }], totals }` |
| `/real-estate/reports/sales` | `{ items:[{ period, contractsCount, contractedValue, collectedValue, currency }], totals }` |
| `/real-estate/reports/collection` | `{ items:[{ period, due, collected, collectionRate }], totals }` |
| `/real-estate/reports/arrears` | نفس شكل `/arrears` بس مجمّع حسب المشروع |
| `/real-estate/reports/project-profitability` | `{ items:[{ projectId, name, revenue, expenses, net, margin }], totals }` |
| `/real-estate/reports/owner-statement/:ownerId` | كشف مالك للفترة (نفس `/owner-statements/:id` لكن محسوب على الطاير) |

**سؤال للقائد:** التقارير بترجّع أرقام محسوبة في السيرفر ولا الشاشة بتحسب من قوايم؟ اقتراحي: السيرفر يحسب، عشان الأرقام تفضل صح مع الـpagination. لو السيرفر مش هيحسب، لازم قايمة "كل السجلات" بترقيم كبير — وده مش مقبول على مشروع فيه آلاف الأقساط.

---

## ٧. شاشات S6 ← الـendpoints

| الشاشة | بتقرأ من | بتكتب في |
|---|---|---|
| قايمة المشاريع | `GET /projects` | — |
| تفصيل المشروع (شجرة مراحل/أدوار/مباني/وحدات) | `GET /projects/:id`, `GET /phases`, `GET /floors`, `GET /buildings` | `POST/PATCH/DELETE` لكل مستوى |
| شبكة التوفر | `GET /availability` | `POST /units/:id/hold` |
| قايمة الوحدات | `GET /units` (+فلاتر/ترتيب/ترقيم) | `POST/PATCH/DELETE /units` |
| فورم الوحدة | `GET /units/:id` + `GET /buildings` (للقوائم) | `POST/PATCH /units` |
| تفصيل الوحدة | `GET /units/:id`, `GET /leases?unitId`, `GET /meter-readings?unitId` | — |
| الملاك | `GET /owners` | `POST/PATCH/DELETE /owners` |
| حصص الملكية | `GET /properties/:id/ownerships` | `PUT /properties/:id/ownerships` |
| كشوف الملاك | `GET /owner-statements` | `POST /owner-statements`, `POST /:id/approve` |
| الخدمات والعدادات | `GET /service-charges`, `GET /meter-readings` | `POST` + `POST /:id/approve` |
| ليدز المبيعات | `GET /leads` | `POST/PATCH`, `POST /:id/status` |
| معاينات وعروض | `GET /viewings`, `GET /offers` | `POST`, `POST /:id/complete\|accept\|reject` |
| حجوزات | `GET /reservations` | `POST`, `convert`, `cancel` |
| عقود البيع | `GET /sale-contracts` | `POST/PATCH`, `activate`, `cancel` |
| تفصيل عقد بيع | `GET /sale-contracts/:id` | — |
| عمولات | `GET /commissions` | `POST /:id/approve` |
| عقود الإيجار | `GET /leases` | `POST/PATCH`, `activate`, `terminate`, `renew` |
| تفصيل عقد إيجار | `GET /leases/:id` (مع الأقساط) | — |
| تسجيل دفعة | `GET /installments?leaseId` | `POST /payments` |
| الودائع | `GET /deposits` | `refund`, `deduct` |
| التحصيل والمتأخرات | `GET /arrears` | `POST /payments` |
| طلبات الصيانة | `GET /maintenance-requests` | `POST/PATCH`, `POST /:id/status` |
| المصروفات | `GET /expenses` | `POST`, `approve` |
| المعاينات | `GET /inspections` | `POST` |
| التقارير الستة | `/reports/*` | — (تصدير لو `export`) |

---

## ٨. الطلبات اللي محتاجها الفرونت ومش في نطاق S1–S5 كما هو مكتوب

1. **`exceptionFactory` لأخطاء الحقول** في `src/app-setup.ts` (ملك القائد) — بدونه الفورمات مش هتقدر تحط الخطأ تحت الحقل.
2. **`q` و`sort` كاصطلاح موحّد** على كل قوايم العقارات (المستند الحالي مالوش اصطلاح ترتيب).
3. **`GET /real-estate/availability`** (شبكة التوفر) — الشاشة الأساسية في الموديول ومش موجودة في أي شريحة.
4. **`GET /real-estate/arrears`** بأعمار الدين — مش في S4 كما هو مكتوب ("تحصيل ومتأخرات" بدون endpoint).
5. **عدادات في عناصر القوايم** (`unitsCount`, `occupancyRate`, `overdueAmount`) — بدونه كل صف في القايمة هيعمل N+1 من الفرونت.
6. **قوايم للاختيار في الفورمات** (`GET /real-estate/lookups?type=properties|units|owners|leads` أو `?limit=100&q=` على المورد نفسه) — الفورم محتاج يختار وحدة/مالك من غير ما يحمّل كل السجلات.
7. **`GET /entitlements` يرجّع atoms المستخدم** — عشان الشاشة تخفي الأكشنز من غير صلاحية قبل ما تضرب 403.

## ٩. أسئلة مفتوحة (محتاجة رد القائد قبل البناء)

1. علاقة `RemProperty` بـ`RemProject/RemPhase/RemFloor` — شجرة واحدة ولا اتنين؟ (§١)
2. هل الأرقام المجمّعة (عدّادات، تقارير، متأخرات) تتحسب في السيرفر؟ (§٦)
3. شكل أخطاء الحقول: هل هيتعمل `exceptionFactory` زي §٠.٥ ولا الفرونت يشتغل بـ`message` نص واحد؟
4. حذف: أرشفة ولا حذف فعلي لكل مورد؟ (§٠.٧)
5. الـ`sort` المسموح لكل مورد — هل الجداول اللي فوق مقبولة؟

---

_أي بند اتغيّر بعد الاعتماد، الفرونت بيتحدّث معاه في نفس اليوم — مفيش شاشة بتتبني على عقد قديم._
