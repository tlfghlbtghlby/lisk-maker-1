-- يُنفَّذ بعد أن تعمل كل التطبيقات (ويب/ويندوز/أندرويد) على الجلسات عبر دالة session-api.
drop policy if exists documents_read_sessions on public.documents;
drop policy if exists documents_write_sessions_ins on public.documents;
drop policy if exists documents_write_sessions_upd on public.documents;
drop policy if exists documents_write_sessions_del on public.documents;
