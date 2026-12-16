-- تراجع عن التعديل 10: يزيل بوابة برنامج التسجيل من هذا المحل (بيانات r_staff و r_attendance تبقى كما هي)
drop function if exists public.staff_api(text, text, jsonb);
drop function if exists public.staff_ok(text);
notify pgrst, 'reload schema';
