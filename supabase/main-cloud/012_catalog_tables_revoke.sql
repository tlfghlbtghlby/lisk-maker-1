-- الكتالوج: الجداول محمية بـ RLS بلا سياسات (لا وصول مباشر)، وهذا سحب لصلاحيات الجدول نفسها كطبقة ثانية.
-- القراءة تتم عبر دوال security definer (catalog_lookup/search/prices/names_for) والكتابة عبر catalog-contribute فقط.
revoke all on table public.catalog_names from anon, authenticated;
revoke all on table public.catalog_seen from anon, authenticated;
