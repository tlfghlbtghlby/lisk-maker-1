-- تراجع عن قفل الكتابة على documents (يعيد الوضع المفتوح السابق)
drop policy if exists "documents_write_sessions_ins" on public.documents;
drop policy if exists "documents_write_sessions_upd" on public.documents;
drop policy if exists "documents_write_sessions_del" on public.documents;
drop policy if exists "documents_write_admin_ins" on public.documents;
drop policy if exists "documents_write_admin_upd" on public.documents;
drop policy if exists "documents_write_admin_store_ins" on public.documents;
drop policy if exists "documents_write_admin_store_upd" on public.documents;
create policy "Allow all actions for app" on public.documents for all to public using (true) with check (true);
create policy "Full access for authenticated" on public.documents for all to authenticated using (true) with check (true);
grant truncate, references, trigger on public.documents to anon, authenticated;
