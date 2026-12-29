// جلسات الأجهزة من جهة الخادم: التطبيقات لم تعد تقرأ/تكتب collection='sessions' مباشرة بمفتاح anon.
// الهوية = (uid + passwordHash المحفوظ في جلسة الجهاز) نفس أسلوب account-status.
//  get:    {op:'get', uid, passwordHash, id}                 ← {ok, data|null}
//  list:   {op:'list', uid, passwordHash}                    ← {ok, rows:[{id,data}]}
//  upsert: {op:'upsert', uid, passwordHash, id, doc}         ← {ok}  (قد يرفض بـ DEVICE_LIMIT:<platform>:<n>)
//  delete: {op:'delete', uid, passwordHash, id}              ← {ok}
// المعرّف يجب أن يبدأ بـ sess_<uid>_ والوثيقة userId = uid، فلا يمكن لحساب لمس جلسات غيره.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const LEGACY_ADMIN = 'admin_master_001';
const ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const expiredAcct = (r: any) => !r?.isPermanent && !!r?.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now(); // اشتراك منتهٍ
// الوثيقة تخص هذا الحساب (لا تعتمد على بادئة المعرّف وحدها: حساب اسمه يمتد من اسم آخر يتشارك البادئة)
const owns = (data: any, uid: string) => data?.userId === uid; // وثيقة بلا userId لا تخص أحداً (البند 93)
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function getUser(id: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? (data as any).data : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const op = String(body?.op || '');
  const uid = String(body?.uid || '').slice(0, 120);
  const ph = String(body?.passwordHash || '');
  if (!uid.startsWith('user_') || !isHash(ph)) return json({ error: 'denied' }, 403);
  const prefix = `sess_${uid}_`;
  try {
    let rec = await getUser(uid);
    if (!rec && uid === ADMIN_UID) rec = await getUser(LEGACY_ADMIN);
    if (!rec || !isHash(rec.passwordHash) || !same(rec.passwordHash, ph)) return json({ error: 'denied' }, 403);
    if (rec.isActive === false) return json({ error: 'inactive' }, 403);
    if (uid !== ADMIN_UID && expiredAcct(rec)) return json({ error: 'expired' }, 403);

    if (op === 'list') {
      const { data, error } = await sb.from('documents').select('id,data').eq('collection', 'sessions').like('id', `${prefix.replace(/_/g, '\\_')}%`);
      if (error) return json({ error: 'db', message: String(error.message).slice(0, 200) }, 500);
      return json({ ok: true, rows: (data || []).filter((r: any) => String(r.id).startsWith(prefix) && owns(r.data, uid)) });
    }

    const id = String(body?.id || '');
    if (!id.startsWith(prefix) || id.length > 200) return json({ error: 'bad_id' }, 400);

    if (op === 'get') {
      const { data, error } = await sb.from('documents').select('data').eq('collection', 'sessions').eq('id', id).maybeSingle();
      if (error) return json({ error: 'db', message: String(error.message).slice(0, 200) }, 500);
      const d = data ? (data as any).data : null;
      return json({ ok: true, data: d && owns(d, uid) ? d : null });
    }
    if (op === 'delete') {
      const ex = await sb.from('documents').select('data').eq('collection', 'sessions').eq('id', id).maybeSingle();
      if (ex.data && !owns((ex.data as any).data, uid)) return json({ error: 'bad_id' }, 400);
      const { error } = await sb.from('documents').delete().eq('collection', 'sessions').eq('id', id);
      if (error) return json({ error: 'db', message: String(error.message).slice(0, 200) }, 500);
      return json({ ok: true });
    }
    if (op === 'upsert') {
      const doc = body?.doc;
      if (!doc || typeof doc !== 'object' || doc.userId !== uid || (doc.id && doc.id !== id)) return json({ error: 'bad_doc' }, 400);
      if (JSON.stringify(doc).length > 20000) return json({ error: 'too_big' }, 400);
      const ex = await sb.from('documents').select('data').eq('collection', 'sessions').eq('id', id).maybeSingle();
      if (ex.data && !owns((ex.data as any).data, uid)) return json({ error: 'bad_id' }, 400);
      // الجلسة المُنهاة تبقى مُنهاة: الجهاز المنتهي لا يستطيع إلغاء إنهائه بالكتابة فوق السجل (يستطيع حذف سجله فقط ثم الخروج)
      if ((ex.data as any)?.data?.terminated === true && doc.terminated !== true) return json({ error: 'terminated' }, 403);
      const now = new Date().toISOString();
      const { error } = await sb.from('documents').upsert({ collection: 'sessions', id, data: doc, updated_at: now }, { onConflict: 'collection,id' });
      if (error) return json({ error: 'db', message: String(error.message).slice(0, 200) }, 400); // يحمل DEVICE_LIMIT إن وُجد
      return json({ ok: true });
    }
    return json({ error: 'bad_op' }, 400);
  } catch (e) {
    console.error('session_api_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});
