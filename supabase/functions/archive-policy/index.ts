// مدة الاحتفاظ بالسجلات في سحابة المحل (أرشفة). الافتراضي 3 أشهر. تقليلها أو إبقاؤها فوري؛ زيادتها (6/9/12) طلب ينتظر موافقة المدير.
// المحل (uid + passwordHash):  {op:'get'} | {op:'request', months} | {op:'cancel'}  ← {ok, months, pending}
// المدير (key = SHOP_ADMIN_KEY): {action:'list'} ← {ok, items:[{uid,name,months,pending}]} | {action:'decide', uid, approve}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const OPTIONS = [3, 6, 9, 12];
type Pol = { months: number; pending?: { months: number; at: string } | null; name?: string };

async function getUser(id: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? (data as any).data : null;
}
async function getPol(uid: string): Promise<Pol> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'archive_policy').eq('id', uid).maybeSingle();
  const d: any = (data as any)?.data;
  return { months: OPTIONS.includes(Number(d?.months)) ? Number(d.months) : 3, pending: d?.pending || null, name: d?.name };
}
const putPol = (uid: string, p: Pol) => sb.from('documents').upsert({ collection: 'archive_policy', id: uid, data: p, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
const out = (p: Pol) => ({ ok: true, months: p.months, pending: p.pending || null });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  try {
    if (typeof body?.key === 'string') {
      const k = Deno.env.get('SHOP_ADMIN_KEY') || '';
      if (k.length < 16 || !same(body.key, k)) { await new Promise((r) => setTimeout(r, 800)); return json({ error: 'unauthorized' }, 401); }
      if (body.action === 'list') {
        const { data, error } = await sb.from('documents').select('id,data').eq('collection', 'archive_policy').limit(1000);
        if (error) return json({ error: 'db' }, 500);
        const items = (data || []).map((r: any) => ({ uid: r.id, name: r.data?.name || '', months: Number(r.data?.months) || 3, pending: r.data?.pending || null })).filter((x: any) => x.pending);
        return json({ ok: true, items });
      }
      if (body.action === 'decide') {
        const uid = String(body.uid || '').slice(0, 120);
        const p = await getPol(uid);
        if (!p.pending) return json({ error: 'no_pending' }, 404);
        const next: Pol = body.approve === true ? { ...p, months: p.pending.months, pending: null } : { ...p, pending: null };
        await putPol(uid, next);
        return json(out(next));
      }
      return json({ error: 'bad_action' }, 400);
    }
    const uid = String(body?.uid || '').slice(0, 120);
    const ph = String(body?.passwordHash || '');
    if (!uid.startsWith('user_') || !isHash(ph)) return json({ error: 'denied' }, 403);
    const u = await getUser(uid);
    if (!u || u.isActive === false || !isHash(u.passwordHash) || !same(u.passwordHash, ph)) return json({ error: 'denied' }, 403);
    if (uid !== 'user_tlfghlbtghlby@gmail.com' && !u.isPermanent && u.trialExpiresAt && new Date(u.trialExpiresAt).getTime() < Date.now()) return json({ error: 'expired', message: 'انتهى اشتراكك في هذه الميزة. جدّد الاشتراك لتعود للعمل.' }, 403);
    const p = await getPol(uid);
    const name = String(u.storeName || u.displayName || u.username || '').slice(0, 80);
    if (body.op === 'get') return json(out(p));
    if (body.op === 'cancel') { const n = { ...p, pending: null, name }; await putPol(uid, n); return json(out(n)); }
    if (body.op === 'request') {
      const m = Number(body.months);
      if (!OPTIONS.includes(m)) return json({ error: 'bad_months' }, 400);
      const n: Pol = m <= p.months ? { months: m, pending: null, name } : { ...p, name, pending: { months: m, at: new Date().toISOString() } };
      await putPol(uid, n);
      return json(out(n));
    }
    return json({ error: 'bad_op' }, 400);
  } catch (e) {
    console.error('archive_policy_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});
