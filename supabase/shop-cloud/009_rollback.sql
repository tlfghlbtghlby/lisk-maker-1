-- تراجع عن التعديل 9: يعيد الوصول بالمفتاح العام لمحل واحد (يُنفَّذ من لوحة SQL لذلك المحل)
drop policy if exists "shop_documents_all" on public.documents;
create policy "shop_documents_all" on public.documents
  for all to anon, authenticated
  using (collection = 'stores' or collection like 'r\_%')
  with check (collection = 'stores' or collection like 'r\_%');
grant select, insert, update, delete on public.documents to anon;
grant usage, select on sequence public.documents_seq to anon;
