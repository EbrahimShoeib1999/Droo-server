# خطة الـPreview (لينك تجربة لإبراهيم)

_مفيش أي خطوة هنا اتنفذت لسه. التنفيذ محتاج موافقته، والـproduction ممنوع يتلمس._

## الهدف

لينك واحد يفتحه إبراهيم من الموبايل: منصة + تطبيق شغالين على قاعدة بيانات **منفصلة تمامًا** عن production، فيها مستأجرين تجريبيين جاهزين.

## المكوّنات

| # | المكوّن | التفاصيل |
|---|---|---|
| ١ | **قاعدة البيانات** | فرع Neon مستقل (branch) أو project جديد — **مش** قاعدة production. الاتصال يتحفظ في env الـpreview بس. |
| ٢ | **مخطط القاعدة** | `prisma migrate deploy` على الفرع الجديد (٣٢+ migration)، ثم `prisma/seed.ts` (RBAC + كتالوج + خطط) ثم `prisma/seed-demo.ts` و`prisma/seed-realestate.ts` (المستأجرين التجريبيين). |
| ٣ | **الباك** | Vercel project منفصل (مثلاً `droo-server-preview`) مربوط بفرع `feat/module-platform`، والـenv: `DATABASE_URL`/`DIRECT_URL` لفرع Neon، `JWT_SECRET`/`JWT_REFRESH_SECRET` مولّدين جديدين، `CORS_ALLOWED_ORIGINS` = دومين الفرونت، `STORAGE_PROVIDER=local`. |
| ٤ | **الفرونت** | Vercel project موجود (`new-droo`) بعمل preview deployment من فرع `feat/module-platform`، مع `VITE_API_URL` على دومين الباك الـpreview. **الـproduction alias (`new-droo-nu.vercel.app`) ميتغيّرش.** |
| ٥ | **الأرشيف** | zip للريبوين (`Droo-server` + `New-Droo`) بتاريخ التسليم، يتحفظ برّه الريبو، ومعاه `docs/STATUS.md` و`docs/PRODUCT.md`. |

## الحسابات اللي هتكون على الـpreview

| المستأجر | الصناعة | الدخول | كلمة السر |
|---|---|---|---|
| شركة رمال للتجارة | تجاري (ديمو) | `demo.owner@droo.local` | `Demo!Pass#2026` |
| تطويرات مرتفعات النيل | عقارات — تطوير | `dev.manager@droo.local` | `Demo!Pass#2026` |
| القاهرة برايم لإدارة الأملاك | عقارات — إدارة أملاك | `pm.manager@droo.local` | `Demo!Pass#2026` |

## المخاطر والحدود

1. **حد Vercel المجاني ١٠٠ نشر/يوم** — الـpreview بيستهلك واحد للفرونت وواحد للباك مع كل push. الحل: ننشر مرتين بس (باك + فرونت) عند نقطة التسليم، ومفيش نشر تلقائي على الفرع.
2. **الفرونت مش بيتبني محليًا** (OOM على ٢ جيجا) — البناء هيحصل على Vercel، فأول بناء هناك هو الاختبار الحقيقي.
3. **الملفات المرفوعة** على الـpreview بتضيع بعد سكون (storage محلي على Vercel). مش مشكلة للتجربة، لكنها مسجلة كبند للإنتاج.
4. **مفيش أي كتابة على Neon production ولا على `darrow_dev`** — الـpreview قاعدة مستقلة بالكامل.
5. لو حصل خطأ في الباك على Vercel، نرجع للـlogs ونصلح على الفرع، مش على production.

## خطوات التنفيذ (بالترتيب، بعد الموافقة)

1. إنشاء فرع Neon + تسجيل اسمه.
2. `migrate deploy` + الـseeds الثلاثة عليه، والتحقق: عدد الجداول + وجود المستأجرين التلاتة.
3. نشر الباك (project جديد أو preview) واختبار `/api/v1/health` + `POST /auth/login` عليه.
4. نشر الفرونت preview مع `VITE_API_URL`، واختبار دخول حقيقي من المتصفح + لقطة شاشة.
5. أرشيف zip للريبوين + تسليم اللينك في التقرير النهائي.
