# ملاحظات الباك إند — CRM (Droo-server)

## ما تم التحقق منه (نجح عبر HTTP API)
- `POST /auth/login` — 200، التوكن يُرجع بشكل صحيح (`data.data.accessToken`)، الكوكيز `droo_rt` HttpOnly.
- `GET/POST/PUT/DELETE /crm/leads` — تعمل، incl. التصفية `?page=` و `?pageSize=` و `?status=`.
- `POST /crm/leads/:id/convert` — 201، يحول الليد لعميل/اتصال (`accountName: displayName || null`، لا يُستخدم حقل `name` في Customer).
- `GET/POST/PUT/DELETE /crm/customers` — تعمل.
- `GET/POST/PUT/DELETE /crm/deals` — تعمل، inclui الربط بـ `leadId` و `contactId` ونقل مرحلة الصفقة.
- `GET/POST/PUT /crm/tasks` — تعمل، статусы مقبولة: `pending/in_progress/completed/cancelled`.
- `GET/POST/PUT /crm/activities`、`GET/POST/PUT /crm/notes` — تعمل.
- `GET/POST/PUT/DELETE /crm/contracts` — تعمل، لكن **يحتاج حقل `form` (`@IsDefined()`) عند الإنشاء،否则 400**.
- `GET /crm/notifications` و `unread-count` — تعمل.
- التحقق من الهوية: `401` بدون توكن، `200` مع التوكن الصلاح.

## الملاحظات / المشاكل في الباك إند
1. ~~لا توجد بيانات تصفح (pagination metadata) في استجابة `GET /crm/leads`~~ — **مُصلح**: يُدعم الآن `?page=&limit=` (max 100). عند تمرير المعاملين تعود `{ items, total, page, limit }`، وبدونهم تُرجع مصفوفة `data` كما كان (توافق عكسي). الفرونت الحالي يمرر كل النتائج كصفيف (`ApiResponse<Lead[]>`) فلا يتأثر.
2. **تقييد المعدل (Rate limit) على المصادقة** — 20 طلباً في النافذة، ثم 429. ظهر transient `401` على قراءة CRM بعد تسجيل دخول متكرر سريع.
3. ~~السجل اليتيم (orphan task)~~ — تم حذفه من قاعدة الإنتاج، ولم يبقَ أي سجل بـ `entityId` فارغ.

## ما تم تنفيذه فعلاً في الباك إند
- **العقود:** جعل `form` اختياريًا في `CreateContractBody`/`CreateContractDto`، وأصبح السرفيس يسمح بإنشاء عقد بدون `form` (يستخدم `{}` افتراضيًا، وعنوان `"عقد جديد"`). الفرونت دون تعديل يتعامل.
- **التصفح:** `GET /crm/leads?page=&limit=` يعيد `PaginatedResponse` (`items/total/page/limit`)، و`GET /crm/leads` بدون معاملات يعيد المصفوفة (سلوك قديم).
- **حقول الإبراء (approval):** حقل `approvalStatus`/`approvedAt`/`approvedBy` أُضيفا إلى `UpdateContractBody`/`UpdateContractDto` (مقبولان بدون 400 بسبب `forbidNonWhitelisted`) لكن **لا يُكتبان** عبر التحديث العام — الإبراء يمر عبر `/crm/contracts/:id/approve` فقط. هذا لأن الفرونت (`UpdateContractDTO`) يمررها في جسم التحديث.

## ملاحظات التوافق مع الفرونت (بدون تعديل على الفرونت)
- `CRM_TASK_STATUSES` في الفرونت (`pending/in_progress/completed/cancelled`) متطابقة مع الباك إند.
- `CRM_TASK_PRIORITIES` (`low/medium/high`) متطابقة.
- `TASK_STATUSES` العامة (`todo/in_progress/in_review/done`) منفصلة عن CRM tasks ولا تؤثر عليها.

## حالة البناء والنشر
- `npx tsc --noEmit` — نظيف.
- `npm run build` — ناجح (Prisma generate + tsc + ESM check).
- السيرفر شغال محلياً على `:3005` (Health `200`).
- الإنتاج (Railway) على `https://droo-server-production.up.railway.app` — تسجيل الدخول ناجح، العقود تستجيب.
- لم يتم تعديل أي ملف في الفرونت.
