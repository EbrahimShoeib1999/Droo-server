# DESIGN — قواعد التصميم الملزمة (Droo Frontend)

_آخر تحديث: ١٨ ديسمبر ٢٠٢٦ · مالك المستند: وكيل منصة الموديولات · ملزم لكل وكيل يكتب شاشة._

## ١. الستاك التصميمي الموجود (مقاس، مش مقترح)

| الطبقة | الموجود فعلاً في الريبو |
|---|---|
| CSS framework | **Tailwind CSS 3.4** (`tailwind.config.js` + `postcss.config.js`) |
| مكوّنات أساسية | **shadcn/ui** — مهيّأ بالفعل في `components.json` (style: `new-york`, baseColor: `neutral`, CSS variables, icon library: `lucide`, aliases `@/components/ui`)، و٢٢ مكوّن في `src/components/ui/` |
| مكوّنات مركّبة | **HeroUI 2.7** (`@heroui/react`) — تُستخدم للمكوّنات المعقّدة الموجودة (Select، Table، Modal، Toast) |
| الأيقونات | `lucide-react` |
| الخط | **Cairo** (معرّف في `tailwind.config.js` → `fontFamily.sans`) |
| الحركة | `framer-motion` عبر `src/components/motion/**` فقط |

**يعني: مفيش تكلفة إضافة.** Tailwind وshadcn موجودين وشغالين. أي وكيل بيعمل مكوّن جديد بيعمله على shadcn مش على مكتبة تانية.

## ٢. التوكنز — مصدر واحد

- **الألوان**: `src/theme/brand-colors.ts` هو المصدر الوحيد. ممنوع أي hex في أي ملف تاني.
  - `primary` (افتراضي `#ff6b4a`)، `secondary` (`#d53a81`)، `success`، `warning` (`#f5a623`)، `danger` (`#e5383b`)، وكل واحد ليه scale كامل 50–900.
  - `tailwind.config.js` بيربط الـpalette في ثيمات HeroUI (light/dark). الوصول للألوان في الكود بـ`text-primary`, `bg-danger`, `hsl(var(--heroui-*)` — مش بقيم.
  - **براند الشركة**: `src/theme/apply-brand-theme.ts` + `buildCustomBrandPalette()` بيغيّروا primary/secondary لكل مستأجر. أي شاشة جديدة لازم تشتغل بالبراند ده من غير افتراض لون ثابت.
- **الخلفيات**: light `#fcfcfd` / dark `#0b0a1d` (معرّفة في الثيم).
- **الـradii**: `small 0.375rem` · `medium 0.5rem` · `large 0.75rem` (في `tailwind.config.js`). ممنوع radius يدوي خارجها.
- **الحدود**: 1px (2px للـlarge). الظلال من HeroUI (`shadow-sm`/`shadow-md`) — ممنوع ظل مخصص.
- **المسافات**: مقياس Tailwind الافتراضي (4px steps). الحشو القياسي للكارت `p-4`/`p-5`، والفجوة بين الأقسام `gap-4`/`gap-6`.

## ٣. التايبوجرافي والكثافة

- الخط Cairo لكل النصوص. الأرقام واللاتيني مع Cairo مقبول.
- الهرمية: عنوان صفحة `text-2xl font-bold` · عنوان قسم `text-lg font-semibold` · نص `text-sm` · بيانات ثانوية `text-xs text-default-500`.
- **ممنوع** `text-[13px]` أو أحجام خارج مقياس Tailwind.
- الكثافة في الجداول: صف `h-11` (44px)، خلية `px-3 py-2 text-sm`، الهيدر ثابت (sticky) وبخلفية `default-100/60`، والتمرير داخل القسم (`overflow-auto`) مش على مستوى الصفحة.
- كل جدول: ترقيم من السيرفر + `total` من نفس الفلتر + حالات تحميل/فراغ/خطأ.

## ٤. المكوّنات

**استخدم بالترتيب ده:**

1. `src/components/ui/**` (shadcn): button, input, select, dialog, sheet, table, tabs, badge, card, checkbox, switch, tooltip, popover, dropdown-menu, progress, skeleton, separator, pagination, avatar, alert-dialog, form, breadcrumb.
2. `src/components/shared/**`: `page-header`, `empty-state`, `error-page`, `stat-card`, `pagination`, `primary-action-button`, `priority-badge`, `searchable-select`, `app-date-picker`, `native-date-input`, `field-box`, `loading-spinner`, `back-bar`, `document-approval-bar`, `logo`.
3. HeroUI للمكوّنات المعقّدة الموجودة أصلاً (Select كبير، Table بـselection، Modal، Toast).

**قاعدة:** لو المكوّن مش موجود، **متعملش نسخة** — اطلبه من القائد (مالك `src/components/ui/**` و`shared/**`). أي نسخة مكررة = مرفوضة في المراجعة.

**الـvariants** بـ`class-variance-authority` (موجود). أضف variant جديد للمكوّن الموجود بدل مكوّن جديد.

## ٥. RTL والأرقام والتواريخ

- التطبيق عربي أولاً: `dir="rtl"` على الجذر، والـlayout بـ**logical properties** (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`) — ممنوع `ml-*`/`mr-*`/`left-*`/`right-*` في شاشة جديدة.
- الإنجليزي LTR بنفس المكوّنات (اختبر الاتجاهين).
- **الأرقام والعملة والتواريخ**: استخدم الـformatters الموجودة فقط — `src/lib/currency.ts` و`src/lib/dates.ts` و`MoneyAmount`. ممنوع `toLocaleString` أو تنسيق يدوي في الشاشة.
- العملة من إعدادات الشركة (مش ثابت SAR/EGP).
- دارك/لايت: كل شاشة لازم تبان صح في الاتنين، وكل لون من التوكنز.

## ٦. الحالات الإلزامية لكل شاشة

| الحالة | الشكل |
|---|---|
| تحميل | `Skeleton` بشكل المحتوى (مش spinner في وسط الصفحة) |
| فراغ | `EmptyState` **بإجراء** (زرار إضافة/استيراد) ونص عربي مفهوم |
| خطأ | رسالة السيرفر + زرار «إعادة المحاولة»، ومن غير كشف تفاصيل داخلية |
| ممنوع صلاحية | نص واضح «مالكش صلاحية» بدل شاشة فاضية أو 403 صامت |
| الموديول مش مفعّل | صفحة «الموديول غير مفعّل» + سبب + طريقة التفعيل (من `GET /me/entitlements`) |

## ٧. ممنوعات

- أنيميشن زيادة أو transitions خارج `framer-motion` presets الموجودة.
- ألوان خارج التوكنز، أو hex في مكوّن، أو `!important`.
- مكوّنات مكررة أو نسخة تانية من مكوّن موجود.
- نص إنجليزي مكتوب في الكود (كل النصوص عبر i18n؛ كل وكيل يملك `public/locales/{ar,en}/<feature>.json` بتاعه).
- بيانات وهمية أو أزرار ميتة أو `TODO` في الشاشة.
- تعديل `src/components/ui/**` أو `shared/**` أو `src/theme/**` أو `tailwind.config.js` من وكيل غير القائد.

## ٨. المراجعة

أي شاشة جديدة تتراجع على: RTL/LTR، دارك/لايت، الحالات الخمسة، الأرقام والعملة، الجداول بترقيم من السيرفر، ومطابقة التوكنز. المخالفة = إرجاع للوكيل.

## ٩. تباين الألوان (إلزامي)

أي لون نص جديد لازم يتحقق تباينه قبل الدمج: **≥ 4.5:1** للنص العادي و**≥ 3:1** للنص الكبير (18px+ أو 14px bold) على خلفيته الفعلية، في اللايت والدارك.

- `danger-strong` / `success-strong` / `warning-strong` هي التوكنز الآمنة لنص الحالة (معرّفة في `tailwind.config.js` ومصدرها `src/theme/brand-colors.ts`).
- سبب وجودها: HeroUI بيعيد توليد السلالم الدلالية من قيمة DEFAULT، فـ`danger-600` بتاعه = 4.41:1 على الأبيض (تحت الحد). التوكنز دي ثابتة ومستقلة عن إعادة التوليد: `danger-strong` = `#991416` بتباين **8.52:1**.
- ممنوع استخدام `text-danger` أو `text-danger-600` لنص عادي على خلفية فاتحة.
