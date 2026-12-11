-- 005: الكتابة في الكتالوج العام عبر دالة الخادم فقط (catalog-contribute). لا أحد يكتب بالرابط والمفتاح العام.
-- القراءة/البحث (catalog_lookup / catalog_search / catalog_prices) تبقى مفتوحة.
revoke execute on function public.catalog_contribute(text, jsonb) from public, anon, authenticated;
grant execute on function public.catalog_contribute(text, jsonb) to service_role;
