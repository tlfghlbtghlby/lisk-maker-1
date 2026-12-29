-- البند 101: حارس حدود الأجهزة كان يعمل عند الإضافة فقط.
-- الآن عند التعديل أيضًا: الجلسة المُنهاة لا تعود فعّالة، ولا يتغير صاحبها (userId)، ولا تتغير منصتها بعد تحديدها.
-- لا يغيّر سلوك الإضافة ولا رسالة DEVICE_LIMIT، فلا يتأثر التطبيق القديم.
-- تراجع: أعد تشغيل 005_device_limit_guard.sql
create or replace function public.documents_device_limit_guard()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid text; v_platform text; v_limit_txt text; v_limit int; v_used int;
begin
  if new.collection <> 'sessions' then return new; end if;

  if tg_op = 'UPDATE' then
    if coalesce(old.data->>'terminated', 'false') = 'true' and coalesce(new.data->>'terminated', 'false') <> 'true' then
      raise exception 'SESSION_TERMINATED' using errcode = 'P0001';
    end if;
    if old.data->>'userId' is distinct from new.data->>'userId' then
      raise exception 'SESSION_OWNER_LOCKED' using errcode = 'P0001';
    end if;
    if old.data ? 'platform' and old.data->>'platform' is distinct from new.data->>'platform' then
      new.data := jsonb_set(new.data, '{platform}', old.data->'platform');
    end if;
    return new;
  end if;

  if coalesce(new.data->>'terminated', 'false') = 'true' then return new; end if;

  v_uid := new.data->>'userId';
  if v_uid is null or v_uid = '' then return new; end if;

  if exists (select 1 from public.documents d where d.collection = 'sessions' and d.id = new.id) then
    return new;
  end if;

  if exists (select 1 from public.documents u where u.collection = 'users' and u.id = v_uid and u.data->>'role' = 'admin') then
    return new;
  end if;

  v_platform := case when new.data->>'platform' in ('android', 'windows') then new.data->>'platform' else 'web' end;

  select u.data->'deviceLimits'->>v_platform into v_limit_txt
  from public.documents u where u.collection = 'users' and u.id = v_uid;

  if v_limit_txt is null or btrim(v_limit_txt) = '' or v_limit_txt !~ '^[0-9]{1,3}$' then
    return new;
  end if;
  v_limit := v_limit_txt::int;

  perform pg_advisory_xact_lock(hashtext('device_limit:' || v_uid));

  select count(*) into v_used
  from public.documents d
  where d.collection = 'sessions'
    and d.id <> new.id
    and d.data->>'userId' = v_uid
    and coalesce(d.data->>'terminated', 'false') <> 'true'
    and (case when d.data->>'platform' in ('android', 'windows') then d.data->>'platform' else 'web' end) = v_platform;

  if v_used >= v_limit then
    raise exception 'DEVICE_LIMIT:%:%', v_platform, v_limit using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists documents_device_limit_guard on public.documents;
create trigger documents_device_limit_guard
  before insert or update on public.documents
  for each row
  when (new.collection = 'sessions')
  execute function public.documents_device_limit_guard();
