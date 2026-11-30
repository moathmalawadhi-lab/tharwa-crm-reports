# Tharwa CRM Reports — التشغيل

| القطعة | وش تسوي |
|---|---|
| **GitHub Pages** | تستضيف الموقع (`index.html` و`assets/`). |
| **Supabase** (الخطة المجانية) | فيها اليوزرات والصلاحيات والتقارير المحفوظة. |
| **GitHub Actions** | كل ١٠ دقائق تشيك إذا فيه تقرير مطلوب أو موعد أسبوعي، وتسوي البحث في الصحف وموقع البورصة، وتحفظ النتيجة في Supabase. |

ما فيه أي اشتراك مدفوع ولا مفتاح ذكاء اصطناعي. صفحات الوفيات تنقرأ بقواعد ثابتة (`worker/obits.py`).

## الإعداد
1. **Supabase:** شغّل `supabase/schema.sql` في SQL Editor.
2. **Supabase → Authentication:**
   - حط رابط الموقع في Site URL.
   - إذا تبي الموظف يدخل بدون تأكيد بريد، طفّ Confirm email.
3. **`config.js`:** فيه `Project URL` و`anon public` key. هذي عامة، والأمان مفروض بسياسات الصفوف (RLS).
4. **GitHub → Settings → Secrets and variables → Actions:**
   - **Variable** باسم `SUPABASE_URL`.
   - **Secret** باسم `SUPABASE_SERVICE_KEY`، وقيمته مفتاح service_role من Supabase → Project Settings → API. هذا المفتاح سري، ما ينحط في الموقع.
5. **GitHub → Settings → Pages:** الفرع `main` والمجلد `/ (root)`.

## أول دخول
- أول حساب يتسجل من صفحة الموقع يصير **المدير** تلقائياً.
- بعده أي موظف يطلب حساب، وطلبه يظهر في **الإدارة → المستخدمين** عشان توافق عليه.
- لتسليم الإدارة لشخص ثاني: **الإدارة → المستخدمين → نقل الإدارة له**.

## النطاق
1. حط النطاق في ملف `CNAME` في جذر المستودع.
2. عند مزوّد النطاق أضف سجل CNAME يأشر على `OWNER.github.io`.
3. فعّل Enforce HTTPS من GitHub → Settings → Pages.
4. حدّث Site URL في Supabase بالنطاق الجديد.

## المصادر
- **الوفيات:** الأنباء، القبس، الراي، الجريدة، السياسة.
- **المطلعين:** بورصة الكويت، تبويب "قائمة الأشخاص المطلعين" لكل شركة في السوق الأول والسوق الرئيسي.

## نوع بحث جديد
1. أضف ملف في `worker/sections/` فيه `run(start, end, report, section)`.
2. سجّله في `worker/sections/__init__.py`.
3. أضف اسمه في `KINDS` داخل `assets/app.js`.
