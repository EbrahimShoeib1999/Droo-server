# قرارات التنفيذ — منصة درو

## الموديولات المخصصة: جزء لم يكتمل

- الباك فيه واجهات حقيقية لعرض تعريفات الشركة وحفظ تعريف، وعرض السجلات وإضافتها وتعديلها وأرشفتها. وجود الواجهات واختبارها لا يثبت عمل الشاشات.
- شاشات الواجهة مربوطة بالراوتر، لكن `use-custom-modules.ts` بينادي خدمات وتعريفات مش متصدّرة بالشكل اللي الشاشة متوقعاه. إنشاء التعريف والسجل وإدارتهما من الشاشة غير مثبتين، ومش جاهزين للتسليم.
- عقد الواجهة الحالي لا يدعم كل ما يتوقعه المحرر: دورة حياة مستقلة (مسودة، نشط، مؤرشف)، رقم مراجعة لمنع الكتابة فوق تعديلات متزامنة، أو جلب وحل العلاقات بين السجلات. ما نعرضش الإمكانيات دي كأنها شغالة قبل الربط واختبار الحفظ وإعادة القراءة من قاعدة الاختبار.

## الخصم والضريبة في الفاتورة

الخصم يقلل الوعاء الضريبي قبل حساب الضريبة. نقرّب ضريبة كل بند لأقرب وحدة نقدية صغرى، ونجمّع بنود الفاتورة بعد التقريب، عشان مجموع المعروض في البنود يطابق الإجمالي المحفوظ. لازم الحفظ والطباعة ورمز التحقق يقرؤوا نفس الإجماليات المحفوظة. قرار تقني لتوحيد الأرقام، مش شهادة امتثال ضريبي. الربط الكامل للخصم العام من الواجهة لحد الحفظ والرمز لسه تحت الاختبار.

## التأخيرات والخصومات

الحساب الشهري كان بيرجع صفر من غير حساب، والترحيل والعكس كانوا بيغيروا حالة الخصم من غير قيد رواتب. وقفنا العمليات دي صراحة بدل عرض رقم أو حالة غير صحيحة. الحالات الموجودة تفضل قابلة للقراءة في حدود الصلاحيات. لا يُفعّل الحساب من جديد قبل توصيل قاعدة الخصم الموثقة بالسجلات وإثبات أثرها على دفتر الرواتب.

## Applied migrations are immutable (2026-12-18)

`prisma migrate deploy` records a migration as applied by name and never re-runs it,
and it does not fail on a changed body. Editing a migration that has already run
therefore changes nothing in any environment that applied the old version: the new
SQL is skipped silently while the schema and client move ahead. That is how a
nullable `Company.taxProfile` column met a non-null client and turned every login in
an existing company into a 500.

Rule: an applied migration is never edited. Every correction is a new migration that
runs after it. Data backfills go before the constraint change in that new migration,
so a database with existing rows deploys cleanly.
