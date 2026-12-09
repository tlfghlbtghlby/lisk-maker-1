-- فرض حدود الأجهزة على الخادم (السحابة الرئيسية POS)
-- يمنع تسجيل جهاز جديد لنوع (android | web | windows) بلغ حده، حتى لو عُدّل التطبيق عند الزبون.
-- القاعدة: users/<uid>.data.deviceLimits = { android?: n, web?: n, windows?: n }
--   مفتاح غير موجود = بلا حد، 0 = ممنوع. حساب المدير (role = admin) مستثنى.
-- تعمل فقط على وثائق collection = 'sessions' عند إدراج جهاز جديد؛ نبضات الجهاز المسجَّل (تحديث/upsert) لا تتأثر.
-- عند الرفض يرفع الخطأ نصاً يبدأ بـ DEVICE_LIMIT ليتعرف عليه التطبيق ويُخرج الجهاز برسالة واضحة.

create or replace function public.documents_device_limit_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       text;
  v_platform  text;
  v_limit_txt text;
  v_limit     int;
  v_used      int;
begin
  if new.collection <> 'sessions' then return new; end if;
  if coalesce(new.data->>'terminated', 'false') = 'true' then return new; end if;

  v_uid := new.data->>'userId';
  if v_uid is null or v_uid = '' then return new; end if;

  -- جهاز مسجَّل سابقاً (upsert لنبضة): ليس تسجيلاً جديداً
  if exists (select 1 from public.documents d where d.collection = 'sessions' and d.id = new.id) then
    return new;
  end if;

  -- المدير العام مستثنى
  if exists (select 1 from public.documents u where u.collection = 'users' and u.id = v_uid and u.data->>'role' = 'admin') then
    return new;
  end if;

  v_platform := case when new.data->>'platform' in ('android', 'windows') then new.data->>'platform' else 'web' end;

  select u.data->'deviceLimits'->>v_platform into v_limit_txt
  from public.documents u where u.collection = 'users' and u.id = v_uid;

  if v_limit_txt is null or btrim(v_limit_txt) = '' or v_limit_txt !~ '^[0-9]{1,3}$' then
    return new; -- بلا حد
  end if;
  v_limit := v_limit_txt::int;

  -- قفل لكل حساب حتى لا يتجاوز جهازان الحد معاً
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
  before insert on public.documents
  for each row
  when (new.collection = 'sessions')
  execute function public.documents_device_limit_guard();

-- للتراجع:
--   drop trigger if exists documents_device_limit_guard on public.documents;
--   drop function if exists public.documents_device_limit_guard();
