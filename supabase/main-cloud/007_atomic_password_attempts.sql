-- عدّادات المحاولات الخاطئة ذرّية: قفل الصف يمنع التخمين المتوازي من تجاوز الحد. (مطبّقة على المشروع الرئيسي)
create or replace function public.pw_gate(p_uid text, p_max int, p_lock_min int)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare r public.password_attempts; n int;
begin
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

create or replace function public.pw_fail(p_uid text, p_max int, p_lock_min int, p_fresh_min int)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare r public.password_attempts; n int; fresh boolean;
begin
  insert into public.password_attempts(uid, fails, locked_until, updated_at) values (p_uid, 0, null, now()) on conflict (uid) do nothing;
  select * into r from public.password_attempts where uid = p_uid for update;
  fresh := r.updated_at is not null and r.updated_at > now() - make_interval(mins => p_fresh_min);
  n := (case when fresh then coalesce(r.fails, 0) else 0 end) + 1;
  if n >= p_max then
    update public.password_attempts set fails = 0, locked_until = now() + make_interval(mins => p_lock_min), updated_at = now() where uid = p_uid;
    return now() + make_interval(mins => p_lock_min);
  end if;
  update public.password_attempts set fails = n, locked_until = null, updated_at = case when fresh then r.updated_at else now() end where uid = p_uid;
  return null;
end $$;

revoke all on function public.pw_gate(text,int,int) from public, anon, authenticated;
revoke all on function public.pw_fail(text,int,int,int) from public, anon, authenticated;
grant execute on function public.pw_gate(text,int,int) to service_role;
grant execute on function public.pw_fail(text,int,int,int) to service_role;
