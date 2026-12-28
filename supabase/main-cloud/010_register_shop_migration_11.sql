-- يسجّل التعديل 11 (رفض أوقات التعديل المستقبلية) ضمن تعديلات المحلات المعلّقة. بعده يطبّقه «apply» في shop-cloud-admin على المحلات الثمانية.
-- آمن لإعادة التشغيل.
insert into public.shop_schema_migrations(version, name, sql)
values (11, 'clamp_future_ts', $mig11$-- التعديل 11: لا يُقبل وقت تعديل في المستقبل لسجلات المزامنة (r_*).
-- المشكلة: حارس «الأحدث يفوز» يثق بوقت الجهاز. من يكتب وقتًا بعيدًا في المستقبل لسجل (مثل r_staff/keys) يجعل أي كتابة لاحقة أقدم منه فتُتجاهل،
-- فيُتجاهل «إيقاف كل المفاتيح». الآن: وقت يزيد عن 10 دقائق عن ساعة الخادم يُستبدل بوقت الخادم، والوقت المسموم القديم لا يُعتدّ به.
create or replace function public.documents_delta_guard() returns trigger
language plpgsql as $$
declare t_new timestamptz; t_old timestamptz;
begin
  if new.collection not like 'r\_%' then
    return new; -- وثيقة المحل القديمة: بلا أي تدخل
  end if;
  perform pg_advisory_xact_lock(7770001);
  t_new := public.rec_ts(new.data);
  if t_new is not null and t_new > now() + interval '10 minutes' then
    new.data := jsonb_set(new.data, '{updatedAt}', to_jsonb(to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
    t_new := now();
  end if;
  if tg_op = 'UPDATE' then
    if new.data = old.data then
      return null;
    end if;
    t_old := public.rec_ts(old.data);
    if t_old is not null and t_old > now() + interval '10 minutes' then t_old := null; end if;
    if t_new is not null and t_old is not null and t_new < t_old then
      return null;
    end if;
  end if;
  new.seq := nextval('public.documents_seq');
  new.updated_at := now();
  return new;
end $$;
-- تراجع: أعد تشغيل التعريف الأصلي في 005_delta_records.sql
$mig11$)
on conflict (version) do update set name = excluded.name, sql = excluded.sql;
