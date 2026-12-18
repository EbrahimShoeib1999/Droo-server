# تقدم قطعة الواتساب (S9 + S10) — بلوك الوكيل

**الفرع:** `slice/whatsapp` متفرّع من `feat/module-platform` · **المرجع:** `docs/SPLIT.md`
_آخر تحديث: ١٨ ديسمبر ٢٠٢٦_

## الحالة

| البند المطلوب | الحالة | الملفات |
|---|---|---|
| ١. `WhatsAppProvider` معزول + Meta Cloud API + Fake | ✅ | `src/whatsapp/provider/**` |
| ٢. outbound بالقوالب (فاتورة/إيصال/تحصيل/إيجار/معاينة/حجز) + fallback | ✅ | `src/whatsapp/outbound/**`, `src/whatsapp/templates/**` |
| ٣. inbound webhook: توقيع + idempotency + تخزين + ربط tenant بالرقم المسجّل | ✅ | `src/whatsapp/inbound/**` |
| ٤. البوت: استفسار موديول/حالة عقد/مستحقات/تفاصيل وحدة/موعد معاينة + handoff | ✅ | `src/whatsapp/bot/**` |
| ٥. retries: جدول jobs في Postgres بـbackoff وmax attempts وdead-letter | ✅ | `src/whatsapp/outbound/whatsapp-job.service.ts`, `whatsapp-dispatcher.service.ts` |
| ٦. اختبارات unit/integration على الـfake | ✅ ٩ suites / ٨٤ اختبار | `src/whatsapp/**/*.spec.ts` |
| S10 — فرونت (إعدادات + صندوق محادثات) | ⬜ مؤجل | `New-Droo/src/features/whatsapp/**` |

## الاختبارات والبناء

| الأمر | النتيجة |
|---|---|
| `PATH=~/node24/bin:$PATH npx jest --testPathPatterns="src/whatsapp"` | **PASS — ٩/٩ suite · ٨٤/٨٤ اختبار** |
| `npm run build` (tsc + esm-check) | **PASS** |
| `npx prisma generate` على schema فيه `Wa*` | PASS |

الغطاء: توقيع HMAC (تامبير/توقيع غلط/header مشوّه/سرّ ناقص)، سجل القوالب والـfallback chain، تصنيف أخطاء Meta (template rejected / retryable / permanent)، backoff والـdead-letter، الـdispatcher (نجاح، قالب مرفوض → `generic_notice` → نص حر جوه نافذة ٢٤ ساعة فقط، خارج النافذة dead-letter)، الـwebhook (توقيع، tenant من `phone_number_id`، idempotency، statuses، opt-out، media)، البوت (كل intent + handoff عند غياب البيانات)، وHTTP integration على الـcontroller بـ`rawBody: true`.

**مش مغطّى هنا:** e2e على قاعدة حقيقية — مفيش Postgres server في بيئة الوكيل (client فقط). القائد يشغّل الـe2e من قاعدة نضيفة.

## الـAPI

| Method | Path | الصلاحية |
|---|---|---|
| GET/POST | `/api/v1/whatsapp/webhook` | عام (توقيع Meta / verify token) |
| GET | `/api/v1/whatsapp/status` | `whatsapp.view` |
| GET/POST | `/api/v1/whatsapp/accounts` | `whatsapp.view` / `whatsapp.manage` |
| PATCH | `/api/v1/whatsapp/accounts/:id/status` | `whatsapp.manage` |
| GET | `/api/v1/whatsapp/templates` | `whatsapp.view` |
| POST | `/api/v1/whatsapp/templates/sync` | `whatsapp.templates` |
| POST | `/api/v1/whatsapp/messages` | `whatsapp.send` |
| GET | `/api/v1/whatsapp/conversations` | `whatsapp.view` |
| GET | `/api/v1/whatsapp/conversations/:id/messages` | `whatsapp.view` |
| POST | `/api/v1/whatsapp/conversations/:id/reply` | `whatsapp.send` |
| POST | `/api/v1/whatsapp/conversations/:id/assign` · `/close` | `whatsapp.manage` |

كلها خلف `JwtAuthGuard` + `PermissionsGuard` + `EntitlementGuard` + `@RequireModule("whatsapp")`.

## قرارات

1. **مفيش استدعاء Meta من غير credentials.** `WHATSAPP_PROVIDER=fake` (الافتراضي) يشغّل كل حاجة في العملية؛ `meta` يحتاج الـ٤ متغيرات وإلا الـjob بيرجع `provider_not_configured` ويتراجع بـbackoff.
2. **القوالب مش نص حر.** كل رسالة عمل تخرج كقالب مسجّل باسمه ومتغيراته بالترتيب. لو القالب مرفوض/موقوف: `generic_notice` بنفس الجملة، ولو هو كمان مش متاح: نص حر **جوه نافذة ٢٤ ساعة فقط**، وإلا dead-letter. مفيش نص حر لرسالة عمل خارج النافذة.
3. **الـtenant من الرقم المسجّل، مش من البودي.** التوجيه بـ`metadata.phone_number_id` بعد التحقق من التوقيع؛ رقم مش مسجّل أو موقوف = صفر كتابة + سطر في `WaWebhookEvent`.
4. **idempotency على مستوى القاعدة:** `@@unique([accountId, waMessageId])` + فحص قبل الكتابة؛ إعادة الإرسال من Meta لا تنشئ رسالة ولا رد بوت تاني (dedupe key `bot:<accountId>:<waMessageId>`).
5. **البوت بلا هلوسة:** كل رقم/تاريخ/حالة يقرأها من `TenantDataPort` (عقود/أقساط/وحدات/entitlements). أي حاجة مش موجودة أو مش مفهومة → handoff وتحويل المحادثة لـ`pending_human`.
6. **عامل الـjobs داخلي** (setInterval + `SchedulerRegistry` غير مطلوب)، قفل بالـ`updateMany` الشرطي، واسترجاع jobs معلّقة أقدم من ١٠ دقايق. بيتوقف تحت `NODE_ENV=test` عشان الاختبارات تتحكم في `tick()`.
7. **إعدادات الواتساب في `src/whatsapp/whatsapp.config.ts`** بدل `src/config/env.ts` (ده ملف مشترك مش ملكي). الاقتراح للقائد: نقل المفاتيح لـ`env.ts` لما يناسبه — الأسماء: `WHATSAPP_PROVIDER, WHATSAPP_ACCESS_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_GRAPH_VERSION, WHATSAPP_API_BASE, WHATSAPP_ALLOW_RESERIALIZED_SIGNATURE, WHATSAPP_WORKER_ENABLED, WHATSAPP_WORKER_INTERVAL_MS, WHATSAPP_MAX_ATTEMPTS, WHATSAPP_BACKOFF_BASE_MS, WHATSAPP_BACKOFF_MAX_MS, WHATSAPP_SERVICE_WINDOW_HOURS`.

## BLOCKED

| البند | الأثر | البديل الشغّال |
|---|---|---|
| **Meta Business credentials** (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`) + رقم واتساب بيزنس | مفيش إرسال/استقبال حقيقي | `FakeWhatsAppProvider` لكل الشغل والاختبارات؛ `GET /whatsapp/status` بيقول الناقص بالاسم |
| **مزامنة القوالب من WABA** (قائمة templates تحتاج `wabaId` + system-user token) | `POST /templates/sync` في وضع `meta` بيرجع job dead بـ`template_sync_requires_waba_api` | في وضع `fake` بيسجّل الـ٧ قوالب كـapproved |
| **اعتماد القوالب في WABA** (أسماء `droo_*`) | لو مش معتمدة، الإرسال بيرجع 132001 ويتحوّل `generic_notice` | موجود ومُختبر |
| **`RemViewing`** (مواعيد المعاينة) ملك S3 | البوت مش بيأكد مواعيد معاينة | بيرد بـhandoff لموظف |
| **Postgres للـe2e** مش متاح في بيئة الوكيل | مفيش e2e حقيقي عندي | unit/integration كاملة + build |

## ملاحظات للقائد

- `WhatsAppModule` مسجّل عنده في `app.module.ts` وبيتحلّ كامل (فيه spec للـwiring).
- `test/helpers/e2e-harness.ts` محتاج `createNestApplication({ rawBody: true })` عشان توقيع الـwebhook يشتغل في الـe2e.
- صفر تعديل خارج `src/whatsapp/**` و`docs/PROGRESS-whatsapp.md`.
