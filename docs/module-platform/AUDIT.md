# Phase 0 — تدقيق الأساس (AUDIT)

_١٨ ديسمبر ٢٠٢٦ · الفرع feat/module-platform · كل رقم هنا مقاس فعليًا في البيئة المحلية._

## ١. البيئة

| البند | القيمة |
|---|---|
| المعالج/الذاكرة | 1 CPU · 1992 MB RAM · بدون swap |
| Node | 22.24 للتشغيل + 24.9 محمول للاختبارات |
| PostgreSQL | 19 محمول محلي على 5433 — قواعد darrow_dev و darrow_test |
| Redis / BullMQ / Socket.IO | غير موجودة ولا مطلوبة (مفيش WebSocketGateway في الكود) |
| production | لم تُلمس: لا Neon ولا Vercel ولا أي migration عليها |

قاعدة darrow_dev اتبنت من الصفر بـprisma migrate deploy (٣٢ migration) → ١٤٤ جدول، ثم seed.ts (RBAC ١١٢ atom / ٤٧٠ grant، كتالوج ١٣ مفتاح، خطط STARTER/PRO/ENTERPRISE) و seed-demo.ts (شركة cmp-demo-sa: ٦ مستخدمين، ٤ عملاء، ٢ موردين، ٦ منتجات، ٦ موظفين، ٣ مشاريع، ٩ مهام، فاتورتان، دورة رواتب).

## ٢. الباك (Droo-server) — NestJS 12 + Prisma 6 + PostgreSQL

- 128 موديل Prisma · 46 enum · ~70 كنترولر · 30 موديول.
- الأكبر: finance (20 كنترولر)، hr (15)، crm (12)، tasks (6).
- موجود بالفعل ويشتغل (مقاس بـlogin حقيقي و health ٢٠٠):
  - auth (login/refresh/logout/دعوات/استعادة كلمة سر)، companies، branches، users، settings، audit
  - permissions (manifest ١١٢ atom) + guards
  - entitlements: EntitlementService + explainAccess + RequireModule + EntitlementGuard + ProvisioningService (idempotent)
  - platform: ٥٧ endpoint (خطط، اشتراكات، كتالوج CRUD، company-modules enable/disable، overrides، audit، impersonation، sessions، jobs، trials، notifications، effective-access، subscription-history، sync-core)
  - real-estate (١ كنترولر): properties, buildings, units, ownerships, leases(+activate), payments, deposits, expenses(+approve), inspections
  - agency: campaigns, expenses, deliverables
  - custom-modules، facilities، automation، chat، meetings، notifications، search، reports، storage (local/s3)، payroll
- بذرة الموديولات: ١٣ مفتاح في entitlement-keys.ts — CORE (crm, tasks, hr_core, finance, projects) / ADDON (real_estate, agency) / SHARED (chat, meetings, notifications) / UNCLASSIFIED (facilities, automation, custom_modules).

### البيزلاين المقاس

| الأمر | النتيجة |
|---|---|
| npm run build (tsc + esm-check) | PASS على Node 22 |
| npx prisma migrate deploy على قاعدة فاضية | PASS — ٣٢ migration، ١٤٤ جدول |
| npm test على Node 22 | FAIL كل suites الـESM (jest بيعجز عن require(esm) لـ@nestjs/common) |
| npm test على Node 24.9 | ٣٣/٤٤ suite ناجحة · ٤١١/٤٤٥ اختبار ناجح · ١١ suite / ٣٤ اختبار فاشل |

الفاشل كله موجود قبل شغلي: عدم تطابق mock مع الكود (prisma mock ناقص delegates زي payment/company، وsignature اتغير في NotificationsController)، مش عيوب منطق. لازم يتصلح قبل أي إضافة.

## ٣. الفرونت (New-Droo) — React 19 + Vite 7 + TS + RTK Query + HeroUI + i18next

- ٧٦٤ ملف TS/TSX · ٨.١ MB · ٣٢ feature.
- التوجيه: src/app/router.tsx (createBrowserRouter، lazy لكل صفحة). مفيش أي gating بالموديولات.
- منصة الأدمن موجودة: ٢٠ صفحة تحت features/platform/pages + PlatformLayout + مكونات جدول/كارت/حوار مشتركة.
- إنشاء المستأجر: حوار بسيط في companies-page.tsx (اسم/slug/بريد/تجربة) — مش wizard بـ٧ خطوات، ومفيش اختيار صناعة ولا موديولات ولا إعدادات.
- طبقة البيانات: src/api/base-api.ts (RTK Query) + axios-base-query.ts + lib/api-client.ts. توجد بقايا TanStack Query وaxios مباشر.
- i18n: lib/i18n.ts عربي/إنجليزي مع RTL.

### البيزلاين المقاس

| الأمر | النتيجة |
|---|---|
| npm ci | FAIL — package-lock.json مش متزامن (Missing: @react-spectrum/provider@3.11.1) |
| npm install --legacy-peer-deps | PASS — ٨٠٣ حزمة |
| vite build (heap 1100/1400/1500) | OOM-killed (137) |
| tsc -p tsconfig.app.json --noEmit (heap 1050/1500) | OOM-killed (137) |
| vite dev على 5173 | PASS — 200 |

الخلاصة: بناء/فحص أنواع الفرونت مش ممكن على ٢ جيجا. التحقق الحقيقي هنا = vite dev + Playwright. بناء الإنتاج يتحقق في CI.

## ٤. الفجوات مقابل المواصفة

| المرحلة | الحالة الحقيقية |
|---|---|
| Phase 1 — محرك الموديولات | ربع موجود: مفاتيح + plans + guard + provisioning. ناقص: registry بـsettings schema/dependencies/conflicts/version/status، IndustryTemplate، TenantModule بدورة حياة، TenantModuleAudit، onEnable hooks، كاش + invalidation، تطبيق الحماية على كل endpoints الموديولات |
| Phase 2 — منصة الأدمن | API شبه كامل. ناقص: wizard بـ٧ خطوات، محرر قوالب الصناعات، diff قبل التطبيق على الحاليين |
| Phase 3 — أساس تطبيق المستأجر | مفقود بالكامل: مفيش /me/entitlements ولا sidebar/راوتس من الـentitlements ولا صفحة "الموديول غير مفعّل" |
| Phase 4 — عقارات | موجود جزئيًا (properties/buildings/units/ownerships/leases/installments/payments/deposits/expenses/inspections). ناقص: مشاريع>مراحل>مباني>أدوار، مبيعات (leads/viewings/offers/reservation/عقود/أقساط/عمولات)، مالكين وكشوف، تحصيل ومتأخرات، صيانة، عدادات، تقارير، وقواعد السلامة (منع البيع/الإيجار المزدوج، Decimal، قيود عكسية) |
| Phase 5 — تسويق | موجود جزئيًا (campaigns/expenses/deliverables). ناقص: leads>quotation>contract/retainer>project>content>approval>invoice + ربحية |
| Phase 6 — كافيه/مطعم | غير موجود إطلاقًا في الباك (مفيش POS ولا menu ولا shifts ولا tables) |

## ٥. مخاطر قبل الشغل

1. ١١ suite فاشلة (mock drift).
2. package-lock للفرونت غير متزامن → npm ci مستحيل.
3. db push ممنوع: القاعدة تُبنى من migrations فقط.
4. مفيش أي تطبيق للـentitlements في الواجهة → أي موديول متاح بمجرد وجود الراوت.
5. facilities/automation/custom_modules بلا أي guard.

## ٦. تغييرات الـschema المخططة (additive فقط)

- Module (registry mirror) + ModuleDependency + IndustryTemplate + IndustryTemplateModule
- توسيع CompanyModule → settings/limits/enabledAt/expiresAt/enabledBy/status
- TenantModuleAudit
- Industry على Company (nullable)
- عقارات: RemProject, RemPhase, RemFloor, RemLead, RemViewing, RemOffer, RemReservation, RemSaleContract, RemInstallmentPlan, RemOwnerStatement, RemServiceCharge, RemMeterReading, RemMaintenanceRequest
- وكالة: MktQuotation, MktContract, MktContentItem, MktApproval, MktTimeEntry
- كافيه/مطعم: PosMenu, PosMenuItem, PosModifierGroup, PosModifier, PosShift, PosOrder, PosOrderLine, PosPayment, PosTable
