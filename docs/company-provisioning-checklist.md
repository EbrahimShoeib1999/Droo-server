# شركة جديدة من أول تسجيل

هذه قائمة تحقق لأي تغيير يلمس `ProvisioningService.provisionCompany` أو
`seedCompanyAccounting` (في `src/finance/default-chart.ts`). أي تعديل هناك لازم
يعدّي على كل بند هنا قبل الدمج، لأن كسر أي سطر منها معناه عميل جديد يدخل على
منتج مش قادر يعمل أي حاجة.

## القائمة

1. **حسابات**: الشركة الجديدة بتتولد بشجرة حسابات كاملة (48 حساب) بأسماء عربية،
   وفيهم `4103 مرتجع مبيعات`.
2. **يوميات**: خمس يوميات موجودة: `SAL` يومية المبيعات، `PUR` يومية المشتريات،
   `BNK` يومية البنك، `PAY` يومية الرواتب، `GEN` يومية عامة.
3. **فترة مفتوحة**: فترة مالية للسنة الحالية مفتوحة (`isClosed = false`).
4. **فاتورة تترحّل**: `POST /finance/documents/invoices/{id}/post` بيرجع 201،
   والقيد بيظهر في `GET /finance/journals/entries`.
5. **قيد متوازن**: `GET /finance/reports/trial-balance` بيرجع
   `isBalanced = true` ومجموع المدين = مجموع الدائن.

## إزاي تتحقق

```bash
node scripts/probe-new-company-ar.mjs   # تسجيل شركة جديدة + شارت + يوميات + فترة
node scripts/probe-invoice-post-ar.mjs  # فاتورة + ترحيل + قيد + ميزان مراجعة
```
