-- 1) The admin account no longer works as a shop: no public access to its store documents
drop policy if exists documents_read_admin_store on public.documents;
drop policy if exists documents_write_admin_store_ins on public.documents;
drop policy if exists documents_write_admin_store_upd on public.documents;

-- 2) Main-cloud RPCs not used by any shop (all shops have private clouds; edge functions use service_role)
revoke execute on function public.ai_scan_stats(integer) from public, anon, authenticated;
revoke execute on function public.list_reservations(text) from public, anon, authenticated;
revoke execute on function public.set_reservation_status(text, uuid, text[], text) from public, anon, authenticated;
revoke execute on function public.update_reservation_meta(text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.sync_customer_codes(text, jsonb) from public, anon, authenticated;
revoke execute on function public.submit_reservation(text, text, text, text, text, jsonb, numeric, text) from public, anon, authenticated;
revoke execute on function public.lookup_customer_code(text, text) from public, anon, authenticated;
grant execute on function public.ai_scan_stats(integer) to service_role;
grant execute on function public.list_reservations(text) to service_role;
grant execute on function public.set_reservation_status(text, uuid, text[], text) to service_role;
grant execute on function public.update_reservation_meta(text, uuid, jsonb) to service_role;
grant execute on function public.sync_customer_codes(text, jsonb) to service_role;
grant execute on function public.submit_reservation(text, text, text, text, text, jsonb, numeric, text) to service_role;
grant execute on function public.lookup_customer_code(text, text) to service_role;
