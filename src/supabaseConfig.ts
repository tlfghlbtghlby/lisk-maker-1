// ثوابت الاتصال بـ Supabase فقط (بلا مكتبة العميل) كي تستوردها الصفحات الخفيفة مثل فاحص الأسعار دون تحميل البرنامج كله.
// يمكن تغيير الإعدادات عبر ملف .env (VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY).
// المفتاح من نوع publishable/anon مصمم ليكون عاماً، وحماية البيانات الفعلية تتم عبر سياسات RLS في Supabase.
export const supabaseUrl: string =
  (import.meta.env?.VITE_SUPABASE_URL as string) || 'https://obodoxxzolgcwvzkkoua.supabase.co';
export const supabaseAnonKey: string =
  (import.meta.env?.VITE_SUPABASE_ANON_KEY as string) || 'sb_publishable_0aNPlD59KqYsmVr8r_tMEw_wpgmlj2o';
