# S4 — الإيجارات والتحصيل والصيانة (leasing · collection · maintenance)

**الفرع:** `slice/re-leasing` متفرّع من `feat/module-platform` · **المالك:** وكيل S4 · **مفيش merge ولا deploy.**
_آخر تحديث: ١٨ ديسمبر ٢٠٢٦._

## الملفات المملوكة

```
src/real-estate/leasing/{leasing.module,leases.controller,leases.service,schedule}.ts
src/real-estate/leasing/support/query.ts          (q / sort / pagination / Decimal helpers)
src/real-estate/leasing/dto/leasing.dto.ts
src/real-estate/collection/{collection.module,collection.controller,collection.service}.ts
src/real-estate/collection/dto/collection.dto.ts
src/real-estate/maintenance/{maintenance.module,maintenance.controller,maintenance.service}.ts
src/real-estate/maintenance/dto/maintenance.dto.ts
test/real-estate-s4.e2e-spec.ts
```

ملف واحد خارج المجلدات دي اتلمس: `src/real-estate/real-estate.module.ts` — تسجيل الكنترولرات الجديدة **قبل** `RealEstateController` القديم، لأن Nest بيحل المسار لأول كنترولر مسجّل. لازم القائد يعرف: القديم لسه فيه `leases/payments/deposits/inspections/expenses`، ومين ما يتشالش/يتقسم، أي مسار مشترك بياخده الجديد بترتيب التسجيل ده.

## الـendpoints (تحت `/api/v1/real-estate`، `@RequireModule("real_estate")`)

| Method | Path | الصلاحية |
|---|---|---|
| GET | `/leases` · `/leases/:id` | `real_estate.view` |
| POST · PATCH · DELETE | `/leases` · `/leases/:id` | `create` · `create` · `delete` (مسودة فقط) |
| POST | `/leases/:id/activate` · `/terminate` · `/renew` | `approve` |
| GET | `/tenants` | `view` |
| GET · POST | `/inspections` | `view` · `create` |
| GET | `/installments` | `view` |
| GET · POST | `/payments` | `collect` |
| POST | `/payments/:id/reverse` | `collect` |
| GET · POST | `/deposits` · `/deposits/:id/refund` · `/deposits/:id/deduct` | `deposits` |
| GET | `/receipts` · `/arrears` | `collect` |
| GET | `/leases/:id/late-fees` | `view` |
| GET · POST · PATCH | `/late-fee-policies` · `/:id` | `view` · `approve` |
| POST | `/collection/reminders` | `collect` |
| GET · POST · PATCH · DELETE | `/maintenance-requests` · `/:id` · `/:id/status` | `view` · `create` · `create` · `delete` |

`GET /real-estate/arrears` (أعمار الدين 0-30 / 31-60 / 61-90 / +90) — **ملك S4**، مع `totals` و`buckets` و`lateFeeAmount` محسوب على السيرفر من السياسة.

## القواعد الملزمة — إزاي اتنفذت

- **عقد إيجار نشط واحد لكل وحدة:** القيد في الداتابيز (`RemLease_one_active_per_unit` partial unique index) + `activate` بيترجم P2002 لـ`409`. مُختبر بـ٤ تفعيلات متوازية لنفس الوحدة: واحد 200 و٣×409، وصف واحد `active` في الداتابيز.
- **جدول الإيجار = إجمالي العقد بالظبط:** كل قسط `ROUND_DOWN` لـ٢ خانة والأخير بياخد الباقي، فالمجموع `100000.00` بالظبط (مُختبر على ١٢ قسط).
- **الدفعات المرحّلة ممنوع تتعدل/تتحذف:** مفيش PATCH/DELETE على `/payments`. التصحيح بقيود عكسية `POST /payments/:id/reverse` (قسط سلبي + استرجاع الأقساط + `original.status = reversed`)، والعكس التاني `409`.
- **`idempotencyKey` إلزامي** وفريد لكل شركة: نفس المفتاح مرتين بيرجّع نفس الدفعة (`idempotentReplay: true`) بدون خصم مزدوج.
- **تزامن الدفعات:** `SELECT … FOR UPDATE` على أقساط العقد جوه الـtransaction، فالدفعتين المتزامنتين مش بيصرفوا نفس المتبقي.
- **الغرامة على السيرفر:** `lateFeeFor(policy, remaining, daysOverdue)` — `graceDays`، `percent|fixed`، `maxFee`، `appliesTo`. الفرونت مش بيبعت غرامة.
- **الغلاف/الترقيم/البحث:** `{data,message}` من الـinterceptor، `{items,total,page,limit}`، `q`، `sort=<field>:<asc|desc>` بقائمة مسموحة (حقل غير مسموح = 400). المال `Decimal` كنص، التواريخ ISO.
- **عزل المستأجرين:** كل استعلام بـ`companyId`؛ قراءة عقد شركة تانية = 404، ودفعة عليها = 400.

## الاختبارات (قاعدة `darrow_test` حقيقية، HTTP حقيقي)

```
NODE_ENV=test DATABASE_URL=postgresql://darrow@127.0.0.1:5433/darrow_test \
E2E_DISPOSABLE_DB=true E2E_ALLOW_DB_WRITES=true E2E_EXPECTED_DB=darrow_test \
PATH=~/node24/bin:$PATH node --experimental-vm-modules node_modules/jest/bin/jest.js \
  --config test/jest-e2e.json --runInBand --forceExit --testPathPatterns=real-estate-s4
```
**النتيجة: 6/6 passed** (دورة عقد كاملة + الجدول بالظبط · تفعيل متزامن · دفعات جزئية/idempotent/عكسية · أعمار الدين والغرامة · صيانة→مصروف · عزل مستأجرين).
`npm run build` = PASS.

## مكتشفات لازم القائد يعرفها

1. **`harness` في `test/helpers/e2e-harness.ts` بيكسر كل الاختبارات:** بيحفظ الإيميل بـ`label` كبير (`e2e-A-…`) وlogin بيعمل `normalizeEmail` (lowercase) ⇒ `401 Invalid credentials`. الحل في اختباري: labels صغيرة (`a`/`b`). الإصلاح المقترح للقائد: `.toLowerCase()` على الإيميل جوه `provisionTenant`.
2. **`darrow_test` محتاجة `npx tsx prisma/seed.ts`** (RBAC 117 atom / 490 grant) وإلا كل POST بيرجع `403 Missing permissions`.
3. **`status = 'renewed'` جوه الـpartial unique index** معناه إن العقد المتجدّد لسه محتل الوحدة، فالعقد الجديد ما يقدرش يبقى `active` وهو موجود. الحل الحالي: `renew` بيعمل مسودة، و`activate` بيقفل السابق بـ`expired` لو `endDate <= startDate` وإلا 409. محتاج قرار: إما `renewed` يخرج من الـindex، أو نستخدم `expired` بس.
4. **`RemLease` مفيهاش `renewedFromId`** — الربط بين العقد والبديل مسجّل في `AuditLog` فقط. طلب schema للقائد لو الفرونت محتاج العمود.
5. **"مستأجرين" مش موديل** — `RemLease` فيها `tenantName/tenantPhone/tenantEmail/tenantCustomerId`؛ `/tenants` بيجمّعهم من العقود. لو المطلوب ملف مستأجر مستقل (بيانات، مستندات، تاريخ) ده موديل جديد للقائد.
6. **`RemReceipt.paymentId` فريد** — إيصال واحد لكل دفعة؛ العكس بيعمل قيد `REV-` بدون إيصال (مش بيصدر إشعار دائن).
7. **جدول الإيجار مش بيتخزن فيه `escalation`** — الزيادة السنوية بتتطبق عند التجديد (`escalationPercent` على `POST /leases/:id/renew`)، لأن `RemLease` مفيهاش عمود زيادة.

## مفتوح / مش متعمل

- تصدير PDF للإيصالات وكشف المتأخرات (محتاج قرار مكتبة، مش في نطاق الباك).
- كشف المالك المرتبط بالمصروفات (S2/S5) — الصيانة بتسجل `RemExpense` وخلاص.
- فحص الخروج مربوط بالوديعة (خصم تلقائي من نتائج الفحص) — دلوقتي الخصم يدوي بـ`/deposits/:id/deduct`.
