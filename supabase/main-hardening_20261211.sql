-- تقوية القاعدة الرئيسية (تنبيهات فاحص Supabase الأمني). آمنة وقابلة للتكرار؛ لا تمس بيانات.
-- دالة محفّز داخلية لا يجوز استدعاؤها من الواجهة العامة:
revoke execute on function public.documents_device_limit_guard() from public, anon, authenticated;
-- تثبيت مسار البحث للدالة المساعدة:
alter function public.ai_scan_day_start() set search_path = public;
