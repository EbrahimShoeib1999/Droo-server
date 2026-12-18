# SPLIT — تقسيم الشغل بين الوكلاء

**الفرع:** `feat/module-platform` (Droo-server + New-Droo) · **القائد:** وكيل منصة الموديولات · مفيش merge ولا deploy.

## قاعدة الملكية (صارمة)

| ملف/مجلد | المالك الوحيد |
|---|---|
| `prisma/schema.prisma` · `prisma/migrations/**` | **القائد فقط** |
| `src/app.module.ts` · `src/permissions/manifest.ts` · `src/entitlements/**` · `src/platform/**` | **القائد فقط** |
| `New-Droo/src/app/router.tsx` · `src/lib/i18n.ts` · `src/api/base-api.ts` · `package.json` · `public/locales/{ar,en}/` (عدا ملفات الـfeature) | **القائد فقط** |
| `New-Droo/public/locales/{ar,en}/<feature>.json` | وكيل الفرونت صاحب الـfeature |
| `src/app-setup.ts` · `src/common/filters/**` · `src/common/dto/**` | **القائد فقط** |
| `docs/**` | القائد فقط (عدا `docs/PROGRESS-<slice>.md` بتاع كل وكيل) |

أي وكيل بيعدّل ملف مش بتاعه = تعارض مرفوض. لو محتاج تغيير في ملف مشترك، يبعته للقائد كطلب نصي (اسم الملف + التغيير المطلوب) ويكمّل في ملفاته.

كل وكيل يشتغل في فرع فرعي `slice/<name>` من `feat/module-platform` ويدفع عليه، والقائد هو اللي بيعمل merge (أو الوكيل يدفع على الفرع الرئيسي لو القائد قال صراحة).

## المرحلة أ — القائد فقط، قبل أي توازي

1. إصلاح الـ١١ suite الفاشلة → baseline أخضر.
2. الحد الأدنى من محرك الموديولات اللي العقارات والتسويق محتاجينه: إعدادات + حدود + صلاحية انتهاء لكل `CompanyModule`، `GET /me/entitlements`، `@RequireModule` على موديولات العقارات والتسويق، migration additive واحد.
3. **كل الـschema**: موديلات العقارات + التسويق + واتساب في نفس الـmigration، عشان مفيش وكيل يلمس `schema.prisma`.
4. تسجيل الموديولات الفاضية في `app.module.ts` + صلاحياتها في `manifest.ts` + مفاتيح الترجمة.

## القطع المتوازية (بعد المرحلة أ)

| # | القطعة | الملفات المملوكة | تعتمد على |
|---|---|---|---|
| S1 | عقارات — أساس: مشاريع/مراحل/مباني/أدوار/وحدات/شبكة التوفر | `src/real-estate/projects/**`, `src/real-estate/units/**` | المرحلة أ |
| S2 | عقارات — ملاك وحصص وكشوف + خدمات وعدادات | `src/real-estate/owners/**`, `src/real-estate/services/**` | S1 |
| S3 | عقارات — مبيعات: leads/viewings/offers/reservation/عقود/أقساط/عمولات | `src/real-estate/sales/**` | S1 |
| S4 | عقارات — إيجارات + تحصيل ومتأخرات + صيانة | `src/real-estate/leasing/**`, `src/real-estate/collection/**`, `src/real-estate/maintenance/**` | S1 |
| S5 | عقارات — تقارير (إشغال، مبيعات، تحصيل، متأخرات، ربحية مشروع، كشف مالك) | `src/real-estate/reports/**` | S1–S4 |
| S6 | عقارات — الفرونت | `New-Droo/src/features/real-estate/**` | S1–S5 (يبدأ بالـAPI المتوقع) |
| S7 | تسويق — باك: leads>quotation>client>contract/retainer>project>content>approval>invoice>payment + حملات + ربحية | `src/agency/**` (مع إبقاء `Mkt*` models) | المرحلة أ |
| S8 | تسويق — الفرونت | `New-Droo/src/features/marketing/**`, `src/features/agency/**` | S7 |
| S9 | واتساب + شات بوت — باك | `src/whatsapp/**` | المرحلة أ |
| S10 | واتساب — الفرونت (إعدادات + صندوق محادثات) | `New-Droo/src/features/whatsapp/**` | S9 |
| S11 | wizard إنشاء المستأجر (٧ خطوات) + تبويب موديولات المستأجر | `New-Droo/src/features/platform/pages/tenant-wizard/**`, `company-modules-page.tsx` | المرحلة أ |

## الترتيب

1. المرحلة أ (القائد) — إلزامي قبل أي توازي.
2. موجة ١: S1 + S7 + S9 + S11 بالتوازي (مستقلين).
3. موجة ٢: S2/S3/S4 بالتوازي + S8 + S10.
4. موجة ٣: S5 ثم S6.
5. القائد: دمج، تشغيل الـsuite الكامل من قاعدة نضيفة، Playwright E2E، تحديث `PROGRESS.md`.

## قواعد الاختبار (لكل وكيل)

- `PATH=~/node24/bin:$PATH` إلزامي (Node 22 بيفشل في `require(esm)`).
- قاعدة `darrow_test` للاختبارات المتكاملة، وممنوع أي اتصال بـproduction.
- ممنوع حذف/تخفيف اختبار. ممنوع `db push` — migrations فقط، والقائد هو اللي بيكتبها.
- كل وكيل يشغّل suites بتاعته قبل ما يعلن إنه خلص، ويبعت للقائد: الأمر + النتيجة.

## قطعة واتساب — مواصفات ملزمة

- `WhatsAppProvider` interface + `MetaWhatsAppProvider` (Cloud API) + `FakeWhatsAppProvider` للاختبارات. الاختبارات على الـfake فقط.
- outbound: جدول jobs في Postgres (لا Redis) بـretries + backoff + dead-letter، و`webhook` inbound للاستقبال والرد.
- القوالب بأسماء قوالب مسجّلة، مع fallback لو القالب مرفوض.
- مفيش أي secrets في الكود. غياب credentials = **BLOCKED** مسجّل، مش تعطيل الشغل.
