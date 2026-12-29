# ما ينتظر موصّل Supabase (مشروع POS) — يُنفَّذ دفعة واحدة

الكود كله جاهز ومُختبر على نسخ مقلَّدة وPostgres محلي، ومدفوع إلى `security-update`. لم يُنشر شيء بعد.

## 1) تعديلات المشروع الرئيسي (apply_migration بالترتيب)
1. `supabase/main-cloud/008_revoke_refresh_and_purge_attempts.sql` — إغلاق `refresh_product_catalog` وتنظيف `password_attempts` (البنود 30 و25)
2. `supabase/main-cloud/009_catalog_names_for.sql` — دالة أسماء الباركود (البند 23)
3. `supabase/main-cloud/010_register_shop_migration_11.sql` — يسجّل تعديل المحلات 11 (البند 26)
4. `supabase/main-cloud/011_register_shop_migration_12.sql` — يسجّل تعديل المحلات 12: قيود الحجوزات (البنود 44 و45)

## 2) دوال الحافة (deploy_edge_function، verify_jwt=false، entrypoint index.ts)
- `telegram-bot` (22: فحص المالك خطوة 1، و39: الاشتراك المنتهي مع بقاء النسخ الاحتياطي)
- `shop-cloud-admin` (29: حذف روابط الفروع)
- `scan-items` و`barcode-web-lookup` (39)
- `archive-policy` و`shared-cert` (39)

بعد كل نشر: قارن المصدر المنشور بملف المستودع (يجب أن يتطابقا)، ثم راجع سجلات الحافة.

## 3) تطبيق تعديلي المحلات 11 و12
بعد تسجيلهما: استدعاء `shop-cloud-admin` بالإجراء `apply` (يطبّقه على المحلات الثمانية)، ثم `status` للتأكد أن «المعلّق = 0» لكل محل.

## 4) الأسرار (يدخلها صاحب الحساب في لوحة Supabase، لا تمرّ عبر Claude)
- `SCAN_REQUIRE_AUTH` = `1` (البند 17) — بعد النشر.
- `TG_REGISTER_REQUIRE_OWNER` = `1` — **الخطوة الثانية للبند 22**: لا تُضبط الآن. انتظر أن تتحدّث التطبيقات، وراجع سجل `tg_register_unproven` أولًا؛ إن بقي فيه محلات كثيرة فلا تضبطه.

## 5) فحوص بعد التنفيذ (قراءة فقط)
- `has_function_privilege('anon','public.refresh_product_catalog(integer)','execute')` = false
- `select count(*) from catalog_names_for('<باركود له أكثر من اسم>')`
- `select version from shop_schema_migrations order by 1 desc limit 1` = 12
- عدد صفوف `password_attempts` وتراجعها مع الوقت
- أن تيليجرام النسخ الاحتياطي (`action=document`) يعمل لحساب منتهٍ، وأن الإشعارات تتوقف عنده.

## ملاحظات
- الموصّل يجب أن يكون مربوطًا بمنظمة POS (`sgjfmzpjmvmwvdtswgdc`) والمشروع `obodoxxzolgcwvzkkoua`.
- `shared-cert` يرفض معرّف المدير بسبب نمط `storeId` (لا يقبل `@`)؛ سلوك قديم لم أغيّره.

## 3.0.16 (2026-12-29): إلغاء الديون بين الفروع، ونقل المخزون محلياً
- `branch-link` v10 منشورة: حُذفت ledger_* وreq_list وreq_deduct_* ونوعا الطلب transfer/debt_payment. بقي catalog_pull فقط. جدولا branch_ledger وbranch_requests كانا فارغين عند الحذف.
- 3.0.17: `branch-link` v11 منشورة: حُذفت كل طلبات الفروع (req_add/inbox/req_claim/req_finish/req_source). نسخ الأسعار صار محلياً على الجهاز.

## 3.0.19 (2026-12-30): بنود 91–96 و98/99 وكتالوج
- منشورة: `r2-media` v4 (91)، `scan-items` v21 (92)، `session-api` v5 (93)، `shop-revoke` v2 (94)، `telegram-bot` v15 (98/99). كلها مطابقة للمستودع.
- `staff-api`: لم تكن منشورة أصلًا؛ نُشرت خطأً ثم استُبدلت بنسخة معطّلة ترد 410 (v2). ملف المستودع يحوي الكود الحقيقي مع تعديلي 95/96 ولا يُنشر إلا بقرار منك.
- قاعدة المشروع: `012_catalog_tables_revoke.sql` مطبّقة (سحب صلاحيات جدولي catalog_names/catalog_seen عن anon وauthenticated؛ الدوال ما زالت تعمل).

## 3.0.20–3.0.21 (2026-12-30): بنود 101 و102 و103 و107 و109
- منشورة: `shop-auth` v6 (109: إعادة فحص الحساب بعد إنشاء الجلسة)، `checker-proxy` v17 (103: يرفض الحجز وبحث رمز الزبون إن أُطفئت الميزة من المدير أو من إعدادات المحل الحالية). كلتاهما مطابقة للمستودع.
- قاعدة المشروع: `013_device_limit_update_guard.sql` مطبّقة (101). جُرّبت داخل معاملة ملغاة: التعديل العادي يمر، والإحياء بعد الإنهاء يُرفض، وتغيير المالك يُرفض، وتغيير المنصة يُتجاهل.
- ما زال ينتظر ضغطة المدير: التعديلان 11 (يعالج 102) و12 على المحلات الثمانية («رفع تعديلات السحابات» ثم «الحالة»).
- عميل (يحتاج .exe جديد): 107 (`shopCloud.ts`)، ومسح رموز الزبائن من السحابة عند إطفاء Checker Plus (`App.tsx`).
