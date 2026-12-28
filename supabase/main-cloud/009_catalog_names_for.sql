-- 23: كل أسماء باركود واحد في الكتالوج المشترك (الأكثر استعمالًا بين المحلات أولًا) ليختار صاحب المحل بنفسه.
-- جديدة فقط: لا تغيّر أي دالة قائمة، فالإصدارات القديمة لا تتأثر.
create or replace function public.catalog_names_for(p_barcode text)
returns table(barcode text, name text, category text, unit text, pieces_per_carton integer, cost_price numeric, retail_price numeric, offers jsonb, stores_count integer)
language sql stable security definer set search_path to 'public' as $$
  select c.barcode, c.name, c.category, c.unit, c.pieces_per_carton, c.cost_price, c.retail_price, c.offers, c.stores_count
  from public.catalog_names c
  where c.barcode = trim(p_barcode) and c.barcode ~ '^[0-9]{6,15}$'
  order by c.stores_count desc, length(c.name) desc
  limit 8;
$$;
grant execute on function public.catalog_names_for(text) to anon, authenticated;
-- تراجع: drop function public.catalog_names_for(text);
