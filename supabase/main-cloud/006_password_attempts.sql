-- حدّ محاولات تغيير كلمة المرور الخاطئة (تستعمله دالة change-password فقط؛ RLS بلا سياسات = مقفل على الجميع عدا الخادم)
create table if not exists public.password_attempts (
  uid text primary key,
  fails int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.password_attempts enable row level security;
-- تراجع: drop table public.password_attempts;
