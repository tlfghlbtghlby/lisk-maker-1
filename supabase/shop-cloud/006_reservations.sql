-- حجوزات الزبائن + رموز الزبائن في سحابة المحل الخاصة (تعمل عبر دوال RPC فقط؛ الجداول مغلقة أمام الوصول المباشر)
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  store_uid text not null,
  code text,
  cust_name text not null default '',
  cust_phone text not null default '',
  cust_address text not null default '',
  note text not null default '',
  items jsonb not null,
  total numeric not null default 0,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  meta jsonb not null default '{}'::jsonb
);
create index if not exists reservations_store_idx on public.reservations (store_uid, created_at desc);
alter table public.reservations enable row level security;

create table if not exists public.customer_codes (
  store_uid text not null,
  code text not null,
  cust_name text not null default '',
  cust_phone text not null default '',
  cust_address text not null default '',
  primary key (store_uid, code)
);
alter table public.customer_codes enable row level security;
revoke all on public.reservations, public.customer_codes from anon, authenticated;

create or replace function public.submit_reservation(p_store text, p_name text, p_phone text, p_address text, p_note text, p_items jsonb, p_total numeric, p_code text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_on boolean;
begin
  if p_store is null or length(p_store) < 3 or length(p_store) > 80 then raise exception 'bad_store'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 100 then raise exception 'bad_items'; end if;
  if length(coalesce(p_name,'')) > 80 or length(coalesce(p_phone,'')) > 30 or length(coalesce(p_address,'')) > 200 or length(coalesce(p_note,'')) > 500 then raise exception 'too_long'; end if;
  select coalesce((d.data->'settings'->>'checkerPlus')='true',false) and coalesce((d.data->>'enableCheckerPlus')='true',false)
    into v_on from documents d where d.collection='stores' and d.id = 'store_' || p_store limit 1;
  if not coalesce(v_on,false) then raise exception 'disabled'; end if;
  if (select count(*) from reservations where store_uid=p_store and status='new') >= 300 then raise exception 'too_many'; end if;
  insert into reservations(store_uid, code, cust_name, cust_phone, cust_address, note, items, total)
  values (p_store, nullif(p_code,''), coalesce(p_name,''), coalesce(p_phone,''), coalesce(p_address,''), coalesce(p_note,''), p_items, coalesce(p_total,0))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.list_reservations(p_store text)
returns setof public.reservations language sql security definer set search_path to 'public' as $$
  select * from reservations where store_uid = p_store and status <> 'archived' and created_at > now() - interval '400 days' order by created_at desc limit 500;
$$;

create or replace function public.set_reservation_status(p_store text, p_id uuid, p_from text[], p_to text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  update reservations set status = p_to, updated_at = now() where id = p_id and store_uid = p_store and status = any(p_from);
  get diagnostics n = row_count; return n > 0;
end $$;

create or replace function public.update_reservation_meta(p_store text, p_id uuid, p_meta jsonb)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if jsonb_typeof(p_meta) <> 'object' or length(p_meta::text) > 4000 then raise exception 'bad_meta'; end if;
  update reservations set meta = meta || p_meta, updated_at = now() where id = p_id and store_uid = p_store;
  get diagnostics n = row_count; return n > 0;
end $$;

create or replace function public.sync_customer_codes(p_store text, p_list jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if p_store is null or length(p_store) < 3 or jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) > 3000 then raise exception 'bad_args'; end if;
  delete from customer_codes where store_uid = p_store;
  insert into customer_codes(store_uid, code, cust_name, cust_phone, cust_address)
  select p_store, left(trim(x->>'code'),20), left(coalesce(x->>'name',''),80), left(coalesce(x->>'phone',''),30), left(coalesce(x->>'address',''),200)
  from jsonb_array_elements(p_list) x where length(trim(coalesce(x->>'code',''))) > 0
  on conflict do nothing;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.lookup_customer_code(p_store text, p_code text)
returns table(cust_name text, cust_phone text, cust_address text) language sql security definer set search_path to 'public' as $$
  select cust_name, cust_phone, cust_address from customer_codes where store_uid = p_store and code = trim(p_code) limit 1;
$$;

grant execute on function public.submit_reservation(text,text,text,text,text,jsonb,numeric,text), public.list_reservations(text),
  public.set_reservation_status(text,uuid,text[],text), public.update_reservation_meta(text,uuid,jsonb),
  public.sync_customer_codes(text,jsonb), public.lookup_customer_code(text,text) to anon, authenticated;
