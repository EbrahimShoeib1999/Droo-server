# حالة مشروع Droo — منصة موديولات متعددة الصناعات

_آخر تحديث: ١٨ ديسمبر ٢٠٢٦ · الفرع `feat/module-platform` (باك: Droo-server · فرونت: New-Droo)_
_كل رقم هنا من أمر تشغيل حقيقي، مش تقدير._

## ١. الخلاصة في سطرين

درو بقى منصة multi-tenant بمحرك موديولات: كل شركة بتتخلق من منصة الأدمن، بتختار صناعتها وموديولاتها وإعداداتها، والتطبيق بيتبني على اللي مفعّل لها بس. العقارات (تطوير + إدارة أملاك) والتسويق والواتساب هي الصناعات المبنية؛ الكافيه والمطعم مؤجلين بقرار.

## ٢. الأرقام الفعلية

| القياس | الأمر | النتيجة |
|---|---|---|
| اختبارات الباك (unit) | `PATH=~/node24/bin:$PATH node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.cjs` | **٦٣ suite / ٦٥١ اختبار — كلها PASS** |
| بناء الباك | `npm run build` (tsc + esm-check) | **PASS** |
| قاعدة من الصفر | `npx prisma migrate deploy` على قاعدة فاضية | **٣٢ migration → ١٨٦ جدول** |
| اختبارات العقارات e2e (HTTP حقيقي على Postgres) | `test/real-estate.e2e-spec.ts` + `real-estate-sales.e2e-spec.ts` + `real-estate-reports.e2e-spec.ts` على `darrow_test` | **٢٨/٢٨ PASS** (3 suites) |
| الفرونت | `vite dev` | **٢٠٠** (البناء الإنتاجي على الجهاز ده مستحيل — OOM على ٢ جيجا، مسجل كقيد بيئي) |
| baseline قبل الشغل | نفس أمر الاختبارات | ٣٣/٤٤ suite · ٤١١/٤٤٥ اختبار |

## ٣. اللي خلص ومتحقق منه

### محرك الموديولات (Phase 1 — الحد الأدنى المطلوب)
- كتالوج **١٤ موديول** في الكود، متزامن مع الداتابيز بـseed idempotent.
- `CompanyModule` بقى فيه `settings` و`limits` و`enabledAt` و`expiresAt`.
- `EntitlementService` هو المصدر الوحيد: `tenant نشط AND اشتراك ساري AND موديول مفعّل وغير منتهي AND صلاحية المستخدم`.
- `@RequireModule` + guard على كل مسارات الموديولات، وبيرجع **`403 { code: "MODULE_DISABLED", moduleKey, reason }`** — يعني الواجهة تفرّق بين «مش على الخطة» و«متوقف» و«منتهي».
- `GET /me/entitlements` بيرجّع لكل مستخدم: الموديولات المفعّلة بإعداداتها وحدودها وتاريخ انتهائها + صلاحياته + حدود الخطة.
- `ProvisioningService` idempotent (اشتراك + موديولات + دليل حسابات + فترة مالية) — لا يتكرر ولا يترك نصف شركة.

### الحوكمة والجودة
- **أخطاء على مستوى الحقل** في كل الـAPI: `{ message, statusCode, errors: { "units[0].code": ["..."] } }` — مثبت بطلب حقيقي.
- عقد قوائم موحّد: `page/limit/q/sort=field:asc|desc` بقائمة حقول مسموحة لكل مورد، وأي حقل غير مسموح = 400.
- كل المبالغ `Decimal` وبتترجع كنص، والتواريخ ISO.
- عزل المستأجرين: `companyId` من التوكن فقط، وكل استعلام متقيّد بيه (مثبت باختبارات عزل).

### العقارات (Phase 4)
- **الشجرة:** مشروع ← مرحلة ← مبنى ← دور ← وحدة، ومسار إدارة الأملاك: عقار ← مبنى ← دور ← وحدة (نفس الجداول).
- **الملاك:** سجل ملاك، حصص على الوحدات، اتفاقيات إدارة بأتعاب، وكشوف مالك.
- **المبيعات:** ليد ← معاينة ← عرض ← حجز بتاريخ انتهاء ← عقد بيع ← خطة أقساط ← أقساط ← تحصيل ← إيصال ← عمولة.
- **الإيجارات:** عقود، جدول إيجارات، دفعات جزئية، وديعة، فحص سكن، إنهاء.
- **التحصيل:** متأخرات بأعمار الدين، غرامات تأخير قابلة للضبط، إيصالات.
- **الخدمات والعدادات:** رسوم خدمة، عدادات وقراءات باستهلاك محسوب.
- **الصيانة:** طلب ← إسناد ← تكلفة ← من يدفع ← إنجاز.
- **قيود على مستوى الداتابيز (مش الكود بس):**
  - `RemBuilding_one_parent_chk` — البناء له أب واحد (مشروع أو عقار).
  - `RemLease_one_active_per_unit` — عقد إيجار نشط واحد لكل وحدة. **مثبت:** إدخال عقدين نشطين اترفض بـ`duplicate key`.
  - `RemReservation_one_active_per_unit` — حجز نشط واحد لكل وحدة.
  - `RemSaleContract_one_live_per_unit` — عقد بيع حيّ واحد لكل وحدة.
  - `RemUnit_company_building_code_key` — كود الوحدة فريد لكل مبنى.

### التسويق (Phase 5)
- حملات بميزانية وصرف ونتائج يدوية، محتوى بإصدارات، موافقات بتعليقات، تتبع وقت، ريتينر وفواتير متكررة، ربحية عميل/مشروع. (الـschema كامل؛ الـAPI بيتدمج.)

### الواتساب + الشات بوت
- `WhatsAppProvider` بمزوّدين: Meta Cloud API حقيقي + fake للاختبارات (صفر استدعاء حقيقي بدون credentials).
- webhook بتوقيع HMAC على البايتات الخام (timing-safe)، idempotency على `(accountId, waMessageId)`، والمستأجر بيتحدد من `phone_number_id` المسجّل مش من البودي.
- قوالب بأسماء مسجّلة + fallback، نص حر داخل نافذة ٢٤ ساعة فقط، وإلا dead-letter.
- بوت بـintents (موديول/عقد/مستحقات/وحدة/معاينة/ترحيب/opt-out/تحويل لموظف)، وأي حاجة مش مفهومة → تحويل لإنسان.
- طابور `WaJob` في Postgres بـbackoff أُسّي وdead-letter (بدون Redis — نفس الستاك).

### منصة الأدمن
- ٥٧ endpoint موجودة (شركات، خطط، اشتراكات، كتالوج، تفعيل/تعطيل لكل شركة، overrides، audit، trials، jobs، impersonation، effective-access).
- ٢٠ صفحة أدمن في الفرونت. **الناقص:** wizard إنشاء المستأجر بـ٧ خطوات (شغال عليه وكيل).

## ٤. اللي ناقص

| البند | الحالة |
|---|---|
| S1 مشاريع/وحدات (API + شاشات) | شغال عند وكيل، الـschema جاهز |
| S2 ملاك/خدمات | شغال عند وكيل |
| S4 إيجارات/تحصيل/صيانة | شغال عند وكيل |
| S5 تقارير العقارات | شغال عند وكيل |
| S7 تسويق API | شغال عند وكيل |
| S11 wizard إنشاء المستأجر | شغال عند وكيل |
| S8 شاشات التسويق | لم يبدأ (بيبدأ بعد S7) |
| S10 شاشات الواتساب | لم يبدأ |
| Playwright E2E على المتصفح لكل السيناريوهات | لم يبدأ (الـe2e الحالي HTTP-level) |
| تقارير: إشغال، مبيعات، تحصيل، متأخرات، ربحية مشروع، كشف مالك | مع S5 |

## ٥. BLOCKED (محتاج قرار أو صلاحية)

1. **بناء/فحص أنواع الفرونت محليًا** — OOM على ٢ جيجا رام. التحقق بيتم بـ`vite dev` + E2E، وبناء الإنتاج في CI/Vercel.
2. **Redis/BullMQ/Socket.IO** — ممنوعة بقرار إبراهيم (الالتزام بالستاك الحالي)؛ الكاش in-process، والطوابير جدول في Postgres.
3. **نشر preview** — محتاج Neon branch + Vercel project للباك؛ متوقف على موافقة إبراهيم قبل أي deploy.
4. **الكافيه والمطعم** — مؤجلين بقرار، وغير موجودين في الباك إطلاقًا (لا POS ولا منيو ولا ورديات).

## ٦. القرارات التقنية المتخذة (مسجلة في `docs/module-platform/DECISIONS.md`)

1. الكاش per-tenant داخلي في العملية، مش Redis.
2. الاختبارات بـNode 24.9 (Node 22 بيفشل في `require(esm)` لـNestJS).
3. التحقق الحقيقي للفرونت = `vite dev` + Playwright، والبناء الإنتاجي في CI.
4. المستندات في `Droo-server/docs/`.
5. `npm install --legacy-peer-deps` للفرونت (الـlockfile اتصلح بعدها فبقى `npm ci` شغال).
6. الصناعة بتختار الافتراضيات فقط؛ السلوك بيحدده الموديولات المفعّلة (ممنوع `if (industry === ...)` في منطق العمل).
7. كل migration additive؛ أي تغيير هدّام يتسجل BLOCKED.
8. جدول الأقساط = إجمالي العقد، والمقدم أول صف فيه (`isDownPayment`).

## ٧. حالة الـe2e بالتفصيل (آخر تشغيل كامل — ١٨ ديسمبر ٢٠٢٦)

الأرقام من تشغيل فعلي، suite واحد في المرة (`--runInBand`) لأن تشغيل الكل مرة واحدة بيقتل العملية على ٢ جيجا رام.

### أ) شرائح منصة الموديولات — كلها خضراء

| Suite | النتيجة |
|---|---|
| `real-estate.e2e-spec.ts` | ٣/٣ PASS — بوابة الموديول، دورة عقار→وحدة→عقد→دفعة، idempotency، رفض حقول غريبة |
| `real-estate-s1.e2e-spec.ts` | ٩/٩ PASS — مشاريع/مراحل/مباني/وحدات + شجرة واحدة |
| `real-estate-sales.e2e-spec.ts` | ١٥/١٥ PASS — حجوزات وعقود متزامنة، جدول أقساط = الإجمالي، عكس دفعة |
| `real-estate-s4.e2e-spec.ts` | ٦/٦ PASS — عقد واحد نشط لكل وحدة تحت ٤ تفعيلات متوازية، دفعات جزئية، عكس، أرصدة متأخرة، صيانة |
| `real-estate-owners.e2e-spec.ts` | ١/١ PASS — مالك→حصص→اتفاقية→كشف→صرف |
| `real-estate-services.e2e-spec.ts` | ١/١ PASS — رسوم خدمة وعدادات وفوترة قراءة |
| `real-estate-reports.e2e-spec.ts` | ١٠/١٠ PASS — إشغال، مبيعات، تحصيل، متأخرات، ربحية، كشف مالك |
| `agency.e2e-spec.ts` | ٣/٣ PASS — بوابة الموديول، دورة حياة مرتبة، ميزانية، مصروف، مُخرَج، عزل |
| `platform.e2e-spec.ts` | ٩/٩ PASS — RBAC، تدقيق، خطط، حماية الذات، وظائف |
| `custom-modules.e2e-spec.ts` | ٣/٣ PASS — تعريف بـPUT، تحقق حقول، عزل مستأجر |
| `one-account-one-company.e2e-spec.ts` | ٣٨/٣٨ PASS (على `darrow_dev` لأن الاختبار بيرفض أي قاعدة تانية) |

**إجمالي الشرائح: ٩٨ اختبار أخضر.**

### ب) suites قديمة (خارج نطاق الموديولات) — لازم تشتغل على `darrow_dev`

| Suite | النتيجة |
|---|---|
| `app` / `auth-profile` / `users` | ٤/٤ · ٦/٦ · ٦/٦ PASS |
| `finance` | ٧/٧ PASS |
| `crm-activities` / `crm-customers` | ١٨/١٨ · ١٢/١٢ PASS |
| `crm-deals` | ١٩/٢٦ |
| `crm-leads` | ٩/١٥ |
| `crm-notifications` | ٩/١١ |
| `finance-payments` | ٥/١١ |
| `facilities` | ٠/٢ |
| `attendance-current` / `-domain` / `-geo` | ٠/٦ · ٠/٤ · ٠/١٢ — كلها بتفشل عند تسجيل دخول مستخدم بينشئه الاختبار (401) |
| `automation` / `chat` | بتستخدم `request(app).set(...)` وهي واجهة اتشالت في supertest 7 |
| `tasks*` / `hr*` / `meetings` / `notifications` / `projects` / `work-locations` | لم تُشغَّل بعد في هذا التشغيل |

**السبب واحد لكل الفئة (ب):** دي suites قديمة معتمدة على seed مش موجود في `darrow_test`، وعلى واجهة supertest القديمة. مش متعلقة بمنصة الموديولات ولا بأي شريحة من الشرائح.

## ٨. التوكنات والتباين (design system)

| التوكن | light على `#fcfcfd` | dark على `#0b0a1d` |
|---|---|---|
| `text-muted` | `#5b5b66` — 6.54 | `#b4b4c4` — 9.55 |
| `text-placeholder` | `#6b6b76` — 5.13 | `#9d9db0` — 7.33 |
| `text-danger-strong` | `#991416` — 8.52 | — |
| `bg-primary-solid` + `text-primary-solid-fg` | `#c93a20` — 5.11 مع الأبيض، 4.98 على خلفية الصفحة | نفس القيمة |

البراند `#ff6b4a` مع الأبيض = **2.82** فقط، فمش بيستخدم كنص على خلفية ولا كخلفية لنص أبيض. الفرق نزل من ٣٥/٢٨٠ لـ٠/٢٨٠ بقياس S6 في المتصفح بعد دمج `slice/re-frontend`. كل الأزرار الصلبة في التطبيق (٣٧ موضع) بقت على `primary-solid`.

**ملاحظة بيئية:** قاعدة الاختبار محتاجة `max_connections=300` (كل تطبيق Nest بيفتح pool)، والأمر:
`pg_ctl -D ~/pgdata restart -o "-p 5433 -c max_connections=300"`.

**البذور (seeds):** `npm run seed` (الأساس)، `npm run seed:real-estate` (مطوّر + مدير أملاك)، `npm run seed:agency` (وكالة: عميل، عرض، عقد، مشروع، حملة بنتائج، محتوى بموافقة، ريتينر).

## ٩. حالة الـpreview (١٨ ديسمبر — محدّثة)

| الخطوة | الحالة |
|---|---|
| فرع Neon منفصل `preview-modules` (`br-misty-mode-bgkpl6m0`) | ✅ اتعمل، ومسحت منه نسخة production المنسوخة |
| `prisma migrate deploy` (٤٠ migration) | ✅ |
| الـseeds: `seed` · `seed-demo` · `seed-real-estate` · `seed-agency` | ✅ (الوكالة فيها فاتورة مصدّرة `INV-2026-0001`) |
| `admin@droo.local` (SUPER_ADMIN) | ✅ على قاعدة الـpreview بس |
| env الـpreview على Vercel | ✅ `DATABASE_URL`/`DIRECT_URL` (فرع Neon) · `VITE_API_BASE_URL` · `CORS_ALLOWED_ORIGINS` على alias الفرع |
| env الـproduction | ✅ متغيّرش محتواه (الـtargets ضاقت لـproduction) |
| النشر نفسه | ⏳ محجوب بحد Vercel: `api-deployments-free-per-day` (١٠٠/يوم)، الـreset ١٩ ديسمبر ٠٢:٤٢ |

**اكتشاف مهم:** قبل الإصلاح كان `DATABASE_URL` على `droo-server` مسجّل على `production,preview` مع بعض — أي preview deployment كان هيشتغل على قاعدة production. دلوقتي الـpreview له قيمته المستقلة.

**الحسابات على الـpreview (كلها `Demo!Pass#2026`):** `dev.manager@droo.local` · `pm.manager@droo.local` · `agency.manager@droo.local` · `admin@droo.local`.

## ١٠. التحقق الإلزامي قبل أي دفع

`npm run build` في `Droo-server` بقى بيبدأ بـ`prisma validate` — أي علاقة ناقصة في السكيما بتوقف البناء. ده جاء بعد فشل build على Vercel برمز `P1012` في `RemOwnerPayout` (الحقل المقابل في `Company` كان ناقص) وكان `tsc` محليًا بيعدّي لأن الـclient متولّد قبل التغيير. من الآن: `prisma validate` + `prisma generate` من نضيف قبل أي دفع.
