# قرارات — منصة الموديولات

| # | القرار | السبب | البديل المرفوض |
|---|---|---|---|
| 1 | الكاش per-tenant داخلي في العملية (Map + TTL قصير) مع invalidation على كل تغيير entitlement | المشروع مفيهوش Redis ولا BullMQ، وإبراهيم طلب الالتزام بالستاك الحالي ومنع أي مكتبة/خدمة جديدة | إضافة Redis — ممنوع بالتعليمات |
| 2 | الاختبارات تتشغّل بـNode 24.9 المحمول (~/node24) | jest 30 على Node 22 بيرمي "Must use import to load ES Module" لكل suite بتستورد @nestjs/common؛ Node 24 بيدعم require(esm) | تعديل transformIgnorePatterns/babel — تغيير إعدادات المشروع لسبب بيئي |
| 3 | التحقق الحقيقي للفرونت = vite dev + Playwright | vite build وtsc --noEmit بيتقتلوا بـOOM على ٢ جيجا (مقاس على 1050/1400/1500 MB heap) | بناء الإنتاج محليًا — مستحيل على الجهاز ده |
| 4 | المستندات (AUDIT/PROGRESS/DECISIONS) في Droo-server/docs/module-platform/ | الباك صاحب المحرك والـschema | نسختين متوازيتين تتباعدا |
| 5 | npm install --legacy-peer-deps للفرونت بدل npm ci | package-lock.json مش متزامن مع package.json | إصلاح الـlock — يتعمل لما نلمس الحزم |
| 6 | الصناعة بتختار الافتراضيات فقط، والسلوك بيحدده الموديولات المفعّلة | نص المواصفة: ممنوع if (industry === 'x') في منطق العمل | فروع كود لكل صناعة |
| 7 | كل migration جديدة additive فقط؛ أي تغيير هدّام يتسجل BLOCKED | production ممنوع تتلمس | migration هدّامة |
