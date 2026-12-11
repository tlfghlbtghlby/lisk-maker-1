-- التعديل 9: إغلاق الوصول بالمفتاح العام (anon) إلى بيانات المحل. بعده لا يقرأ ولا يكتب إلا من يحمل رمز الدخول
-- الذي تصدره الدالة shop-auth بعد إثبات هوية صاحب الحساب.
-- تحذير: لا يُطبَّق على أي محل بعد. ما يزال في التطبيق مسارات تستعمل المفتاح العام (قائمة الحجوزات في reservations.ts و makeShopClient)
-- ويجب نقلها إلى رمز الدخول أولاً، وإلا انقطعت. وكذلك لا يُطبَّق قبل التأكد أن كل نسخ التطبيقات (ويب، ويندوز، أندرويد) تحصل على الرمز دائماً،
-- لأن النسخ القديمة تعود للمفتاح العام عند فشل الرمز وستنقطع عن بياناتها.
drop policy if exists "shop_documents_all" on public.documents;
create policy "shop_documents_all" on public.documents
  for all to authenticated
  using (collection = 'stores' or collection like 'r\_%')
  with check (collection = 'stores' or collection like 'r\_%');
revoke all on public.documents from anon;
revoke usage, select on sequence public.documents_seq from anon;
