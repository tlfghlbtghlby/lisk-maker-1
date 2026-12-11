-- صور المواد المصغّرة لقارئ الأسعار: bucket عام للقراءة، والكتابة للحساب التقني للمحل فقط (authenticated)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pimg', 'pimg', true, 153600, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 153600, allowed_mime_types = array['image/jpeg'];

drop policy if exists "pimg_write" on storage.objects;
create policy "pimg_write" on storage.objects for insert to authenticated with check (bucket_id = 'pimg');
drop policy if exists "pimg_update" on storage.objects;
create policy "pimg_update" on storage.objects for update to authenticated using (bucket_id = 'pimg') with check (bucket_id = 'pimg');
drop policy if exists "pimg_delete" on storage.objects;
create policy "pimg_delete" on storage.objects for delete to authenticated using (bucket_id = 'pimg');
