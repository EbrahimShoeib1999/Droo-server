# خطة الـPreview (لينك تجربة لإبراهيم)

_مفيش أي deploy اتنفذ. كل اللي تحت جاهز للتنفيذ في خطوات محددة، ومستني كلمة "انشر". الـproduction ممنوع يتلمس._

## الهدف

لينك واحد يفتحه إبراهيم من الموبايل: منصة + تطبيق شغالين على قاعدة بيانات **منفصلة تمامًا** عن production، فيها مستأجرين تجريبيين جاهزين (عقارات + وكالة تسويق).

## اللي جاهز فعلًا (متحقق منه)

- **الباك:** `feat/module-platform` = `ee5c5c3`+ · `npm run build` PASS · ٤٠ migration additive · ١١ suite e2e أخضر (٩٨ اختبار).
- **الفرونت:** `feat/module-platform` = `52908bb` · شاشات العقارات + wizard المستأجر + توكنات التباين (٠/٢٨٠) · `vite dev` بيقلع 200.
- **البذور:** `npm run seed` · `npm run seed:real-estate` · `npm run seed:agency` — كلها اتشغلت بنجاح وبتعيد التشغيل بأمان (idempotent).
- **أرشيف:** نسختين كاملتين محفوظتين برّه الريبو.

## المكوّنات

| # | المكوّن | التفاصيل |
|---|---|---|
| ١ | **قاعدة البيانات** | فرع Neon مستقل (branch من مشروع منفصل أو project جديد باسم `droo-preview`) — **مش** فرع production. |
| ٢ | **المخطط** | `npx prisma migrate deploy` (٤٠ migration) ثم `npm run seed` ثم `seed:real-estate` ثم `seed:agency`. |
| ٣ | **الباك** | Vercel project منفصل `droo-server-preview` مربوط بفرع `feat/module-platform`. |
| ٤ | **الفرونت** | Vercel project `new-droo` بعمل **preview deployment** من نفس الفرع. **الـproduction alias (`new-droo-nu.vercel.app`) ميتغيّرش.** |
| ٥ | **الأرشيف** | zip للريبوين + `docs/STATUS.md` + `docs/PRODUCT.md`، محفوظ برّه الريبو. |

## أوامر التنفيذ (خطوة واحدة لما تقول "انشر")

### ١. قاعدة البيانات (Neon)

```bash
# فرع مستقل — مش production
neonctl branches create --project-id <preview-project> --name preview-modules
neonctl connection-string preview-modules --project-id <preview-project>
```

النتيجة تتحفظ في `DATABASE_URL` و`DIRECT_URL` للـpreview بس.

### ٢. المخطط والبذور

```bash
DATABASE_URL="<neon-preview-url>" DIRECT_URL="<neon-preview-url>" npx prisma migrate deploy
DATABASE_URL="<neon-preview-url>" npm run seed
DATABASE_URL="<neon-preview-url>" npm run seed:real-estate
DATABASE_URL="<neon-preview-url>" npm run seed:agency
```

**التحقق الإلزامي بعدها:** عدد الجداول = ١٨٦+ · وجود `cmp-demo-dev` و`cmp-demo-pm` و`cmp-demo-agency` · `SELECT count(*) FROM "CompanyModule"` > ٠.

### ٣. الباك على Vercel

```bash
cd ~/work/Droo-server
vercel link --project droo-server-preview
vercel env add DATABASE_URL preview      # فرع Neon
vercel env add DIRECT_URL preview
vercel env add JWT_SECRET preview        # مولّد جديد، مش بتاع production
vercel env add JWT_REFRESH_SECRET preview
vercel env add CORS_ALLOWED_ORIGINS preview   # دومين الفرونت preview
vercel env add STORAGE_PROVIDER preview       # local
vercel deploy --prebuilt=false                # preview فقط، مفيش --prod
```

**التحقق:** `GET https://<backend-preview>/api/v1/health` = 200 · `POST /api/v1/auth/login` بـ`dev.manager@droo.local` = 200 + accessToken.

### ٤. الفرونت على Vercel

```bash
cd ~/work/New-Droo
vercel link --project new-droo
vercel env add VITE_API_URL preview      # دومين الباك preview
vercel deploy --prebuilt=false           # preview فقط
```

**ممنوع** `vercel --prod` ولا `vercel alias set` على الدومين الإنتاجي.

### ٥. التحقق النهائي (قبل ما اللينك يتبعت)

1. افتح لينك الفرونت، سجّل دخول بـ`dev.manager@droo.local` / `Demo!Pass#2026`.
2. اتأكد إن القائمة فيها موديولات العقارات بس (مش كافيه/مطعم).
3. افتح شاشة الوحدات، والحملات، وwizard إنشاء مستأجر — لقطة شاشة لكل واحدة.
4. جرّب حساب الوكالة `agency.manager@droo.local` واتأكد إنه شايف التسويق مش العقارات.

## الحسابات اللي هتكون على الـpreview

| المستأجر | الصناعة | الدخول | كلمة السر |
|---|---|---|---|
| شركة رمال للتجارة | تجاري (ديمو) | `demo.owner@droo.local` | `Demo!Pass#2026` |
| تطويرات مرتفعات النيل | عقارات — تطوير | `dev.manager@droo.local` | `Demo!Pass#2026` |
| القاهرة برايم لإدارة الأملاك | عقارات — إدارة أملاك | `pm.manager@droo.local` | `Demo!Pass#2026` |
| القاهرة كرييتف | وكالة تسويق | `agency.manager@droo.local` | `Demo!Pass#2026` |

## المخاطر والحدود

1. **حد Vercel المجاني ١٠٠ نشر/يوم** — ننشر مرتين بس (باك + فرونت) عند نقطة التسليم، ومفيش نشر تلقائي على الفرع.
2. **الفرونت مش بيتبني محليًا** (OOM على ٢ جيجا) — أول بناء على Vercel هو الاختبار الحقيقي للبناء، فأي خطأ types هيظهر هناك.
3. **الملفات المرفوعة** بتضيع بعد سكون (storage محلي على Vercel) — مسجّل كبند للإنتاج، مش للتجربة.
4. **مفيش أي كتابة على Neon production ولا على `darrow_dev`** — الـpreview قاعدة مستقلة بالكامل.
5. **الـe2e محليًا محتاج `max_connections=300`** على Postgres المحلي؛ Neon بيدير الاتصالات لوحده.
6. لو حصل خطأ على الـpreview، التصليح على الفرع وبعدين نشر جديد — مفيش أي لمس لـproduction.

## الوقت المتوقع بعد الموافقة

| الخطوة | الوقت |
|---|---|
| Neon branch + migrations + seeds | ٦–١٠ دقايق |
| نشر الباك + التحقق | ٥–٨ دقايق |
| نشر الفرونت + لقطات | ٥–١٠ دقايق |
| **الإجمالي** | **~٢٠–٣٠ دقيقة** |
