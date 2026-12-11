create policy documents_read_sessions on public.documents for select to anon, authenticated using (collection = 'sessions');
create policy documents_write_sessions_ins on public.documents for insert to anon, authenticated with check (collection = 'sessions');
create policy documents_write_sessions_upd on public.documents for update to anon, authenticated using (collection = 'sessions') with check (collection = 'sessions');
create policy documents_write_sessions_del on public.documents for delete to anon, authenticated using (collection = 'sessions');
