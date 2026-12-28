-- 30: إعادة بناء الكتالوج المشترك للخادم فقط (كانت مغلقة في المشروع الحي، وهذا السطر يضمنها في أي مشروع جديد أو مستعاد).
revoke execute on function public.refresh_product_catalog(integer) from public, anon, authenticated;
grant execute on function public.refresh_product_catalog(integer) to service_role;

-- 25: تنظيف صفوف password_attempts القديمة تلقائيًا (بنسبة ~2% من الاستدعاءات): بلا قفل ساري وأقدم من يومين.
create or replace function public.pw_gate(p_uid text, p_max int, p_lock_min int)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare r public.password_attempts; n int;
begin
  if random() < 0.02 then
    delete from public.password_attempts where updated_at < now() - interval '2 days' and (locked_until is null or locked_until < now()) and uid <> p_uid;
  end if;
  insert into public.password_attempts(uid, fails, locked_until, updated_at) values (p_uid, 0, null, now()) on conflict (uid) do nothing;
  select * into r from public.password_attempts where uid = p_uid for update;
  if r.locked_until is not null and r.locked_until > now() then return r.locked_until; end if;
  n := coalesce(r.fails, 0) + 1;
  if n > p_max then
    update public.password_attempts set fails = 0, locked_until = now() + make_interval(mins => p_lock_min), updated_at = now() where uid = p_uid;
    return now() + make_interval(mins => p_lock_min);
  end if;
  update public.password_attempts set fails = n, locked_until = null, updated_at = now() where uid = p_uid;
  return null;
end $$;
revoke all on function public.pw_gate(text,int,int) from public, anon, authenticated;
grant execute on function public.pw_gate(text,int,int) to service_role;
