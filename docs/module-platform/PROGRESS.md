# تقدم شغل منصة الموديولات — Droo

**الفرع:** feat/module-platform (Droo-server + New-Droo) · **مفيش merge ولا deploy**
_آخر تحديث: ١٨ ديسمبر ٢٠٢٦ — ١:٥٥ ص_

## الحالة

| المرحلة | DB | API | Frontend | Permissions | Tests | Status |
|---|---|---|---|---|---|---|
| Phase 0 — تدقيق وأساس | — | — | — | — | baseline مقاس | **خلص** (docs/module-platform/AUDIT.md) |
| Phase 1 — محرك الموديولات | ⬜ | 🟡 موجود جزئيًا | ⬜ | 🟡 guard موجود | 🟡 | **التالي** |
| Phase 2 — منصة الأدمن (wizard) | ⬜ | 🟡 ٥٧ endpoint | 🟡 ٢٠ صفحة، مفيش wizard | ⬜ | ⬜ | متأخر |
| Phase 3 — أساس تطبيق المستأجر | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | متأخر |
| Phase 4 — عقارات | 🟡 جزئي | 🟡 جزئي | 🟡 جزئي | ⬜ | ⬜ | متأخر |
| Phase 5 — تسويق | 🟡 جزئي | 🟡 جزئي | 🟡 جزئي | ⬜ | ⬜ | متأخر |
| Phase 6 — كافيه/مطعم | ⬜ | ⬜ | 🟡 شاشات بلا باك | ⬜ | ⬜ | متأخر |

## خلص

| البند | الدليل | التاريخ |
|---|---|---|
| ستاك محلي حقيقي: Postgres 19 على 5433، قاعدة من ٣٢ migration = ١٤٤ جدول + seeds | prisma migrate deploy ثم health ٢٠٠ وlogin ٢٠٠ بـdemo.owner@droo.local | ١٨/١٢ |
| بناء الباك | npm run build = tsc + esm-check PASS | ١٨/١٢ |
| baseline الاختبارات | Node 24.9: ٣٣/٤٤ suite، ٤١١/٤٤٥ اختبار | ١٨/١٢ |
| baseline الفرونت | vite dev ٢٠٠ · vite build و tsc = OOM على ٢ جيجا | ١٨/١٢ |
| تدقيق كامل للباك والفرونت + الفجوات + schema مخطط | docs/module-platform/AUDIT.md | ١٨/١٢ |

## التالي بالترتيب

1. إصلاح الـ١١ suite الفاشلة → baseline أخضر قبل أي إضافة.
2. Phase 1: registry + IndustryTemplate + TenantModule lifecycle + TenantModuleAudit + onEnable hooks + كاش داخلي + تطبيق RequireModule على كل موديولات المستأجر.
3. Phase 2: wizard إنشاء المستأجر (٧ خطوات) + تبويب موديولات المستأجر + محرر قوالب الصناعات.
4. Phase 3: /me/entitlements + sidebar وراوتس من الـentitlements + صفحة الموديول غير المفعّل.
5. Phase 4 ثم 5 ثم 6.

## Blocked

- بناء/فحص أنواع الفرونت على ٢ جيجا (OOM). التحقق بـvite dev + Playwright.
