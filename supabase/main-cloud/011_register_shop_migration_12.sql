-- يسجّل التعديل 12 (قيود الحجوزات) ضمن تعديلات المحلات المعلّقة. آمن لإعادة التشغيل.
insert into public.shop_schema_migrations(version, name, sql)
values (12, 'reservation_limits', $mig12$-- التعديل 12: قيود الحجوزات (بنود 44 و45). الحجز يأتي من زبون مجهول: حد حجم، كمية موجبة، سعر غير سالب، 5 حجوزات جديدة كحد أقصى لكل هاتف، وحجم meta بعد الدمج.
-- لا يغيّر توقيع أي دالة، فلا يتأثر التطبيق القديم. تراجع: أعد تشغيل 007_reservations_flag.sql و006 (دالة update_reservation_meta).
-- التعديل 7: يقبل علامة المدير من جذر الوثيقة أو من settings.enableCheckerPlus
create or replace function public.submit_reservation(p_store text, p_name text, p_phone text, p_address text, p_note text, p_items jsonb, p_total numeric, p_code text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_on boolean;
begin
  if p_store is null or length(p_store) < 3 or length(p_store) > 80 then raise exception 'bad_store'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 100 then raise exception 'bad_items'; end if;
  if length(coalesce(p_name,'')) > 80 or length(coalesce(p_phone,'')) > 30 or length(coalesce(p_address,'')) > 200 or length(coalesce(p_note,'')) > 500 then raise exception 'too_long'; end if;
  select coalesce((d.data->'settings'->>'checkerPlus')='true',false)
         and (coalesce((d.data->>'enableCheckerPlus')='true',false) or coalesce((d.data->'settings'->>'enableCheckerPlus')='true',false))
    into v_on from documents d where d.collection='stores' and d.id = 'store_' || p_store limit 1;
  if not coalesce(v_on,false) then raise exception 'disabled'; end if;
  -- التعديل 12: حدود حجم وقيم (الحجز يأتي من زبون مجهول)
  if length(p_items::text) > 60000 then raise exception 'too_long'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where jsonb_typeof(e) <> 'object'
                or coalesce(e->>'qty','') !~ '^[0-9]{1,6}(\.[0-9]+)?$' or (e->>'qty')::numeric <= 0
                or coalesce(e->>'price','') !~ '^[0-9]{1,12}(\.[0-9]+)?$') then raise exception 'bad_items'; end if;
  if coalesce(p_total,0) < 0 or coalesce(p_total,0) > 1e12 then raise exception 'bad_items'; end if;
  if length(coalesce(p_phone,'')) > 0 and (select count(*) from reservations where store_uid=p_store and status='new' and cust_phone=p_phone) >= 5 then raise exception 'too_many'; end if;
  if (select count(*) from reservations where store_uid=p_store and status='new') >= 300 then raise exception 'too_many'; end if;
  insert into reservations(store_uid, code, cust_name, cust_phone, cust_address, note, items, total)
  values (p_store, nullif(p_code,''), coalesce(p_name,''), coalesce(p_phone,''), coalesce(p_address,''), coalesce(p_note,''), p_items, coalesce(p_total,0))
  returning id into v_id;
  return v_id;
end $$;
grant execute on function public.submit_reservation(text,text,text,text,text,jsonb,numeric,text) to anon, authenticated;

create or replace function public.update_reservation_meta(p_store text, p_id uuid, p_meta jsonb)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if jsonb_typeof(p_meta) <> 'object' or length(p_meta::text) > 4000 then raise exception 'bad_meta'; end if;
  update reservations set meta = meta || p_meta, updated_at = now()
   where id = p_id and store_uid = p_store and length((meta || p_meta)::text) <= 8000;
  get diagnostics n = row_count; return n > 0;
end $$;
$mig12$)
on conflict (version) do update set name = excluded.name, sql = excluded.sql;
