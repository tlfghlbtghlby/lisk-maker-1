-- التعديل 10: بوابة برنامج «تسجيل الموظفين» داخل سحابة هذا المحل نفسها (بلا وسيط في المركزية).
-- دالة واحدة يستدعيها برنامج التسجيل بالمفتاح العام، وتتحقق أولاً من سرّ مفتاح التسجيل (تجزئته ضمن r_staff/keys التي يديرها صاحب المحل)،
-- ثم تنفّذ ثلاث عمليات فقط: ping، employees (قراءة قائمة الموظفين)، punch (تسجيل حضور/انصراف في r_attendance).
-- لا تقرأ ولا تكتب أي شيء آخر، ولا تعطي المفتاح العام أي وصول إلى الجدول، فتعمل قبل التعديل 9 وبعده.
-- يتطلب التعديل 5 (مجموعتا r_staff و r_attendance من نوع r_).
-- shortcut: لا حد لعدد المحاولات الخاطئة؛ السرّ 256 بتاً فالتخمين غير عملي، يُضاف حد إن ظهر إغراق بالطلبات.

-- هل السرّ مفتاح فعّال؟ داخلية: لا يستدعيها إلا staff_api (لا تُمنح لأي دور).
create or replace function public.staff_ok(p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_secret ~ '^[0-9a-f]{64}$', false) and exists (
    select 1
    from public.documents d,
         jsonb_array_elements(case when jsonb_typeof(d.data->'keys') = 'array' then d.data->'keys' else '[]'::jsonb end) k
    where d.collection = 'r_staff' and d.id = 'keys'
      and k->>'hash' = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'));
$$;

create or replace function public.staff_api(p_secret text, p_op text, p_arg jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ed jsonb; lst jsonb; at_ text;
  emp text; ds text; d date; tm text; kind text; late int; rid text;
  prev jsonb; in_at text; out_at text; late_min int;
begin
  if not public.staff_ok(p_secret) then return jsonb_build_object('ok', false, 'error', 'denied'); end if;
  p_arg := case when jsonb_typeof(p_arg) = 'object' then p_arg else '{}'::jsonb end;
  if p_op = 'ping' then return jsonb_build_object('ok', true); end if;

  select data into ed from public.documents where collection = 'r_staff' and id = 'employees';
  lst := case when jsonb_typeof(ed->'list') = 'array' then ed->'list' else '[]'::jsonb end;

  if p_op = 'employees' then
    at_ := coalesce(ed->>'updatedAt', '');
    if at_ <> '' and coalesce(p_arg->>'since', '') = at_ then return jsonb_build_object('ok', true, 'same', true); end if;
    return jsonb_build_object('ok', true, 'list', lst, 'at', at_);
  end if;

  if p_op = 'punch' then
    emp  := left(coalesce(p_arg->>'empId', ''), 80);
    ds   := coalesce(p_arg->>'date', '');
    tm   := coalesce(p_arg->>'time', '');
    kind := coalesce(p_arg->>'kind', '');
    if ds !~ '^\d{4}-\d{2}-\d{2}$' or tm !~ '^([01]\d|2[0-3]):[0-5]\d$' or kind not in ('in', 'out')
       or not exists (select 1 from jsonb_array_elements(lst) e where e->>'id' = emp) then
      return jsonb_build_object('ok', false, 'error', 'bad_request');
    end if;
    begin
      d := ds::date;
    exception when others then
      return jsonb_build_object('ok', false, 'error', 'bad_request');
    end;
    -- نافذة زمنية: تسجيل متأخر حتى 14 يوماً (جهاز غاب عن الشبكة) ولا مستقبل بعد غد؛ يمنع العبث بسجلات قديمة
    if d < current_date - 14 or d > current_date + 1 then
      return jsonb_build_object('ok', false, 'error', 'bad_request');
    end if;
    begin
      late := greatest(0, least(1440, floor(coalesce(nullif(p_arg->>'late', ''), '0')::numeric)::int));
    exception when others then
      late := 0;
    end;

    rid := to_char(d, 'YYYY-MM-DD') || '_' || emp;
    select data into prev from public.documents where collection = 'r_attendance' and id = rid for update;
    prev := coalesce(prev, '{}'::jsonb);
    in_at := coalesce(prev->>'inAt', '');
    out_at := coalesce(prev->>'outAt', '');
    begin
      late_min := coalesce(nullif(prev->>'lateMin', '')::numeric, 0)::int;
    exception when others then
      late_min := 0;
    end;
    if kind = 'in' then
      if in_at = '' or tm < in_at then in_at := tm; late_min := late; end if;
    elsif out_at = '' or tm > out_at then
      out_at := tm;
    end if;

    insert into public.documents (collection, id, data)
    values ('r_attendance', rid, jsonb_build_object(
      'id', rid, 'empId', emp, 'date', to_char(d, 'YYYY-MM-DD'), 'inAt', in_at, 'outAt', out_at, 'lateMin', late_min,
      'method', 'staff', 'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
    on conflict (collection, id) do update set data = excluded.data;
    return jsonb_build_object('ok', true);
  end if;

  return jsonb_build_object('ok', false, 'error', 'bad_request');
end $$;

revoke all on function public.staff_ok(text) from public, anon, authenticated;
revoke all on function public.staff_api(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.staff_api(text, text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
