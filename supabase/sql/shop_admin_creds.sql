-- بيانات حسابات المحل التي يحفظها المدير العام (مقفلة: لا تصلها إلا دالة shop-cloud-admin بمفتاح الإدارة)
create table if not exists public.shop_admin_creds (
  uid text primary key,
  supabase_email text not null default '',
  play_email text not null default '',
  supabase_password text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.shop_admin_creds enable row level security;
-- بلا أي سياسة عمدًا
